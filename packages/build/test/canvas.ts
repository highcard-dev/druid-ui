import { createCanvasClient } from "@druid-ui/client/canvas";
export const canvasClient = createCanvasClient(
  ({ callTool, log }) => ({
    async init(surface) {
      log(await callTool<string>("ready", { surface }));
    },
    async resize(size) {
      log(`size ${size.backingWidth}×${size.backingHeight}`);
    },
  }),
);

export const pointer = { async handleEvent() {} };
