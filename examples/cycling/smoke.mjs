import { mockGatt } from "./mock-gatt.mjs";
import { chromium } from "playwright";
import { preview } from "vite";
import assert from "node:assert/strict";
const server = process.env.CYCLING_PREVIEW
  ? undefined
  : await preview({ preview: { port: 4187, host: "127.0.0.1" } });
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.error(e));
  page.on("console", (m) => {
    if (m.type() === "error") console.error(m.text());
  });
  await page.addInitScript(mockGatt);
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto(process.env.CYCLING_PREVIEW ?? server.resolvedUrls.local[0]);
  const click = async (label) => {
    await page
      .getByRole("button", { name: label, exact: true })
      .click({ timeout: 6000 });
    if (label.startsWith("Pair "))
      await page
        .getByRole("button", { name: "Choose device" })
        .click({ timeout: 4000 });
  };
  const see = (label) =>
    page.getByText(label, { exact: false }).first().waitFor({ timeout: 4000 });
  try {
    await click("Start simulator");
    await see("SIMULATION");
    await click("+");
    await see("17 / 24");
    await click("Request control");
    await see("Control active");
    await click("Apply ERG");
    await see("Simulated erg");
    await click("Apply Gradient");
    await see("Simulated road");
    await click("Apply Fan");
    await see("Reported 30%");
    await click("Notifications");
    await see("2ad2");
    await click("Exit simulator");
    await see("Disconnected");
    await page.setViewportSize({ width: 375, height: 820 });
    await click("Equipment");
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await page.getByRole("button", { name: "Pair KICKR CORE 2" }).click();
    await click("Cancel");
    await see("Device selection cancelled");
    await page.evaluate(() => {
      window.stallPicker = true;
    });
    await click("Pair KICKR CORE 2");
    await see("Waiting for the Bluetooth picker");
    await click("Cancel pairing");
    await page.evaluate(() => {
      window.stallPicker = false;
    });
    await click("Pair KICKR CORE 2");
    await see("205");
    await click("Pair Zwift Ride 2");
    await see("17 / 24");
    await see("Right -50");
    await click("Pair second controller");
    await see("18 / 24");
    await click("Pair HEADWIND");
    await see("Connected · Test a026");
    await click("Request control");
    await see("Control active");
    await click("Apply ERG");
    await see("FTMS 0x05");
    await click("Apply Resistance");
    await see("FTMS 0x04");
    await click("Apply Gradient");
    await see("FTMS 0x11");
    await click("Apply Fan");
    await see("Reported 30%");
    await click("Stop & disconnect");
    await see("Pair KICKR CORE 2");
    const writes = await page.evaluate(() => window.commands);
    for (const cmd of [
      [0],
      [7],
      [5, 150, 0],
      [4, 10, 0],
      [2, 30, 0, 0],
      [8, 1],
    ])
      assert(
        writes.some((sent) => String(sent) === String(cmd)),
        JSON.stringify(writes),
      );
    await click("GATT explorer");
    await click("Pair device");
    await see("1826 / 2acc");
    await page
      .getByRole("button", { name: "read", exact: true })
      .first()
      .click();
    await see("00 00 00 00 0c 20 00 00");
    console.log("Cycling guest and GATT smoke passed");
  } catch (e) {
    console.error((await page.locator("body").innerText()).slice(0, 850));
    throw e;
  }
} finally {
  await browser.close();
  await server?.close();
}
