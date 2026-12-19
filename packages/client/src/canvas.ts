import { host, type HostContext } from "./host";
import type { CanvasClientExports } from "./types";

export interface CanvasHandlers {
  init(surface: number): void | Promise<void>;
}

export function createCanvasClient(
  setup: (context: HostContext) => CanvasHandlers,
): CanvasClientExports {
  const handlers = setup(host);
  return {
    init: async (surface) => handlers.init(surface),
  };
}
