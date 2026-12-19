import { createCanvasClient } from "@druid-ui/client/canvas";
import { writePixels } from "druid:openui/canvas";
export const canvasClient = createCanvasClient(() => ({
  init(surface) {
    writePixels(surface, new Uint8Array([255, 0, 0, 255]), 1, 1, 0, 0);
  },
}));

export const pointer = { async handleEvent() {} };
export const keyboard = { async handleEvent() {} };

export const viewportClient = { async resize() {} };
