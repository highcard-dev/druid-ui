import assert from "node:assert/strict";
import {
  installCanvasTrace,
  drawn as canvasDrawn,
  clearCanvasTrace,
  until,
  browserLaunchArgs,
  canvasLabelPoint,
} from "./browser-game-test-utils.mjs";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

// Exercise shipped artifacts, including worker/JCO/JSPI, rather than mocked guests.
export async function verifyCanvasBrowser(page, { game, gallery, embedding }) {
  await installCanvasTrace(page);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    window.__audioResumes = 0;
    if (new URLSearchParams(location.search).has("nogpu"))
      Object.defineProperty(navigator, "gpu", { value: undefined });
    if (window.AudioContext) {
      const resume = AudioContext.prototype.resume;
      AudioContext.prototype.resume = function () {
        window.__audioResumes++;
        return resume.call(this);
      };
    }
  });
  const drawn = (text) => canvasDrawn(page, text);
  const requests = [];
  page.on("request", (request) => requests.push(request.url()));
  await page.goto(game);
  await drawn("BREAKOUT");
  assert.equal(await page.locator("canvas").count(), 1);
  assert.equal(await page.locator("[data-druid-status]").count(), 0);
  assert.equal(
    requests.filter((url) => url.endsWith("/client/game.wasm")).length,
    1,
  );
  const dimensions = await page.locator("canvas").evaluate((c) => ({
    w: c.width,
    h: c.height,
    cw: c.getBoundingClientRect().width,
    ch: c.getBoundingClientRect().height,
    dpr: devicePixelRatio,
  }));
  assert.equal(dimensions.w, Math.round(dimensions.cw * dimensions.dpr));
  assert.equal(dimensions.h, Math.round(dimensions.ch * dimensions.dpr));
  await page.locator("canvas").click();
  await page.keyboard.press("p");
  await drawn("PAUSED");
  await page.keyboard.press("r");
  await drawn("TAP OR SPACE");
  await page.keyboard.press("m");
  await drawn("SOUND ON");
  assert.equal(await page.evaluate(() => window.__audioResumes), 1);
  const before = await page.locator("canvas").evaluate((c) => c.toDataURL());
  await page.keyboard.down("ArrowRight");
  try {
    await until(
      async () =>
        (await page.locator("canvas").evaluate((c) => c.toDataURL())) !==
        before,
      "Breakout to present a frame after moving right",
    );
  } finally {
    await page.keyboard.up("ArrowRight");
  }
  await page.setViewportSize({ width: 390, height: 760 });
  await page.waitForFunction(() => {
    const c = document.querySelector("canvas");
    return (
      c.width === Math.round(c.getBoundingClientRect().width * devicePixelRatio)
    );
  });
  const box = await page.locator("canvas").boundingBox();
  await page.touchscreen.tap(box.x + box.width * 0.7, box.y + box.height * 0.5);
  const touch = await page.context().newCDPSession(page);
  await touch.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: box.x + box.width * 0.6, y: box.y + box.height * 0.5 }],
  });
  await touch.send("Input.dispatchTouchEvent", {
    type: "touchCancel",
    touchPoints: [],
  });
  await touch.detach();
  const pause = await canvasLabelPoint(page, "PAUSE");
  await clearCanvasTrace(page);
  await page.touchscreen.tap(pause.x, pause.y);
  await drawn("PAUSED");
  const restart = await canvasLabelPoint(page, "RESTART");
  await clearCanvasTrace(page);
  await page.touchscreen.tap(restart.x, restart.y);
  await drawn("TAP OR SPACE");
  await page.keyboard.press("Tab");
  assert.equal(
    await page
      .locator("[data-druid-keyboard]")
      .evaluate((e) => e === document.activeElement),
    false,
  );
  console.log(
    "PASS browser Breakout: real canvas lifecycle, DPR, resize, keyboard/touch, audio, Tab",
  );

  await page.setViewportSize({ width: 1200, height: 800 });
  await page.goto(embedding);
  const shell = page.locator("[data-druid-openui-root]");
  await shell.waitFor();
  const checkSize = async () => {
    const { width, height } = await shell.boundingBox();
    await shell.getByText(`${width} × ${height} CSS px`).waitFor();
    return width;
  };
  const initialWidth = await checkSize();
  // Change only the parent allocation, keeping the browser and child game intact.
  await page.locator("#root").evaluate((root) => { root.style.width = "1100px"; });
  assert.equal(await checkSize(), initialWidth - 100);
  await drawn("BREAKOUT");
  assert.equal(await page.locator("[data-druid-viewport]").count(), 1);
  assert.equal(await page.locator("[data-druid-overlay]").count(), 1);
  assert.equal(await page.locator("[data-druid-canvas-app]").count(), 1);
  assert.deepEqual(
    await page.locator("[data-druid-error]").allTextContents(),
    [],
  );
  await page.locator("canvas").click();
  await page.keyboard.press("p");
  await drawn("PAUSED");
  console.log(
    "PASS browser embedding: separate child artifact, click-through overlay and focused child input",
  );

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(gallery);
  await page.waitForFunction(
    () =>
      document.querySelectorAll("[data-druid-canvas-app] canvas").length === 7,
  );
  await page.waitForFunction(
    () => !document.querySelector("[data-druid-status]"),
  );
  assert.deepEqual(
    await page.locator("[data-druid-error]").allTextContents(),
    [],
  );
  assert.equal(await page.locator("article.scene").count(), 6);
  const orbit = page.locator('[data-druid-canvas-app="orbit"] canvas');
  const first = await orbit.evaluate((c) => c.toDataURL());
  await until(
    async () => (await orbit.evaluate((c) => c.toDataURL())) !== first,
    "orbit canvas to present another frame",
  );
  await page.locator('[data-druid-canvas-app="audio"] canvas').click();
  await page.waitForFunction(() => window.__audioResumes > 0);
  await page
    .locator('[data-druid-canvas-app="video"] canvas')
    .scrollIntoViewIfNeeded();
  // Read each presented canvas just as a consumer of the gallery would.
  // A different, nontransparent frame proves both playback paths are advancing.
  for (const id of ["video", "decoded"]) {
    await page
      .locator(`[data-druid-canvas-app="${id}"] canvas`)
      .evaluate(async (canvas, id) => {
        const sample = document.createElement("canvas");
        sample.width = sample.height = 16;
        const context = sample.getContext("2d", { willReadFrequently: true });
        const deadline = performance.now() + 30000;
        let first;
        do {
          await new Promise(requestAnimationFrame);
          context.clearRect(0, 0, 16, 16);
          context.drawImage(canvas, 0, 0, 16, 16);
          const pixels = context.getImageData(0, 0, 16, 16).data;
          if (pixels.some((value, i) => i % 4 === 3 && value)) {
            if (first && pixels.some((value, i) => first[i] !== value)) return;
            first ??= pixels;
          }
          const error = document.querySelector("[data-druid-error]");
          if (error) throw new Error(error.textContent);
        } while (performance.now() < deadline);
        throw new Error(
          `${id} presented ${first ? "a static frame" : "no opaque pixels"}`,
        );
      }, id);
  }
  console.log(
    "PASS browser gallery: seven independent guests, canvas video, waveform audio and animation",
  );

  await page.goto(gallery + "?nogpu");
  await drawn("WebGPU adapter unavailable");
  assert.equal(await page.locator("[data-druid-canvas-app] canvas").count(), 7);
  assert.deepEqual(
    await page.locator("[data-druid-error]").allTextContents(),
    [],
  );
  console.log(
    "PASS browser unavailable GPU: local diagnostic with sibling guests intact",
  );

  await page.goto(gallery + "?invaders");
  await drawn("SCORE");
  await page.locator("canvas").click();
  await page.keyboard.press("p");
  await drawn("PRESS P TO RESUME");
  await page.keyboard.press("r");
  await page.keyboard.press("m");
  await page.waitForFunction(() => window.__audioResumes > 0);
  const left = await canvasLabelPoint(page, "← LEFT");
  const fire = await canvasLabelPoint(page, "FIRE");
  const fingers = await page.context().newCDPSession(page);
  await fingers.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [
      { ...left, id: 1 },
      { ...fire, id: 2 },
    ],
  });
  await page.waitForTimeout(120);
  await fingers.send("Input.dispatchTouchEvent", {
    type: "touchCancel",
    touchPoints: [],
  });
  await fingers.detach();
  await clearCanvasTrace(page);
  await page.keyboard.press("p");
  await drawn("PRESS P TO RESUME");
  assert.deepEqual(
    await page.locator("[data-druid-error]").allTextContents(),
    [],
  );
  console.log(
    "PASS browser Invaders: canvas lifecycle, pause/restart and sound",
  );

  await page.goto(gallery + "?checks");
  await page.getByRole("button", { name: "Run browser API checks" }).click();
  await page.waitForFunction(() =>
    document.body.innerText.includes('"canvas"'),
  );
  const report = await page
    .locator("p")
    .evaluateAll((elements) =>
      JSON.parse(
        elements.find(
          (e) =>
            e.textContent.startsWith("{") && e.textContent.includes('"canvas"'),
        ).textContent,
      ),
    );
  for (const name of ["canvas", "webgl", "audio", "video", "animation"])
    assert.equal(
      report[name].pass,
      true,
      `${name}: ${JSON.stringify(report[name])}`,
    );
  if (!report.webgpu.pass)
    assert.match(
      report.webgpu.error,
      /unavailable|unsupported|not supported|not enabled/i,
    );
  assert.equal(await page.locator("[data-druid-canvas-app]").count(), 0);
  assert.equal(await page.locator("canvas").count(), 4);
  assert.deepEqual(errors, []);
  console.log("PASS browser diagnostics: existing OpenUI/inline Canvas path");
}

