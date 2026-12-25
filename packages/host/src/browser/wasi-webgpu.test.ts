import { afterEach, expect, it, vi } from "vitest";
import { createBrowserInterop } from "../bridge/browser";

afterEach(() => vi.unstubAllGlobals());

function setup() {
  const controller = new AbortController();
  const context = { configure: vi.fn(), unconfigure: vi.fn() };
  const canvas = document.createElement("canvas");
  vi.spyOn(canvas, "getContext").mockReturnValue(
    context as unknown as GPUCanvasContext,
  );
  const native = {
    destroy: vi.fn(),
    lost: new Promise(() => {}),
    queue: { writeBuffer: vi.fn(), onSubmittedWorkDone: vi.fn(async () => {}) },
  };
  const adapter = { requestDevice: vi.fn(async () => native) };
  vi.stubGlobal("navigator", { gpu: { requestAdapter: async () => adapter } });
  const browser = createBrowserInterop(controller.signal, undefined, {
    canvas,
  });
  const surface = browser.surfaces.canvas("canvas", 16, 16);
  const gpu = browser.imports[
    "wasi:webgpu/webgpu"
  ] as typeof import("wasi:webgpu/webgpu@0.3.0-rc.2");
  const open = (
    browser.imports[
      "druid:openui/gpu-surface"
    ] as typeof import("druid:openui/gpu-surface")
  ).open;
  return { controller, context, surface, native, gpu, open, adapter };
}
it("scopes standard canvas contexts to the owning guest and releases its device", async () => {
  const a = setup(),
    b = setup();
  const adapter = await b.gpu.getGpu().requestAdapter(undefined);
  const device = await adapter!.requestDevice(undefined);
  expect(() => a.open(999)).toThrow();
  expect(() =>
    a.open(a.surface).configure({ device, format: "rgba8unorm" }),
  ).toThrow("Unowned");
  const ctx = b.open(b.surface);
  ctx.configure({ device, format: "rgba8unorm" });
  expect(b.context.configure).toHaveBeenCalledWith(
    expect.objectContaining({ device: b.native, format: "rgba8unorm" }),
  );
  await device.queue().onSubmittedWorkDone();
  expect(b.native.queue.onSubmittedWorkDone).toHaveBeenCalledOnce();
  b.controller.abort();
  expect(b.context.unconfigure).toHaveBeenCalledOnce();
  expect(b.native.destroy).toHaveBeenCalledOnce();
  expect(() => ctx.getCurrentTexture()).toThrow();
  a.controller.abort();
});
it("destroys a GPU device if the guest closes while requesting it", async () => {
  const a = setup();
  const adapter = await a.gpu.getGpu().requestAdapter(undefined);
  const request = adapter!.requestDevice(undefined);
  a.controller.abort();
  await expect(request).rejects.toMatchObject({
    kind: { tag: "operation-error" },
  });
  expect(a.native.destroy).toHaveBeenCalledOnce();
});

it("reports missing WebGPU only when the guest requests it", () => {
  const { gpu, controller } = setup();
  vi.stubGlobal("navigator", {});
  expect(() => gpu.getGpu()).toThrow("WebGPU unavailable");
  controller.abort();
  expect(() => gpu.getGpu()).toThrow(/abort/i);
});
