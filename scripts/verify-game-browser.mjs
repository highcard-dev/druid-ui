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
  worldName: "druid-canvas",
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
    : {}),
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
  await page.addInitScript(() => {
    window.__audioContexts = [];
    window.__masterGains = [];
    const Original = AudioContext;
    window.AudioContext = class extends Original {
      constructor(...args) {
        super(...args);
        window.__audioContexts.push(this);
      }
    };
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (...args) {
      if (this instanceof GainNode && args[0] instanceof AudioDestinationNode)
        window.__masterGains.push(this);
      return connect.apply(this, args);
    };
  });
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
    if (name === "tiktok") {
      const previous = page.viewportSize();
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForFunction(() => {
        const canvas = document.querySelector(
            "[data-activity=active] [data-druid-canvas-root] canvas",
          ),
          bounds = canvas.getBoundingClientRect();
        return (
          bounds.width === innerWidth &&
          canvas.width === Math.round(innerWidth * devicePixelRatio)
        );
      });
      await page.screenshot({ path: "examples/tiktok/docs/mobile.jpg" });
      await page.setViewportSize(previous);
    } else await page.screenshot({ path: `examples/${name}/docs/preview.png` });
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
  await page.reload();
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

  await page.goto(url("tiktok"));
  await drawn(page, "BREAKOUT");
  assert.equal(
    await page
      .locator("[data-activity=active] [data-druid-canvas-root] canvas")
      .count(),
    1,
  );
  await page
    .locator("[data-activity=active] [data-druid-canvas-root] canvas")
    .click();
  await page.keyboard.press("m");
  await drawn(page, "SOUND ON");
  assert(
    await page.evaluate(
      () =>
        window.__masterGains.length > 0 &&
        window.__masterGains.every((gain) => gain.gain.value === 0),
    ),
  );
  await page.getByRole("button", { name: "Enable sound" }).click();
  await until(
    () =>
      page.evaluate(() =>
        window.__masterGains.some((gain) => gain.gain.value === 1),
      ),
    "trusted audio unlock and master mute release",
  );
  await page
    .locator("[data-activity=active] [data-druid-canvas-root] canvas")
    .click();
  await page.keyboard.press("p");
  await drawn(page, "PAUSED");
  await page.getByRole("button", { name: "Next game" }).click();
  await drawn(page, "WAVE");
  await until(
    () =>
      page.evaluate(() =>
        window.__audioContexts.every((context) => context.state === "closed"),
      ),
    "inactive guest audio disposal",
  );
  await page.getByRole("button", { name: "Previous game" }).click();
  await drawn(page, "PAUSED");
  assert.equal(
    await page
      .locator("[data-activity=active] [data-druid-canvas-root] canvas")
      .count(),
    1,
  );
  await page.getByRole("button", { name: "Reload game" }).click();
  await drawn(page, "PAUSED");
  await screenshot("tiktok");
  await page
    .getByRole("group", { name: "Game navigation knob", exact: true })
    .focus();
  await page.keyboard.press("End");
  await page.locator("[data-druid-canvas-app=arena][data-activity=active]").waitFor();
  await drawn(page, "ORBIT / ARENA");
  await page.goto(url("tiktok") + "?broken");
  await drawn(page, "BREAKOUT");
  await page.getByRole("button", { name: "Next game" }).click();
  await page.getByRole("alert").waitFor();
  await page.getByRole("button", { name: "Next game" }).click();
  await page.locator("[data-druid-canvas-app=arena][data-activity=active]").waitFor();
  await drawn(page, "ORBIT / ARENA");
  assert.equal(
    await page
      .locator("[data-activity=active] [data-druid-canvas-root] canvas")
      .count(),
    1,
  );
  console.log(
    "PASS browser feed: independent guests, checkpoint restoration, reload, accessible knob, local failure and skip",
  );

  await page.goto(url("tiktok"));
  await drawn(page, "BREAKOUT");
  const canvas = await page
    .locator("[data-activity=active] [data-druid-canvas-root] canvas")
    .boundingBox();
  const touch = await context.newCDPSession(page);
  const gesture = async (x, from, to) => {
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x, y: from }],
    });
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x, y: to }],
    });
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
  };
  await gesture(
    canvas.x + canvas.width / 2,
    canvas.y + canvas.height * 0.7,
    canvas.y + canvas.height * 0.3,
  );
  assert.equal(
    await page.getByRole("button", { name: "Previous game" }).isDisabled(),
    true,
  );
  const rail = await page
    .getByRole("group", { name: "Game navigation knob", exact: true })
    .boundingBox();
  await gesture(
    rail.x + rail.width / 2,
    rail.y + rail.height / 2,
    rail.y + rail.height / 2 - 100,
  );
  await drawn(page, "WAVE");
  assert.equal(
    await page
      .getByRole("group", { name: "Game navigation knob", exact: true })
      .evaluate((e) => e.style.transform),
    "",
  );
  assert.equal(await page.getByRole("slider").count(), 0);
  await touch.detach();
  await page
    .getByRole("group", { name: "Game navigation knob", exact: true })
    .hover();
  await page.mouse.wheel(0, 600);
  await page.locator("[data-druid-canvas-app=arena][data-activity=active]").waitFor();
  await drawn(page, "ORBIT / ARENA");
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await until(
    async () =>
      (await page
        .locator("[data-activity=active] [data-druid-canvas-root] canvas")
        .count()) === 0,
    "hidden guest unmount",
  );
  await until(
    () =>
      page
        .workers()
        .every((worker) => !worker.url().includes("execution.worker")),
    "hidden guest worker disposal",
  );
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: false,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.locator("[data-druid-canvas-app=arena][data-activity=active]").waitFor();
  await drawn(page, "ORBIT / ARENA");
  console.log(
    "PASS browser feed input/lifetime: game swipe ownership, card-attached knob, wheel navigation, visibility teardown and restoration",
  );

  const hangBytes = await readFile(hanging.file);
  for (const size of [
    { width: 320, height: 568 },
    { width: 390, height: 844 },
    { width: 844, height: 390 },
  ]) {
    await page.setViewportSize(size);
    await page
      .getByRole("group", { name: "Game navigation knob", exact: true })
      .focus();
    await page.keyboard.press("Home");
    for (const title of ["BREAKOUT", "WAVE", "ORBIT / ARENA"]) {
      await drawn(page, title);
      await until(async () => {
        if (
          (await page
            .locator("[data-activity=active] [data-druid-canvas-root] canvas")
            .count()) !== 1
        )
          return false;
        const box = await page
          .locator("[data-activity=active] [data-druid-canvas-root] canvas")
          .boundingBox();
        return (
          Math.abs(box.x) < 1 &&
          Math.abs(box.y) < 1 &&
          Math.abs(box.width - size.width) < 1 &&
          Math.abs(box.height - size.height) < 1
        );
      }, `edge-to-edge ${title} at ${size.width}x${size.height}`);
      if (title !== "ORBIT / ARENA")
        await page.getByRole("button", { name: "Next game" }).click();
    }
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  console.log(
    "PASS browser mobile: all three real WASM guests fill portrait and landscape viewports",
  );

  await page.route("**/client/invaders.wasm", (route) =>
    route.fulfill({ contentType: "application/wasm", body: hangBytes }),
  );
  await page.goto(url("tiktok"));
  await drawn(page, "BREAKOUT");
  const started = Date.now();
  await page.getByRole("button", { name: "Next game" }).click();
  await page.getByRole("alert").waitFor({ timeout: 8000 });
  assert.match(await page.getByRole("alert").innerText(), /stopped responding/);
  assert(Date.now() - started < 8000, "Watchdog terminates a blocked init");
  await page.getByRole("button", { name: "Next game" }).click();
  await page.locator("[data-druid-canvas-app=arena][data-activity=active]").waitFor();
  await drawn(page, "ORBIT / ARENA");
  console.log(
    "PASS browser isolation: a real infinite-loop WASM init is terminated while feed controls stay responsive",
  );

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
  await denied.getByRole("alert").waitFor();
  assert.match(
    await denied.getByRole("alert").innerText(),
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
