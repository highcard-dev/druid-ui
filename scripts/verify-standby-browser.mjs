import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { buildWasm } from "@druid-ui/build";
import { serve } from "./verify-canvas-browser.mjs";
import { browserLaunchArgs } from "./browser-game-test-utils.mjs";

import { build } from "vite";
import { resolve } from "node:path";

const hostDir = resolve(".verification/standby-browser/host");
await build({
  root: "tests/fixtures/standby/browser",
  configFile: false,
  worker: { format: "es" },
  build: { outDir: hostDir, emptyOutDir: true },
});
const languages = process.argv.slice(2);
const guests = new Map();
for (const language of languages.length
  ? languages
  : ["rust", "typescript", "c", "zig"]) {
  const entry = { typescript: "ts", c: "c", zig: "zig" }[language];
  const file =
    language === "rust"
      ? (
          await buildWasm({
            entry: "examples/starter-game/guest/Cargo.toml",
            language: "rust",
            wit: "examples/starter-game/world.wit",
            name: "rust",
            outDir: ".verification/standby-browser",
          })
        ).file
      : (
          await buildWasm({
            entry: "tests/fixtures/standby/main." + entry,
            language,
            wit: "tests/fixtures/standby/world.wit",
            outDir: ".verification/standby-browser",
            name: language,
          })
        ).file;
  guests.set(language, await readFile(file));
}
if (guests.has("typescript")) {
  const policy = await buildWasm({
    entry: "tests/fixtures/standby/policy.ts",
    language: "typescript",
    wit: "tests/fixtures/standby/policy/world.wit",
    name: "policy",
    outDir: ".verification/standby-browser",
  });
  guests.set("policy", await readFile(policy.file));
}
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
  args: browserLaunchArgs(),
});
try {
  for (const isolated of [false, true]) {
    const server = await serve(
      hostDir,
      isolated
        ? {
            "Cross-Origin-Opener-Policy": "same-origin",
            "Cross-Origin-Embedder-Policy": "require-corp",
          }
        : {},
    );
    try {
      for (const [language, bytes] of guests) {
        const page = await browser.newPage({
          viewport: { width: 390, height: 844 },
          deviceScaleFactor: 1,
        });
        try {
          await page.addInitScript(() => {
            const transfer =
              HTMLCanvasElement.prototype.transferControlToOffscreen;
            window.starts = [];
            window.parked = [];
            window.inputReplies = [];
            const pendingKeys = new WeakMap();
            const post = Worker.prototype.postMessage;
            Worker.prototype.postMessage = function (message, ...args) {
              if (message?.kind === "boot") {
                const id = window.starts.at(-1);
                const pending = new Set();
                pendingKeys.set(this, pending);
                this.addEventListener("message", (event) => {
                  if (event.data?.kind === "parked") window.parked.push(id);
                  if (
                    event.data?.rpc &&
                    !event.data.path &&
                    pending.delete(event.data.id) &&
                    !event.data.failed
                  )
                    window.inputReplies.push(id);
                });
              }
              if (message?.path?.[0] === "keyboard")
                pendingKeys.get(this)?.add(message.id);
              return post.call(this, message, ...args);
            };
            window.mediaAllocations = 0;
            window.AudioContext = class extends AudioContext {
              constructor(...args) {
                super(...args);
                window.mediaAllocations++;
              }
            };
            const create = document.createElement.bind(document);
            document.createElement = (name, ...rest) => {
              if (name === "video" || name === "audio")
                window.mediaAllocations++;
              return create(name, ...rest);
            };
            HTMLCanvasElement.prototype.transferControlToOffscreen =
              function () {
                window.starts.push(
                  this.closest("[data-druid-canvas-app]")?.dataset
                    .druidCanvasApp,
                );
                return transfer.call(this);
              };
          });
          let downloads = 0;
          await page.route(/\/child\.wasm(?:\?|$)/, (route) => {
            downloads++;
            return route.fulfill({
              body: bytes,
              contentType: "application/wasm",
            });
          });
          await page.goto(server.url);
          assert.equal(
            await page.evaluate(() => crossOriginIsolated),
            isolated,
          );
          const child = page.locator("[data-druid-canvas-app=child]");
          const live = child.locator("[data-druid-canvas-root] canvas");
          let original;
          if (isolated) {
            await page.waitForFunction(() => window.parked.includes("child"));
            original = await live.elementHandle();
            assert(original);
            await page.waitForFunction(() => {
              const c = document.querySelector(
                "[data-druid-canvas-root] canvas",
              );
              return c?.width === innerWidth && c.height === innerHeight;
            });
            const pixels = await live.evaluate(async (c) => {
              const image = new Image();
              image.src = c.toDataURL();
              await image.decode();
              const sample = document.createElement("canvas");
              const ctx = sample.getContext("2d");
              ctx.drawImage(image, 0, 0);
              return [c.width, c.height, ...ctx.getImageData(0, 0, 1, 1).data];
            });
            assert.deepEqual(pixels.slice(0, 2), [390, 844]);
            if (language !== "rust")
              assert.deepEqual(pixels.slice(2), [255, 0, 0, 255]);
            else assert.equal(pixels[5], 255);
          } else {
            await page.waitForFunction(() =>
              performance
                .getEntriesByType("resource")
                .some((e) => e.name.endsWith("/child.wasm")),
            );
            assert.equal(await live.count(), 0);
          }
          assert.equal(await child.locator(":scope > canvas, img").count(), 0);
          assert.equal(await page.evaluate(() => window.mediaAllocations), 0);
          if (isolated && language === "rust") {
            // A legitimately parked worker must survive longer than the watchdog.
            await page.waitForTimeout(2400);
          }
          await page.getByRole("button", { name: "Activate" }).click();
          await child
            .locator("[data-druid-keyboard=canvas][tabindex]")
            .waitFor();
          if (original)
            assert(
              await live.evaluate((c, previous) => c === previous, original),
            );
          assert.equal(await child.locator("[data-druid-status]").count(), 0);
          assert.equal(
            await page.evaluate(
              () => window.starts.filter((x) => x === "child").length,
            ),
            1,
          );
          assert.equal(downloads, 1);
          assert.equal(await page.locator("[data-druid-error]").count(), 0);
          await child.locator("[data-druid-keyboard=canvas]").press("k");
          await page.waitForFunction(() =>
            window.inputReplies.includes("child"),
          );
          console.log(
            "PASS",
            language,
            isolated ? "park/wake" : "prepare/start",
          );
        } finally {
          await page.close();
        }
      }
    } finally {
      await server.close();
    }
  }
} finally {
  await browser.close();
}
