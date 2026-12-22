import { preview } from "vite";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || "chrome",
});
try {
  for (const mode of ["worker", "main"]) {
    console.log(mode);
    const page = await browser.newPage({
      viewport: { width: 1080, height: 670 },
      hasTouch: true,
    });
    const errors = [];
    page.on("dialog", async (dialog) => {
      errors.push("Unexpected approval prompt " + dialog.message());
      await dialog.dismiss();
    });
    const assets = [];
    page.on("request", (r) => {
      const url = new URL(r.url());
      if (url.protocol === "http:" && !url.pathname.startsWith("/assets/"))
        assets.push(url.pathname);
    });
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error" || m.text().includes("Caught rendering error:"))
        errors.push(m.text().slice(0, 250));
    });
    page.on("console", (m) => {
      if (/panic |validation error|invalid .*gpu/i.test(m.text()))
        errors.push(m.text().slice(0, 250));
    });
    await page.goto(server.resolvedUrls.local[0] + "?" + mode);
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
    await expectScene("Dock", (s) => s.title > 500, 60000);
    assert.deepEqual(assets.slice(0, 2), ["/", "/game.wasm"]);
    assert.equal(assets.length, 3);
    assert.match(assets[2], /^\/hud-[a-f0-9]{64}\.ttf$/);
    assert.equal(await page.locator("iframe").count(), 0);
    assert.equal(await page.locator("canvas").count(), 1);
    await page.screenshot({ path: "game/target/" + mode + ".png" });
    await page.keyboard.press("Tab");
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
    await expectScene("Crash", (s) => s.title > 350, 45000);
    await page.mouse.click(180, 420);
    await expectScene("Replay", (s) => !s.title && Math.abs(s.x - 0.5) < 0.03);
    await expectScene("Finish", (s) => s.title > 350, 75000);
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
