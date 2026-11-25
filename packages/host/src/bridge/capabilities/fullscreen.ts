import type { FullscreenStatus } from "@druid-ui/client/types";

export function createFullscreen(target: () => HTMLElement | null) {
  const state = (): FullscreenStatus => {
    const element = target();
    return {
      supported: !!element?.requestFullscreen && !!document.fullscreenEnabled,
      active: !!element && document.fullscreenElement === element,
    };
  };
  return {
    state,
    async request() {
      const element = target();
      if (!state().supported || !element)
        throw new Error("Fullscreen is unavailable");
      // Called directly by the React helper's trusted event handler. A worker
      // request may instead be rejected by the browser's user-activation policy.
      await element.requestFullscreen();
    },
    async exit() {
      if (state().active) await document.exitFullscreen();
    },
  };
}
