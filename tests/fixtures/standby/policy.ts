// A red pixel means all speculative capability requests were denied.
import { createCanvasClient } from "@druid-ui/client/canvas";
import {
  open as audio,
  resume,
  play,
  startProcessor,
  close,
} from "druid:openui/audio";
import { open as video } from "druid:openui/video";
import { writePixels } from "druid:openui/canvas";
import { open as bucket } from "wasi:keyvalue/store@0.2.0-draft2";

export const canvasClient = createCanvasClient(({ callTool }) => ({
    async init(surface) {
      let context: number;
      try {
        context = audio(48000);
      } catch {
        const saves = bucket("default");
        saves.get("checkpoint");
        for (const operation of [
          () => resume(1),
          () => play(1, 1, 0, 1, true),
          () => startProcessor(1, new Uint8Array(), 1),
          () => video("preview", "./preview-probe.webm", false, true),
          () => callTool("previewProbe", {}),
          () => saves.set("checkpoint", new Uint8Array([1])),
          () => saves.delete("checkpoint"),
        ]) {
          let denied = false;
          try {
            await operation();
          } catch {
            denied = true;
          }
          if (!denied) throw new Error("Speculative operation succeeded");
        }
        writePixels(surface, Uint8Array.of(255, 0, 0, 255), 1, 1, 0, 0);
        return;
      }
      close(context);
      writePixels(surface, Uint8Array.of(0, 255, 0, 255), 1, 1, 0, 0);
    },
  }));

export const viewportClient = { async resize() {} };
