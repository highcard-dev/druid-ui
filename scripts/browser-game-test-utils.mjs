import assert from "node:assert/strict";
import { setTimeout } from "node:timers/promises";

// Playwright serializes this function into either the page or its worker.
function traceCanvas() {
  const worker = typeof document === "undefined";
  const prototype = worker
    ? OffscreenCanvasRenderingContext2D.prototype
    : CanvasRenderingContext2D.prototype;
  const labels = (globalThis.__canvasLabels = []);
  const fillText = prototype.fillText;
  prototype.fillText = function (text, x, y, ...rest) {
    labels.push({ text: String(text), x, y });
    if (labels.length > 100) labels.shift();
    return fillText.call(this, text, x, y, ...rest);
  };
  if (worker) {
    const contexts = (globalThis.__videoContexts = new Set());
    const drawImage = prototype.drawImage;
    prototype.drawImage = function (...args) {
      const result = drawImage.apply(this, args);
      contexts.add(this);
      return result;
    };
  }
}

export async function installCanvasTrace(page) {
  await page.addInitScript(traceCanvas);
  page.on(
    "worker",
    (worker) => void worker.evaluate(traceCanvas).catch(() => {}),
  );
  await page.route("**/*execution.worker*.js", async (route) => {
    if (!new URL(page.url()).searchParams.has("nogpu")) return route.continue();
    const response = await route.fetch();
    await route.fulfill({
      response,
      body: `Object.defineProperty(navigator, "gpu", {value: undefined});\n${await response.text()}`,
    });
  });
}
export async function canvasText(page) {
  const labels = () =>
    (globalThis.__canvasLabels ?? []).map((label) => label.text);
  const values = await Promise.all([
    page.evaluate(labels),
    ...page.workers().map((worker) => worker.evaluate(labels).catch(() => [])),
  ]);
  return values.flat();
}

export async function clearCanvasTrace(page) {
  const clear = () => globalThis.__canvasLabels?.splice(0);
  await Promise.all([
    page.evaluate(clear),
    ...page.workers().map((worker) => worker.evaluate(clear).catch(() => {})),
  ]);
}
export async function until(test, description, timeout = 30000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await test()) return;
    await setTimeout(50);
  }
  assert.fail(`Timed out: ${description}`);
}
export async function drawn(page, value) {
  await until(async () => {
    const errors = await page.locator("[data-druid-error]").allTextContents();
    assert.deepEqual(
      errors,
      [],
      `Canvas runtime error while waiting for ${value}`,
    );
    return (await canvasText(page)).some((text) => text.includes(value));
  }, `canvas text ${value}`);
}
export async function logicalPoint(page, x, y, width = 960, height = 540) {
  const bounds = await page.locator("canvas").boundingBox();
  assert(bounds, "Mounted canvas");
  const scale = Math.min(bounds.width / width, bounds.height / height);
  return {
    x: bounds.x + (bounds.width - width * scale) / 2 + x * scale,
    y: bounds.y + (bounds.height - height * scale) / 2 + y * scale,
  };
}
// macOS Chrome's SwiftShader backend can block worker WebGL context creation.
// Use its native GPU backend there; Linux CI uses software rendering explicitly.
export function browserLaunchArgs() {
  return [
    "--enable-unsafe-webgpu",
    ...(process.platform !== "darwin" || process.env.DRUID_SOFTWARE_GPU === "1"
      ? ["--use-angle=swiftshader"]
      : []),
  ];
}

/** Hit the actual rendered canvas label, independent of its responsive layout. */
export async function canvasLabelPoint(page, text) {
  let label;
  await until(async () => {
    const values = await Promise.all(
      page
        .workers()
        .map((worker) =>
          worker
            .evaluate(
              (text) =>
                (globalThis.__canvasLabels ?? []).findLast(
                  (label) => label.text === text,
                ),
              text,
            )
            .catch(() => undefined),
        ),
    );
    label = values.find(Boolean);
    return !!label;
  }, `rendered control ${text}`);
  const canvas = page.locator("canvas");
  const bounds = await canvas.boundingBox();
  const pixels = await canvas.evaluate((canvas) => ({
    width: canvas.width,
    height: canvas.height,
  }));
  return {
    x: bounds.x + (label.x / pixels.width) * bounds.width + 6,
    y: bounds.y + (label.y / pixels.height) * bounds.height - 8,
  };
}
