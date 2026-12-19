import { createCanvasClient } from "@druid-ui/client/canvas";
import { getMetrics } from "druid:openui/viewport";
import { log } from "druid:openui/host";
import type { ViewportClientExports } from "@druid-ui/client/types";
export const canvasClient = createCanvasClient(({ callTool, log }) => ({
  async init(surface) {
    if (getMetrics().width !== 50)
      throw new Error("Missing viewport during init");
    log(await callTool<string>("ready", { surface }));
  },
}));

export const viewportClient: ViewportClientExports = {
  async resize(size) {
    log(`size ${size.width}×${size.height}`);
  },
};
export const pointer = { async handleEvent() {} };
