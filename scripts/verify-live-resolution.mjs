import { chromium } from "playwright";
import { serve } from "./verify-canvas-browser.mjs";
import { browserLaunchArgs } from "./browser-game-test-utils.mjs";

const site = await serve(process.argv[2] || "examples/starter-game/dist");
const browser = await chromium.launch({ args: browserLaunchArgs() });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const session = await page.context().newCDPSession(page);
  await page.goto(site.url);
  const surface = await page.waitForSelector("canvas");
  const check = async (ratio, top = 0, right = 0, bottom = 0, left = 0) => {
    await page.waitForFunction(
      ({ surface, ratio, top, right, bottom, left }) => {
        const r = surface.getBoundingClientRect();
        return (
          surface.isConnected &&
          devicePixelRatio === ratio &&
          r.x === left &&
          r.y === top &&
          r.width === innerWidth - left - right &&
          r.height === innerHeight - top - bottom &&
          surface.width === Math.round(r.width * ratio) &&
          surface.height === Math.round(r.height * ratio)
        );
      },
      { surface, ratio, top, right, bottom, left },
      { timeout: 10000 },
    );
  };
  await check(1);
  for (const deviceScaleFactor of [1.5, 2, 3, 1]) {
    await session.send("Emulation.setDeviceMetricsOverride", {
      width: 390,
      height: 844,
      mobile: false,
      deviceScaleFactor,
    });
    await check(deviceScaleFactor);
  }
  console.log("PASS live DPR changes on the mounted canvas");
  await session.send("Emulation.setSafeAreaInsetsOverride", {
    insets: { top: 34, bottom: 21, left: 7, right: 12 },
  });
  await check(1, 34, 12, 21, 7);
  console.log("PASS safe area on all four edges");
  await session.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1.5 });
  await page.waitForFunction(() => visualViewport.scale === 1.5);
  await check(1, 34, 12, 21, 7);
  console.log("PASS visual viewport zoom");
} finally {
  await browser.close();
  await site.close();
}
