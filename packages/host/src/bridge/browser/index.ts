import { wasiWebgpu } from "./wasi-webgpu";
import { webrtc } from "./webrtc";
import { capture } from "./capture";
import type { BrowserImports } from "@druid-ui/client/types";
import { Resources, imports } from "./resources";
import { Surfaces, type CanvasSurface } from "./surfaces";
import { canvas } from "./canvas";
import { webgl } from "./webgl";
import { webgpu } from "./webgpu";
import { audio } from "./audio";
import { video } from "./video";
import { http, type ConfirmHttpRequest } from "./http";
import { createWasi } from "../capabilities/wasi";
import type { SaveOptions } from "../capabilities/storage";
import type { MediaFocus } from "../capabilities/media-focus";
import { createPointerLock } from "../capabilities/pointer-lock";
import { createFullscreen } from "../capabilities/fullscreen";
import { sampleGamepads } from "../capabilities/gamepad";
import {
  createAnimation,
  type AnimationClock,
} from "../capabilities/animation";

export interface GuestInterop<C extends CanvasSurface = CanvasSurface> {
  imports: Record<string, Record<string, unknown>>;
  surfaces: Surfaces<C>;
}
export interface BrowserInterop<
  C extends CanvasSurface = HTMLCanvasElement,
> extends GuestInterop<C> {
  imports: BrowserImports & {
    "druid:openui/gamepad": typeof import("druid:openui/gamepad");
    "druid:openui/pointer-lock": ReturnType<typeof createPointerLock>;
    "druid:openui/fullscreen": ReturnType<typeof createFullscreen>;
  } & Record<string, Record<string, unknown>>;
  videoFrame?(player: number): Promise<ImageBitmap>;
}

/** Standard browser imports. Lifetime is exactly the guest's AbortSignal. */
export function createBrowserInterop(
  signal: AbortSignal,
  confirmHttpRequest?: ConfirmHttpRequest,
  options: SaveOptions & {
    restricted?: boolean;
    media?: MediaFocus;
    pointerRoot?: () => HTMLElement | null;
    fullscreenTarget?: () => HTMLElement | null;
    focused?: () => boolean;
    maxResources?: number;
    bundleBaseUrl?: string;
    canvas?: HTMLCanvasElement;
    animation?: AnimationClock;
  } = {},
): BrowserInterop {
  const resources = new Resources(signal, options.maxResources),
    surfaces = new Surfaces(
      resources,
      options.canvas
        ? (id) =>
            id === "canvas" ? options.canvas! : document.createElement("canvas")
        : undefined,
    );
  const mediaCapture = capture(resources, signal, options.restricted);
  const animation = options.animation ?? createAnimation(signal);
  return {
    surfaces,
    videoFrame: (player) =>
      createImageBitmap(resources.get<HTMLVideoElement>(player, "video")),
    imports: {
      ...mediaCapture.imports,
      "druid:openui/webrtc": webrtc(resources, signal, mediaCapture, options.restricted),
      ...createWasi(signal, { ...options, resources }),
      "druid:openui/pointer-lock": imports(
        createPointerLock(options.pointerRoot ?? (() => null), signal),
        signal,
      ),
      "druid:openui/fullscreen": imports(
        createFullscreen(options.fullscreenTarget ?? (() => null)),
        signal,
      ),
      "druid:openui/gamepad": {
        snapshot: () => sampleGamepads(options.focused?.() ?? false),
      },
      "druid:openui/http": imports(
        http(signal, confirmHttpRequest, options.bundleBaseUrl),
        signal,
      ),
      "druid:openui/canvas": imports(canvas(surfaces, resources), signal),
      "druid:openui/webgl": imports(webgl(surfaces, resources), signal),
      ...wasiWebgpu(surfaces, resources, signal),
      "druid:openui/webgpu": imports(webgpu(surfaces, resources), signal),
      "druid:openui/audio": imports(
        audio(resources, signal, options.media),
        signal,
      ),
      "druid:openui/video": imports(
        video(surfaces, resources, options.media, options.restricted),
        signal,
      ),
      "druid:openui/animation": imports(
        { now: animation.now, nextFrame: animation.nextFrame },
        signal,
      ),
    },
  };
}
