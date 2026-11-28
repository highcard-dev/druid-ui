import { ScrollView } from "./scroll-view";
import { Canvas } from "./canvas";
import { CanvasApp } from "./canvas-app";
import { Video } from "./video";
import { Keyboard } from "./keyboard";
import { Pointer } from "./pointer";
import { Viewport } from "./viewport";
import { Overlay } from "./overlay";

export {
  ScrollView,
  Canvas,
  CanvasApp,
  Video,
  Keyboard,
  Pointer,
  Viewport,
  Overlay,
};

/** Shared OpenUI definitions: register once in any host library. */
export const browserComponents = [
  ScrollView,
  Canvas,
  CanvasApp,
  Video,
  Keyboard,
  Pointer,
  Viewport,
  Overlay,
];
