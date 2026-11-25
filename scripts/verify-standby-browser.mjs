import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { buildWasm } from "@druid-ui/build";
import { serve } from "./verify-canvas-browser.mjs";
import { browserLaunchArgs } from "./browser-game-test-utils.mjs";

async function verifyRecovery(page, url, bytes) {
  let heal = false,
    release;
  const delayed = new Promise((resolve) => {
    release = resolve;
  });
  await page.route(/\/invaders\.wasm(?:\?|$)/, async (route) => {
    if (!heal) return route.fulfill({ status: 404 });
    await delayed;
    // Navigation can abort the original request while its response is in flight.
    await route
      .fulfill({ body: bytes, contentType: "application/wasm" })
      .catch(() => {});
  });
  await page.goto(url);
  const next = page.getByRole("button", { name: "Next game" });
  await next.click();
  await page.getByRole("alert").waitFor();
  heal = true;
  await page.getByRole("button", { name: "Reload game" }).click();
  await page.getByRole("alert").waitFor({ state: "hidden" });
  const waiting = page.locator(
    "[data-druid-canvas-app=invaders][data-activity=active]",
  );
  await waiting.waitFor();
  assert.deepEqual(await waiting.getByRole("status").allTextContents(), []);
  assert.equal(
    await waiting.evaluate((card) => getComputedStyle(card).backgroundImage),
    "none",
  );
  await next.click();
  await page
    .locator("[data-druid-canvas-app=arena][data-activity=active]")
    .waitFor();
  release();
  await page.getByRole("button", { name: "Previous game" }).click();
  await page
    .locator(
      "[data-druid-canvas-app=invaders][data-activity=active] [data-druid-keyboard=canvas][tabindex]",
    )
    .waitFor();
  assert.equal(await page.getByRole("alert").count(), 0);
}
const languages = process.argv.slice(2);
const guests = new Map();
for (const language of languages.length
  ? languages
  : ["rust", "typescript", "c", "zig"]) {
  const entry = { typescript: "ts", c: "c", zig: "zig" }[language];
  const file =
    language === "rust"
      ? "examples/tiktok/dist/client/invaders.wasm"
      : (
          await buildWasm({
            entry: "tests/fixtures/standby/main." + entry,
            language,
            worldName: "druid-canvas",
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
    worldName: "druid-game",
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
      "examples/tiktok/dist",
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
          await page.route(/\/invaders\.wasm(?:\?|$)/, (route) => {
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
          const child = page.locator("[data-druid-canvas-app=invaders]");
          const live = child.locator("[data-druid-canvas-root] canvas");
          let original;
          if (isolated) {
            await page.waitForFunction(() =>
              window.parked.includes("invaders"),
            );
            original = await live.elementHandle();
            assert(original);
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
                .some((e) => e.name.endsWith("/invaders.wasm")),
            );
            assert.equal(await live.count(), 0);
          }
          assert.equal(await child.locator(":scope > canvas, img").count(), 0);
          assert.equal(await page.evaluate(() => window.mediaAllocations), 0);
          if (isolated && language === "rust") {
            // A legitimately parked worker must survive longer than the watchdog.
            await page.waitForTimeout(2400);
          }
          // The two cards and their distinct controls travel under the same finger.
          const knob = page.locator("[data-druid-pointer=knob0]");
          const before = await knob.boundingBox();
          await page.mouse.move(before.x + 20, before.y + 20);
          await page.mouse.down();
          await page.mouse.move(before.x + 20, before.y - 80, { steps: 6 });
          await page.waitForFunction(
            () =>
              Math.abs(
                document.querySelector("[data-druid-scroll]").scrollTop - 100,
              ) < 1,
          );
          assert.equal(
            Math.round(before.y - (await knob.boundingBox()).y),
            100,
          );
          assert.equal(Math.round((await child.boundingBox()).y), 744);
          // Cross the distance threshold regardless of the machine's drag speed.
          await page.mouse.move(before.x + 20, before.y - 180);
          await page.mouse.up();
          await page.waitForFunction(
            () =>
              document.querySelector("[data-druid-canvas-app=invaders]")
                ?.dataset.activity === "active",
          );
          await child
            .locator("[data-druid-keyboard=canvas][tabindex]")
            .waitFor();
          if (original)
            assert(
              await live.evaluate((c, previous) => c === previous, original),
            );
          assert.equal(await child.getByRole("status").count(), 0);
          assert.equal(
            await page.evaluate(
              () => window.starts.filter((x) => x === "invaders").length,
            ),
            1,
          );
          assert.equal(downloads, 1);
          assert.equal(await page.locator("[role=alert]").count(), 0);
          await child.locator("[data-druid-keyboard=canvas]").press("k");
          await page.waitForFunction(() =>
            window.inputReplies.includes("invaders"),
          );
          if (language === "rust") {
            if (isolated)
              await page.waitForFunction(() =>
                ["breakout", "arena"].every((id) => window.parked.includes(id)),
              );
            // Reverse direction, then cancel a captured drag past the snap threshold.
            const handle = page.locator("[data-druid-pointer=knob1]");
            const box = await handle.boundingBox(),
              x = box.x + 20,
              y = box.y + 20;
            await handle.evaluate((node) =>
              node.addEventListener(
                "pointerdown",
                (event) => {
                  node.dataset.captured = String(event.pointerId);
                },
                { once: true },
              ),
            );
            await page.mouse.move(x, y);
            await page.mouse.down();
            await page.mouse.move(x, y - 120, { steps: 5 });
            await page.mouse.move(x, y - 60, { steps: 5 });
            await page.waitForFunction(
              () =>
                document.querySelector("[data-druid-scroll]").scrollTop === 904,
            );
            await handle.evaluate((node) =>
              node.releasePointerCapture(Number(node.dataset.captured)),
            );
            await page.mouse.up();
            await page.waitForFunction(
              () =>
                document.querySelector("[data-druid-scroll]").scrollTop === 844,
            );
            await page.setViewportSize({ width: 844, height: 390 });
            await page.waitForFunction(
              () =>
                document.querySelector("[data-druid-scroll]").scrollTop === 390,
            );
            assert.equal(Math.round((await child.boundingBox()).height), 390);
            // Returning to a prepared card should reuse its artifact; an explicit reload should fetch it again.
            await page.getByRole("button", { name: "Next game" }).click();
            await page
              .locator("[data-druid-canvas-app=arena][data-activity=active]")
              .waitFor();
            await page.getByRole("button", { name: "Previous game" }).click();
            await page
              .locator(
                "[data-druid-canvas-app=invaders][data-activity=active] [data-druid-keyboard=canvas][tabindex]",
              )
              .waitFor();
            assert.equal(downloads, 1);
            const reloaded = page.waitForRequest((request) =>
              request.url().includes("/invaders.wasm?reload="),
            );
            await page.getByRole("button", { name: "Reload game" }).click();
            await reloaded;
            await child
              .locator("[data-druid-keyboard=canvas][tabindex]")
              .waitFor();
            assert.equal(downloads, 2);
          }
          if (!isolated && language === "rust") {
            const recovery = await browser.newPage({
              viewport: { width: 390, height: 844 },
            });
            try {
              await verifyRecovery(recovery, server.url, bytes);
            } finally {
              await recovery.close();
            }
          }
          console.log(
            "PASS",
            language,
            isolated ? "park/wake" : "prepare/start",
            "and 1:1 drag",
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
