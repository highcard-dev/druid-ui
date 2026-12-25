import { build, preview } from "vite";
import { chromium, webkit } from "playwright";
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
async function expectPixel(page, expected) {
  // WebKit can return the previous OffscreenCanvas frame on the first snapshot.
  // Bound the retries and require each color in order so a stale frame fails.
  let pixel;
  for (let attempt = 0; attempt < 8; attempt++) {
    const image = await page.screenshot({
      clip: { x: 240, y: 160, width: 1, height: 1 },
    });
    pixel = await page.evaluate(
      async (data) => {
        const bmp = await createImageBitmap(new Blob([new Uint8Array(data)]));
        const ctx = new OffscreenCanvas(1, 1).getContext("2d");
        ctx.drawImage(bmp, 0, 0);
        bmp.close();
        return [...ctx.getImageData(0, 0, 1, 1).data];
      },
      [...image],
    );
    if (expected.every((value, i) => value === pixel[i])) return;
    await page.evaluate(() => new Promise(requestAnimationFrame));
  }
  assert.deepEqual(pixel, expected);
}

try {
  const engine = process.env.BROWSER ?? "chromium";
  assert.ok(["chromium", "webkit"].includes(engine));
  browser =
    engine === "webkit"
      ? await webkit.launch()
      : await chromium.launch({
          channel: process.env.CHROME_CHANNEL ?? "chrome",
        });
  const page = await browser.newPage({ viewport: { width: 480, height: 320 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (m) => console.log(m.text().slice(0, 250)));
  let executions = 0;
  page.on("worker", (worker) => {
    if (worker.url().includes("execution.worker-")) executions++;
  });
  for (const mode of ["worker", "main"]) {
    executions = 0;
    const logged = (marker) =>
      page.waitForEvent("console", {
        predicate: (m) => m.text().includes(marker),
        timeout: 20000,
      });
    const first = logged("WASI GPU RED");
    await page.goto(server.resolvedUrls.local[0] + "?" + mode);
    await first;
    const finished = logged("WASI GPU OK");
    await expectPixel(page, [255, 0, 0, 255]);
    await finished;
    await expectPixel(page, [0, 255, 0, 255]);
    assert.equal(executions, mode === "worker" ? 1 : 0);
    assert.deepEqual(errors, []);
    console.log(engine, mode, "red to green verified");
  }
  // Remove WebGPU in the dedicated worker only. The page must still have a GPU.
  await page.route("**/execution.worker-*.js", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      body:
        "Object.defineProperty(navigator,'gpu',{value:undefined});\n" +
        (await response.text()),
    });
  });
  const failure = page.waitForEvent("console", {
    predicate: (m) =>
      m.type() === "error" && m.text().includes("WebGPU unavailable"),
    timeout: 15000,
  });
  await page.goto(server.resolvedUrls.local[0] + "?missing-gpu");
  await failure;
  assert.ok(await page.evaluate(() => !!navigator.gpu));
  console.log(engine, "missing worker WebGPU verified");
} finally {
  await browser?.close();
  await server.close();
}
