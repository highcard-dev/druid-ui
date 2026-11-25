import { host, type HostContext } from "./host";
import type {
  CanvasClientExports,
  CanvasMetrics,
  KeyboardExports,
  KeyEvent,
  PointerExports,
  PointerEvent,
} from "./types";

export interface CanvasContext extends HostContext {}
export interface CanvasHandlers {
  init(surface: number): void | Promise<void>;
  resize?(metrics: CanvasMetrics): void | Promise<void>;
  keyboard?(event: KeyEvent): void | Promise<void>;
  pointer?(event: PointerEvent): void | Promise<void>;
}

/** Export all three returned interfaces from a druid-canvas guest entry. */
export function createCanvasClient(
  setup: (context: CanvasContext) => CanvasHandlers,
): {
  canvasClient: CanvasClientExports;
  keyboard: KeyboardExports;
  pointer: PointerExports;
} {
  const handlers = setup({ ...host });
  return {
    canvasClient: {
      init: async (surface) => handlers.init(surface),
      resize: async (metrics) => handlers.resize?.(metrics),
    },
    keyboard: { handleEvent: async (event) => handlers.keyboard?.(event) },
    pointer: { handleEvent: async (event) => handlers.pointer?.(event) },
  };
}
