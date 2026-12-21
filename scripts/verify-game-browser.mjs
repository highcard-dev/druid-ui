import { verifyPointerLock } from "./pointer-lock-browser.mjs";
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { build } from "esbuild";
import { buildWasm } from "@druid-ui/build";
import { serve } from "./verify-canvas-browser.mjs";
import {
  installCanvasTrace,
  drawn,
  until,
  logicalPoint,
  clearCanvasTrace,
  browserLaunchArgs,
} from "./browser-game-test-utils.mjs";

const screenshots = process.argv.includes("--screenshots");
process.env.CARGO_TARGET_DIR ??= resolve(".verification/game-browser-target");
const hanging = await buildWasm({
  entry: "tests/fixtures/hanging-canvas/Cargo.toml",
  language: "rust",
  wit: "tests/fixtures/hanging-canvas/world.wit",
  outDir: ".verification/hanging-canvas",
  name: "hang",
});
const fixture = await build({
  stdin: {
    contents:
      'export { createStorage } from "./packages/host/src/bridge/capabilities/storage.ts"; export {createWasi} from "./packages/host/src/bridge/capabilities/wasi.ts";',
    resolveDir: process.cwd(),
  },
  bundle: true,
  format: "esm",
  write: false,
});
const host = await serve("examples");
const browser = await chromium.launch({
  ...(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH }
    : { channel: "chromium" }), // Headless shell rejects pointer lock.
  args: browserLaunchArgs(),
});
try {
  const context = await browser.newContext({
    hasTouch: true,
    deviceScaleFactor: 2,
    viewport: { width: 1280, height: 900 },
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await installCanvasTrace(page);
  await page.route("**/__bridge-fixture.js", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: fixture.outputFiles[0].text,
    }),
  );
  const url = (name) => `${host.url}${name}/dist/`;
  const screenshot = async (name) => {
    if (!screenshots) return;
    await mkdir(`examples/${name}/docs`, { recursive: true });
    await page.screenshot({ path: `examples/${name}/docs/preview.png` });
  };
  await page.goto(url("persistence"));
  await drawn(page, "LOCAL / LIGHTS OUT");
  const point = await logicalPoint(page, 330, 140);
  await page.touchscreen.tap(point.x, point.y);
  await drawn(page, "MOVES 001");
  await drawn(page, "Save committed");
  await page.reload();
  await drawn(page, "MOVES 001");
  await drawn(page, "Restored device checkpoint");
  await screenshot("persistence");
  // Tear down the previous guest before seeding IndexedDB. Its suspend hook
  // otherwise races the fixture and can replace MOVES 007 with MOVES 001.
  await page.route("**/__storage-fixture", route => route.fulfill({ contentType:"text/html", body:"<main></main>" }));
  await page.goto(host.url+"__storage-fixture");
  await page.evaluate(async () => {
    const { createStorage, createWasi } = await import("/__bridge-fixture.js");
    const controller = new AbortController();
    const a = createStorage(controller.signal, {
      storageId: "browser-test:a",
    }).open("default");
    const b = createStorage(controller.signal, {
      storageId: "browser-test:b",
    }).open("default");
    await a.set("unicode 🌳", Uint8Array.of(0, 255, 42));
    if (
      String(await a.get("unicode 🌳")) !== "0,255,42" ||
      (await b.get("unicode 🌳")) !== undefined
    )
      throw Error("Save scopes leaked");
    if (!(await a.listKeys()).keys.includes("unicode 🌳"))
      throw Error("Missing saved key");
    await a.delete("unicode 🌳");
    if (await a.exists("unicode 🌳")) throw Error("Delete failed");
    const quota = createStorage(controller.signal, {
      storageId: "browser-test:quota",
      maxBytes: 8,
      maxValueBytes: 4,
    }).open("default");
    let errors = 0;
    try {
      await quota.set("value", new Uint8Array(5));
    } catch (error) {
      if (error.val.includes("value")) errors++;
    }
    try {
      await quota.set("long-key", new Uint8Array(4));
    } catch (error) {
      if (error.val.includes("quota")) errors++;
    }
    try {
      createStorage(controller.signal).open("default");
    } catch (error) {
      if (error.tag === "access-denied") errors++;
    }
    if (errors !== 3) throw Error("Expected actionable quota/access errors");
    const services = createWasi(controller.signal);
    const clock = services["wasi:clocks/monotonic-clock"];
    const before = clock.now();
    const timer = clock.subscribeDuration(20000000n);
    await timer.block();
    if (clock.now() - before < 20000000n) throw Error("Timer resolved early");
    timer[Symbol.dispose]();
    if (services["wasi:random/random"].getRandomBytes(70000n).length !== 70000)
      throw Error("Random batching failed");
    const pending = clock.subscribeDuration(10000000000000000n);
    const stopped = pending.block().then(
      () => {
        throw Error("Cancelled timer resolved");
      },
      () => {},
    );
    controller.abort();
    await stopped;
    const migration = new AbortController();
    const legacy = new Uint8Array(12);
    legacy.set(new TextEncoder().encode("PUZ0"));
    new DataView(legacy.buffer).setUint32(4, 42, true);
    new DataView(legacy.buffer).setUint32(8, 7, true);
    await createStorage(migration.signal, {
      storageId: "example:persistence:v1",
    })
      .open("default")
      .set("checkpoint", legacy);
    migration.abort();
  });
  await page.goto(url("persistence"));
  await drawn(page, "MOVES 007");
  await drawn(page, "Upgraded PUZ0 checkpoint to PUZ1");
  await page.goto(url("persistence") + "?deny-storage");
  await drawn(page, "Storage unavailable");
  console.log(
    "PASS browser saves: actual WASM reload, IndexedDB commit/isolation, binary/Unicode, delete, quota/access errors; WASI timer cancellation and secure random batching",
  );

  await page.goto(url("fullscreen"));
  await drawn(page, "DISPLAY / FULLSCREEN");
  await screenshot("fullscreen");
  await verifyPointerLock(page);
  await page.getByRole("button", { name: "Fullscreen", exact: true }).click();
  await until(
    () => page.evaluate(() => !!document.fullscreenElement),
    "trusted fullscreen entry",
  );
  await drawn(page, "FULLSCREEN true");
  await page
    .getByRole("button", { name: "Exit fullscreen", exact: true })
    .click();
  await until(
    () => page.evaluate(() => !document.fullscreenElement),
    "fullscreen exit",
  );
  await page.setViewportSize({ width: 1280, height: 900 });
  console.log(
    "PASS browser fullscreen: trusted control, actual entry/exit and guest-visible state",
  );

  await page.addInitScript(() => {
    window.__pad = undefined;
    Object.defineProperty(navigator, "getGamepads", {
      value: () => (window.__pad ? [window.__pad] : []),
    });
  });
  await page.goto(url("gamepad"));
  await drawn(page, "NO CONTROLLER");
  await page.locator("canvas").click();
  await page.evaluate(() => {
    window.__pad = {
      index: 0,
      connected: true,
      id: "Browser fixture",
      mapping: "standard",
      timestamp: 1,
      axes: [1, 0, 0, -1],
      buttons: [{ value: 1, pressed: true, touched: true }],
    };
  });
  await drawn(page, "CONTROLLER READY");
  await page.evaluate(() => {
    window.__pad = undefined;
  });
  await clearCanvasTrace(page);
  await drawn(page, "NO CONTROLLER");
  await screenshot("gamepad");
  console.log(
    "PASS browser gamepad: host polling, active focus, worker snapshots, connection and disconnect",
  );

  await page.goto(url("clocks-randomness"));
  await drawn(page, "TIME / REACTION LAB");
  await page.locator("canvas").click();
  await page.keyboard.press("Space");
  await drawn(page, "HITS 1");
  await page.keyboard.press("d");
  await drawn(page, "SEEDED REPLAY");
  await page.keyboard.press("c");
  await drawn(page, "Timer cancelled");
  await screenshot("clocks-randomness");
  console.log(
    "PASS browser clocks/random: wall and monotonic clocks, timer control, native input and explicit deterministic replay",
  );

  // The host must remain responsive even when a guest blocks during init.
  await page.route("**/client/game.wasm", async (route) =>
    route.fulfill({
      contentType: "application/wasm",
      body: await readFile(hanging.file),
    }),
  );
  await page.goto(url("fullscreen"));
  await page.locator("[data-druid-error]").waitFor({ timeout: 10000 });
  assert.match(
    await page.locator("[data-druid-error]").innerText(),
    /stopped responding/,
  );
  await page.unroute("**/client/game.wasm");
  console.log("PASS browser watchdog: terminated blocked WASM initialization");

  const denied = await context.newPage();
  await installCanvasTrace(denied);
  await denied.addInitScript(() => {
    Object.defineProperty(document, "fullscreenEnabled", {
      configurable: true,
      value: true,
    });
    HTMLElement.prototype.requestFullscreen = () =>
      Promise.reject(
        new DOMException("Fullscreen permission denied", "NotAllowedError"),
      );
  });
  await denied.goto(url("fullscreen"));
  await drawn(denied, "DISPLAY / FULLSCREEN");
  await denied.getByRole("button", { name: "Fullscreen", exact: true }).click();
  await denied.locator("[data-druid-error]").waitFor();
  assert.match(
    await denied.locator("[data-druid-error]").innerText(),
    /permission denied/,
  );
  await denied.close();
  console.log(
    "PASS browser fullscreen denial: actionable host error without stopping the guest",
  );
  assert.deepEqual(errors, []);
  await context.close();
} finally {
  await browser.close();
  await host.close();
}
