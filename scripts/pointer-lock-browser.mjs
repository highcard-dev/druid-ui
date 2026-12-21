import { drawn, clearCanvasTrace, until } from "./browser-game-test-utils.mjs";

export async function verifyPointerLock(page) {
  const locked = () =>
    page.evaluate(
      () =>
        document.pointerLockElement?.getAttribute("data-druid-pointer") ===
        "canvas",
    );
  await page.locator("canvas").click();
  await until(locked, "trusted click locks the Canvas region");
  await drawn(page, "POINTER LOCK true");
  await page.mouse.move(360, 220, { steps: 4 });
  await drawn(page, "Mouse look / yaw");
  await clearCanvasTrace(page);
  await page.keyboard.press("l");
  await until(async () => !(await locked()), "guest releases pointer lock");
  await drawn(page, "POINTER LOCK false");
  await page.keyboard.press("l");
  await until(locked, "guest requests pointer lock from a key gesture");
  await drawn(page, "POINTER LOCK true");
  await page.evaluate(() => document.exitPointerLock());
  await clearCanvasTrace(page);
  await drawn(page, "POINTER LOCK false");
  console.log(
    "PASS pointer lock: trusted entry, relative mouse input, guest exit/request, external unlock",
  );
}
