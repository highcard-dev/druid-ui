import type { CanvasMetrics } from "@druid-ui/client/types";

/** Report CSS size and backing pixels together, including DPR-only changes. */
export function observeCanvasSize(
  element: HTMLElement,
  changed: (metrics: CanvasMetrics | null) => void,
) {
  let last: CanvasMetrics | null = null;
  let resolution: MediaQueryList | undefined;
  const measure = () => {
    const { width, height } = element.getBoundingClientRect();
    const pixelRatio = window.devicePixelRatio || 1;
    if (width <= 0 || height <= 0) {
      if (last) changed(null);
      last = null;
    } else if (
      width !== last?.cssWidth ||
      height !== last.cssHeight ||
      pixelRatio !== last.pixelRatio
    ) {
      last = {
        cssWidth: width,
        cssHeight: height,
        backingWidth: Math.max(1, Math.round(width * pixelRatio)),
        backingHeight: Math.max(1, Math.round(height * pixelRatio)),
        pixelRatio,
      };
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
  window.visualViewport?.addEventListener("resize", measure);
  watchResolution();
  // Some embedded Chromium hosts change DPR without a resize or media query
  // event. Read only the ratio until it changes, never poll layout.
  const checkRatio = window.setInterval(() => {
    if (
      !document.hidden &&
      last &&
      last.pixelRatio !== window.devicePixelRatio
    ) {
      watchResolution();
    }
  }, 500);
  return () => {
    window.clearInterval(checkRatio);
    window.visualViewport?.removeEventListener("resize", measure);
    observer.disconnect();
    resolution?.removeEventListener("change", watchResolution);
    window.removeEventListener("resize", measure);
  };
}
