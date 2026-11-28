import { dimensions, Resources } from "./resources";
import type { CanvasMetrics } from "@druid-ui/client/types";
export type CanvasSurface = HTMLCanvasElement | OffscreenCanvas;

export class Surfaces<C extends CanvasSurface = HTMLCanvasElement> {
  private canvases = new Map<string, number>();
  private videos = new Map<string, HTMLVideoElement>();
  constructor(
    private resources: Resources,
    private factory?: (id: string, width: number, height: number) => C,
    private measure?: (canvas: CanvasSurface) => CanvasMetrics,
  ) {}
  canvas(id: string, width: number, height: number) {
    dimensions(width, height);
    const existing = this.canvases.get(id);
    if (existing !== undefined) return existing;
    const element = this.factory
      ? this.factory(id, width, height)
      : (document.createElement("canvas") as C);
    element.width = width;
    element.height = height;
    if ("style" in element) {
      element.style.maxWidth = "100%";
      // Backing-store changes must not change CSS layout and trigger resize feedback.
      element.style.width = `${width}px`;
      element.style.height = "auto";
      element.style.display = "block";
    }
    const handle = this.resources.add("canvas", element, () => {
      if ("remove" in element) element.remove();
      element.width = element.height = 0;
      this.canvases.delete(id);
    });
    this.canvases.set(id, handle);
    return handle;
  }
  getCanvas(handle: number) {
    return this.resources.get<C>(handle, "canvas");
  }
  metrics(handle: number): CanvasMetrics {
    const element = this.getCanvas(handle);
    if (this.measure) return this.measure(element);
    const rect =
      "getBoundingClientRect" in element
        ? element.getBoundingClientRect()
        : { width: element.width, height: element.height };
    return {
      cssWidth: rect.width,
      cssHeight: rect.height,
      pixelRatio: globalThis.devicePixelRatio || 1,
      backingWidth: element.width,
      backingHeight: element.height,
    };
  }
  context2d(handle: number) {
    const context = this.getCanvas(handle).getContext("2d") as
      CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (!context)
      throw new Error(
        "Canvas 2D unavailable or surface already uses a different context",
      );
    return context;
  }
  video(id: string) {
    let element = this.videos.get(id);
    if (!element) {
      element = document.createElement("video");
      element.controls = true;
      element.playsInline = true;
      element.preload = "metadata";
      element.crossOrigin = "anonymous";
      element.style.maxWidth = "100%";
      this.videos.set(id, element);
    }
    return element;
  }
  removeVideo(id: string) {
    this.videos.delete(id);
  }
}
