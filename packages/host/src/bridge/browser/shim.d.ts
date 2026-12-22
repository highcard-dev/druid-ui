// The published shim has no declaration files. Keep the boundary tied to
// the pinned guest WIT and declare only the native conversions we use.
declare module "@wasi-gfx/wasi-gfx-shim/webgpu" {
  import type * as W from "wasi:webgpu/webgpu@0.3.0-rc.2";
  const api: typeof W;
  export default api;
  export const inner: unique symbol;
  export const GpuDeviceLostInfo: new (
    info: GPUDeviceLostInfo,
  ) => W.GpuDeviceLostInfo;
  export const GpuError: new (error: GPUError) => W.GpuError;
  export const GpuRenderPipeline: new (
    pipeline: GPURenderPipeline,
  ) => W.GpuRenderPipeline;
  export const GpuComputePipeline: new (
    pipeline: GPUComputePipeline,
  ) => W.GpuComputePipeline;
  export const GpuTexture: new (texture: GPUTexture) => W.GpuTexture;
  export const GpuDevice: new (device: GPUDevice) => W.GpuDevice;
  export function convertTextureUsageWasiToWeb(
    flags: W.GpuTextureUsage,
  ): number;
  export function convertTextureFormatWasiToWeb(
    format: W.GpuTextureFormat,
  ): GPUTextureFormat;
}