export async function serve(directory, headers = {}) {
  const root = resolve(directory);
  const server = createServer(async (req, res) => {
    try {
      const path = resolve(
        root,
        "." + decodeURIComponent(new URL(req.url, "http://local").pathname),
      );
      if (path !== root && !path.startsWith(root + sep)) {
        res.writeHead(403).end();
        return;
      }
      const file =
        path === root || new URL(req.url, "http://local").pathname.endsWith("/")
          ? resolve(path, "index.html")
          : path;
      const data = await readFile(file);
      const mime =
        {
          ".html": "text/html",
          ".js": "text/javascript",
          ".wasm": "application/wasm",
          ".css": "text/css",
          ".webm": "video/webm",
        }[extname(file)] ?? "application/octet-stream";
      res.writeHead(200, { "Content-Type": mime, ...headers });
      res.end(data);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}/`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const { chromium } = await import("playwright");
  const hosts = await Promise.all(
    ["starter-game", "browser-apis", "canvas-embedding"].map((name) =>
      serve(`examples/${name}/dist`),
    ),
  );
  const browser = await chromium.launch({
    ...(process.env.CHROME_PATH
      ? { executablePath: process.env.CHROME_PATH }
      : {}),
    channel: "chromium",
    args: browserLaunchArgs(),
  });
  try {
    const page = await browser.newPage({
      hasTouch: true,
      deviceScaleFactor: 2,
    });
    page.setDefaultTimeout(45000);
    await verifyCanvasBrowser(page, {
      game: hosts[0].url,
      gallery: hosts[1].url,
      embedding: hosts[2].url,
    });
  } finally {
    await browser.close();
    await Promise.all(hosts.map((host) => host.close()));
  }
}
