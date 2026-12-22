import { build, preview } from "vite";
import { chromium } from "playwright";
import { copyFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
process.chdir(fileURLToPath(new URL(".", import.meta.url)));
const config = {
  configFile: false,
  publicDir: false,
  build: { outDir: "target/site" },
  preview: {
    host: "127.0.0.1",
    port: 0,
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
    },
  },
};
await build(config);
await copyFile("target/game.wasm", "target/site/game.wasm");
const server = await preview(config);
let browser;
try {
  browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL ?? "chrome",
  });
  const page = await browser.newPage({ viewport: { width: 480, height: 320 } });
  page.on("pageerror", console.error);
  page.on("console", (m) => console.log(m.text().slice(0, 250)));
  for (const mode of ["worker", "main"]) {
    const end = page.waitForEvent("console", {
      predicate: (m) => m.text().includes("WASI GPU OK"),
      timeout: 15000,
    });
    await page.goto(server.resolvedUrls.local[0] + "?" + mode);
    await end;
    const image = await page.screenshot();
    const pixel = await page.evaluate(
      async (data) => {
        const bmp = await createImageBitmap(new Blob([new Uint8Array(data)]));
        const ctx = new OffscreenCanvas(1, 1).getContext("2d");
        ctx.drawImage(bmp, -240, -160);
        return [...ctx.getImageData(0, 0, 1, 1).data];
      },
      [...image],
    );
    assert.deepEqual(pixel, [0, 255, 0, 255]);
    console.log(mode, "pixel verified");
  }
} finally {
  await browser?.close();
  await server.close();
}
