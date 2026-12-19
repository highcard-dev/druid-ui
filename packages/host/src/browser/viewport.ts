import type { CanvasMetrics, ViewportMetrics } from "@druid-ui/client/types";

export function viewportMetrics({
  cssWidth: width,
  cssHeight: height,
  pixelRatio,
}: CanvasMetrics): ViewportMetrics {
  return { width, height, pixelRatio };
}

export function canvasMetrics({
  width,
  height,
  pixelRatio,
}: ViewportMetrics): CanvasMetrics {
  return {
    cssWidth: width,
    cssHeight: height,
    pixelRatio,
    backingWidth: Math.max(1, Math.round(width * pixelRatio)),
    backingHeight: Math.max(1, Math.round(height * pixelRatio)),
  };
}

export function measureViewport(element: HTMLElement): ViewportMetrics {
  const { width, height } = element.getBoundingClientRect();
  return { width, height, pixelRatio: window.devicePixelRatio || 1 };
}

/** Observe one app allocation, including DPR-only changes. */
export function observeViewport(
  element: HTMLElement,
  changed: (metrics: ViewportMetrics | null) => void,
) {
  let last: ViewportMetrics | null = null;
  let resolution: MediaQueryList | undefined;
  const measure = () => {
    const { width, height, pixelRatio } = measureViewport(element);
    if (width <= 0 || height <= 0) {
      if (last) changed(null);
      last = null;
    } else if (
      width !== last?.width ||
      height !== last.height ||
      pixelRatio !== last.pixelRatio
    ) {
      last = { width, height, pixelRatio };
      changed(last);
    }
  };
  const watchResolution = () => {
    resolution?.removeEventListener("change", watchResolution);
    resolution = window.matchMedia?.(
      `(resolution: ${window.devicePixelRatio || 1}dppx)`,
    );
    resolution?.addEventListener("change", watchResolution);
    measure();
  };
  const observer = new ResizeObserver(measure);
  observer.observe(element);
  window.addEventListener("resize", measure);
  watchResolution();
  return () => {
    observer.disconnect();
    resolution?.removeEventListener("change", watchResolution);
    window.removeEventListener("resize", measure);
  };
}

/** Serialize guest calls and collapse changes while init or resize is pending. */
export function observeResizes(
  element: HTMLElement,
  signal: AbortSignal,
  resize: (size: ViewportMetrics) => Promise<void>,
  fail: (cause: unknown) => void,
  init?: (size: ViewportMetrics) => Promise<void>,
) {
  let pending: ViewportMetrics | null = null;
  let updating = false;
  const stop = observeViewport(element, async (size) => {
    pending = size;
    if (!size || updating || signal.aborted) return;
    updating = true;
    try {
      if (init) {
        await init(size);
        init = undefined;
      }
      while (pending && !signal.aborted) {
        const next = pending;
        pending = null;
        await resize(next);
      }
    } catch (cause) {
      if (!signal.aborted) fail(cause);
    } finally {
      updating = false;
    }
  });
  if (signal.aborted) stop();
  else signal.addEventListener("abort", stop, { once: true });
}
