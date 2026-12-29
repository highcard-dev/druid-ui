import type * as W from "wasi:webgpu/webgpu@0.3.0-rc.2";
import api, {
  inner,
  GpuTexture,
  GpuDevice,
  GpuDeviceLostInfo,
  GpuError,
  GpuRenderPipeline,
  GpuComputePipeline,
  convertTextureFormatWasiToWeb as format,
  convertTextureUsageWasiToWeb as usage,
} from "@wasi-gfx/wasi-gfx-shim/webgpu";
import { imports, type Resources } from "./resources";
import type { CanvasSurface, Surfaces } from "./surfaces";

const dispose = Symbol.dispose ?? Symbol.for("dispose");

export function wasiWebgpu(
  surfaces: Surfaces<CanvasSurface>,
  resources: Resources,
  signal: AbortSignal,
  progress?: (stage: "graphics" | "configured" | "submitted") => void,
) {
  // Resource identity is local to this instance. Never patch shared shim
  // prototypes. Keep draw/dispatch methods off the allocation path.
  let acquired = false;
  const devices = new WeakMap<W.GpuDevice, GPUDevice>();
  function track<T extends object>(value: T, release: () => void = () => {}) {
    const id = resources.add("wasi-gpu", value, release);
    let live = true;
    Object.defineProperty(value, dispose, {
      value() {
        if (!live || signal.aborted) return;
        live = false;
        resources.remove(id);
      },
    });
    return value;
  }
  function bindDevice(device: W.GpuDevice, owner?: W.GpuDevice) {
    const native = (device as W.GpuDevice & { [inner]: GPUDevice })[inner];
    devices.set(device, native);
    // Dropping a device handle must not invalidate its living child objects.
    // Keep ownership until explicit destroy, device loss, or session abort.
    if (owner) device.destroy = owner.destroy;
    else {
      const destroy = () => native.destroy();
      if (signal.aborted) {
        destroy();
        signal.throwIfAborted();
      }
      const key = resources.add("wasi-gpu-device", native, destroy);
      let live = true;
      device.destroy = () => {
        if (!live || signal.aborted) return;
        live = false;
        resources.remove(key);
      };
      void native.lost.then(() => device.destroy());
    }
    device.lost = () =>
      native.lost.then((info) => track(new GpuDeviceLostInfo(info)));
    device.onUncapturedError = () => errors(native, signal);
    device.queue = () => {
      const q = api.GpuDevice.prototype.queue.call(device);
      if (progress) {
        const submit = q.submit.bind(q);
        q.submit = (commands) => {
          submit(commands);
          if (acquired && progress) {
            progress("submitted");
            progress = undefined;
            q.submit = submit;
          }
        };
      }
      q.onSubmittedWorkDone = () => native.queue.onSubmittedWorkDone();
      q.writeBufferWithCopy = (buffer, offset, data, start, length) => {
        try {
          native.queue.writeBuffer(
            (buffer as W.GpuBuffer & { [inner]: GPUBuffer })[inner],
            Number(offset),
            data as Uint8Array<ArrayBuffer>,
            Number(start ?? 0),
            length === undefined ? undefined : Number(length),
          );
        } catch (e) {
          throw { kind: { tag: "operation-error" }, message: String(e) };
        }
      };
      return track(q);
    };
    // Reuse the pinned shim's descriptor translation with the asynchronous
    // browser entry points. No browser object or shared prototype is mutated.
    const asyncDevice = {
      [inner]: {
        createComputePipeline: (desc: GPUComputePipelineDescriptor) =>
          native.createComputePipelineAsync(desc),
        createRenderPipeline: (desc: GPURenderPipelineDescriptor) =>
          native.createRenderPipelineAsync(desc),
      },
    };
    device.createComputePipelineAsync = async (desc) => {
      try {
        const pending = api.GpuDevice.prototype.createComputePipeline.call(
          asyncDevice,
          desc,
        );
        return new GpuComputePipeline(
          await (
            pending as unknown as { [inner]: Promise<GPUComputePipeline> }
          )[inner],
        );
      } catch (e) {
        throw pipelineError(e);
      }
    };
    device.createRenderPipelineAsync = async (desc) => {
      try {
        const pending = api.GpuDevice.prototype.createRenderPipeline.call(
          asyncDevice,
          desc,
        );
        return new GpuRenderPipeline(
          await (pending as unknown as { [inner]: Promise<GPURenderPipeline> })[
            inner
          ],
        );
      } catch (e) {
        throw pipelineError(e);
      }
    };
    for (const name of Object.getOwnPropertyNames(api.GpuDevice.prototype)) {
      if (!name.startsWith("create")) continue;
      const create = Reflect.get(device, name);
      Object.defineProperty(device, name, {
        value(...args: unknown[]) {
          signal.throwIfAborted();
          const value = Reflect.apply(create, device, args) as object;
          return value instanceof Promise
            ? value.then((v) => track(v))
            : track(value);
        },
      });
    }
    return device;
  }
  function getGpu() {
    signal.throwIfAborted();
    if (typeof navigator === "undefined" || !navigator.gpu)
      throw new Error("WebGPU unavailable");
    const gpu = api.getGpu();
    const request = gpu.requestAdapter.bind(gpu);
    gpu.requestAdapter = async (options) => {
      signal.throwIfAborted();
      progress?.("graphics");
      const adapter = await request(options);
      if (!adapter) return;
      const acquire = adapter.requestDevice.bind(adapter);
      adapter.requestDevice = async (descriptor) => {
        try {
          signal.throwIfAborted();
          return bindDevice(await acquire(descriptor));
        } catch (error) {
          throw {
            kind: {
              tag:
                error instanceof TypeError ? "type-error" : "operation-error",
            },
            message: String(error),
          };
        }
      };
      return track(adapter);
    };
    return track(gpu);
  }
  const contexts = new Map<GPUCanvasContext, W.GpuCanvasConfiguration>();
  signal.addEventListener(
    "abort",
    () => {
      for (const context of contexts.keys()) context.unconfigure();
      contexts.clear();
    },
    { once: true },
  );
  class Context {
    constructor(readonly context: GPUCanvasContext) {}
    configure(config: W.GpuCanvasConfiguration) {
      signal.throwIfAborted();
      const device = devices.get(config.device);
      if (!device) throw new Error("Unowned GPU device");
      this.context.configure({
        device,
        format: format(config.format),
        usage: config.usage && usage(config.usage),
        viewFormats: config.viewFormats?.map(format),
        alphaMode: config.alphaMode,
        colorSpace: config.colorSpace,
        toneMapping: config.toneMapping,
      });
      contexts.set(this.context, config);
      progress?.("configured");
    }
    getConfiguration() {
      signal.throwIfAborted();
      const config = contexts.get(this.context);
      if (!config) return;
      const native = devices.get(config.device)!;
      const device = new GpuDevice(native);
      return { ...config, device: track(bindDevice(device, config.device)) };
    }
    getCurrentTexture() {
      signal.throwIfAborted();
      const texture = track(new GpuTexture(this.context.getCurrentTexture()));
      acquired = true;
      return texture;
    }
    unconfigure() {
      signal.throwIfAborted();
      this.context.unconfigure();
      contexts.delete(this.context);
    }
  }
  return {
    "wasi:webgpu/webgpu": { ...api, getGpu, GpuCanvasContext: Context },
    "druid:openui/gpu-surface": imports(
      {
        open(surface: number) {
          const context = surfaces.getCanvas(surface).getContext("webgpu");
          if (!context) throw new Error("WebGPU canvas unavailable");
          return track(new Context(context as GPUCanvasContext));
        },
      },
      signal,
    ),
  };
}

function pipelineError(error: unknown) {
  return {
    kind: {
      tag: "gpu-pipeline-error",
      val: error instanceof GPUPipelineError ? error.reason : "internal",
    },
    message: String(error),
  };
}

async function* errors(device: GPUDevice, signal: AbortSignal) {
  const pending: GPUError[] = [];
  let wake: (() => void) | undefined;
  let closed = false;
  const close = () => {
    closed = true;
    wake?.();
  };
  const receive = (event: GPUUncapturedErrorEvent) => {
    if (pending.length < 64) pending.push(event.error);
    wake?.();
  };
  signal.throwIfAborted();
  signal.addEventListener("abort", close, { once: true });
  device.addEventListener("uncapturederror", receive);
  void device.lost.then(close);
  try {
    while (!closed) {
      if (!pending.length)
        await new Promise<void>((resolve) => {
          wake = resolve;
        });
      while (pending.length) yield new GpuError(pending.shift()!);
    }
  } finally {
    signal.removeEventListener("abort", close);
    device.removeEventListener("uncapturederror", receive);
  }
}
