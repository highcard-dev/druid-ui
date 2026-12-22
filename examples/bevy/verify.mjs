import { preview } from "vite";
import { chromium, webkit } from "playwright";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

const webgpu = process.argv.includes("--webgpu");
const server = await preview({
  configFile: false,
  preview: { host: "127.0.0.1", port: 0 },
});
let browser;
try {
  browser =
    process.env.BROWSER === "webkit"
      ? await webkit.launch()
      : await chromium.launch({
          channel: process.env.CHROME_CHANNEL || "chrome",
        });
  const page = await browser.newPage({
    viewport: { width: 1080, height: 670 },
    hasTouch: true,
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error" || m.text().includes("Caught rendering error:"))
      errors.push(m.text().slice(0, 250));
  });
  const url = server.resolvedUrls.local[0] + (webgpu ? "?backend=webgpu" : "");
  const assets = [];
  page.on("request", (r) => {
    if (r.url().includes("/pkg/")) assets.push(new URL(r.url()).pathname);
  });
  page.on("console", (m) => {
    if (m.text().includes("AdapterInfo")) console.log(m.text().slice(0, 460));
  });
  await page.goto(url);
  const canvas = page.frameLocator("iframe").locator("canvas");
  await canvas.waitFor({ state: "visible" });
  assert.equal(await canvas.count(), 1);
  assert.equal(await canvas.evaluate(() => self.origin), "null");
  assert.equal(
    await page.locator("iframe").getAttribute("sandbox"),
    "allow-scripts",
  );
  // Read the compositor output. This also catches a canvas that starts but stays blank.
  async function sample() {
    const png = await page.screenshot();
    return page.evaluate(async (data) => {
      const img = await createImageBitmap(
        await (await fetch("data:image/png;base64," + data)).blob(),
      );
      const { width: w, height: h } = img;
      const ctx = new OffscreenCanvas(w, h).getContext("2d");
      ctx.drawImage(img, 0, 0);
      img.close();
      const p = ctx.getImageData(0, 0, w, h).data;
      let title = 0,
        boat = 0,
        xsum = 0,
        water = 0;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4,
            r = p[i],
            g = p[i + 1],
            b = p[i + 2];
          if (g > 100 && b > 135 && r < 60) water++;
          if (r > 240 && g > 235 && b > 193 && b < 230) {
            if (y > h * 0.055 && y < h * 0.145) title++;
            if (y > h * 0.43 && y < h * 0.8) {
              boat++;
              xsum += x;
            }
          }
        }
      return { title, water, boat, x: xsum / (w * boat) };
    }, png.toString("base64"));
  }
  async function expectScene(name, check, timeout = 10000) {
    const until = Date.now() + timeout;
    let frame;
    do {
      assert.deepEqual(errors, []);
      frame = await sample();
      if (frame.boat > 100 && frame.water > 12000 && check(frame)) {
        console.log(name, frame);
        return;
      }
      await delay(100);
    } while (Date.now() < until);
    assert.fail(name + " " + JSON.stringify(frame));
  }
  await expectScene("Dock", (s) => s.title > 500, 30000);
  // Query only after a rendered frame so the test cannot create the context first.
  const context = await canvas.evaluate((el) => {
    if (el.getContext("webgpu")) return "webgpu";
    if (el.getContext("webgl2")) return "webgl2";
    return "unknown";
  });
  assert.equal(context, webgpu ? "webgpu" : "webgl2");
  const prefix = webgpu ? "/pkg/webgpu/" : "/pkg/";
  assert.deepEqual(assets.sort(), [
    prefix + "sunwake.js",
    prefix + "sunwake_bg.wasm",
  ]);
  console.log("Verified active canvas context", context);
  await page.keyboard.press("Space");
  await expectScene("Launch", (s) => !s.title);
  await page.keyboard.press("ArrowLeft");
  await expectScene("Steer", (s) => s.x < 0.4);
  await page.keyboard.press("p");
  await expectScene("Pause", (s) => s.title > 500);
  await page.keyboard.press("r");
  await expectScene("Restart", (s) => !s.title && Math.abs(s.x - 0.5) < 0.03);
  await page.setViewportSize({ width: 390, height: 844 });
  await expectScene("Resize", (s) => !s.title && Math.abs(s.x - 0.5) < 0.03);
  await page.touchscreen.tap(345, 490);
  await expectScene("Touch", (s) => s.x > 0.74);
  await page.touchscreen.tap(350, 30);
  await expectScene("Touch pause", (s) => s.title > 350);
  await page.touchscreen.tap(180, 420);
  await expectScene("Resume", (s) => !s.title);
  await expectScene("Crash", (s) => s.title > 350, 25000);
  await page.mouse.click(180, 420);
  await expectScene("Replay", (s) => !s.title && Math.abs(s.x - 0.5) < 0.03);
  await expectScene("Finish", (s) => s.title > 350, 40000);
  assert.deepEqual(errors, []);
  await page.route("**" + prefix + "sunwake.js", (route) =>
    route.fulfill({ status: 404 }),
  );
  await page.reload();
  await page.getByRole("alert").waitFor();
  assert.match(await page.getByRole("alert").innerText(), /404/);
  assert.equal(await page.locator("iframe").count(), 0);
  console.log("Missing artifact reported and frame disposed");
} finally {
  await browser?.close();
  await server.close();
}
