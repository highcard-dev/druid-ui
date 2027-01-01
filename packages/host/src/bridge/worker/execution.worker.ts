/// <reference lib="webworker" />
import { bindWorkerAvatars } from "../avatars";
import { bluetoothBindings } from "../browser/bluetooth";
import { wasiWebgpu } from "../browser/wasi-webgpu";
import { viewportMetrics } from "../../browser/viewport";
import { rtcBindings } from "../browser/webrtc";
import { mediaBindings } from "../browser/capture";
import { remoteOps } from "../browser/resource-api";
import { socketBindings } from "../browser/websocket";
import type {
  CanvasMetrics,
  FullscreenStatus,
  PointerLockStatus,
  GamepadState,
} from "@druid-ui/client/types";
import {
  loadCanvasClient,
  type CanvasWasmClient,
  type PreparedWasm,
} from "../component";
import { Resources, imports } from "../browser/resources";
import { Surfaces } from "../browser/surfaces";
import { canvas } from "../browser/canvas";
import { webgl } from "../browser/webgl";
import { webgpu } from "../browser/webgpu";
import { video } from "../browser/video";
import { createWasi } from "../capabilities/wasi";
import { WorkerPresentation } from "./presentation";
import { RpcPeer } from "./rpc";
import type { CanvasRuntimeLimits } from "../session";
import {
  createAnimation,
  type AnimationClock,
} from "../capabilities/animation";

const scope = globalThis as unknown as DedicatedWorkerGlobalScope;
const controller = new AbortController();
let ready: Promise<CanvasWasmClient> | undefined;
let gamepads: GamepadState[] = [];
let pointerLock: PointerLockStatus = {
  supported: false,
  active: false,
  region: undefined,
};
let fullscreen: FullscreenStatus = { supported: false, active: false };
let metrics: CanvasMetrics;
let surface: OffscreenCanvas;
let active = true;
let presentation: WorkerPresentation | undefined;
let animation: AnimationClock | undefined;
const report = (cause: unknown) =>
  scope.postMessage({
    kind: "runtime-error",
    message: cause instanceof Error ? cause.message : String(cause),
  });
const rpc = new RpcPeer(scope, controller.signal, async ([method], args) => {
  const client = await ready;
  if (!client) throw new Error("Canvas worker has not booted");
  if (!active && ["keyboard", "pointer", "resize"].includes(method!)) return;
  switch (method) {
    case "invoke":
      return client.invoke!(args[0] as string, args[1] as string, args[2] as unknown[]);
    case "init":
      return client.init(1);
    case "resize":
      metrics = args[0] as CanvasMetrics;
      if (surface.width !== metrics.backingWidth)
        surface.width = metrics.backingWidth;
      if (surface.height !== metrics.backingHeight)
        surface.height = metrics.backingHeight;
      return client.resize(metrics);
    case "keyboard":
      return client.dispatchKey?.(
        args[0] as Parameters<NonNullable<CanvasWasmClient["dispatchKey"]>>[0],
      );
    case "pointer":
      return client.dispatchPointer?.(
        args[0] as Parameters<
          NonNullable<CanvasWasmClient["dispatchPointer"]>
        >[0],
      );
    case "suspend":
      return client.suspend?.(
        args[0] as Parameters<NonNullable<CanvasWasmClient["suspend"]>>[0],
      );
    default:
      throw new Error(`Unknown guest call: ${method}`);
  }
});

type Boot = {
  kind: "boot";
  prepared: Omit<PreparedWasm, "bytes">;
  canvas: OffscreenCanvas;
  metrics: CanvasMetrics;
  trackStartup: boolean;
  localAvatars: boolean;
  remote: Record<string, string[]>;
  options: {
    restricted?: boolean;
    storageId?: string;
    /** @internal Host-selected cache partition for a connected provider. */
    connectedCacheId?: string;
    limits?: CanvasRuntimeLimits;
    speculative?: boolean;
    park?: Int32Array;
  };
};
scope.addEventListener("message", (event: MessageEvent) => {
  if (event.data?.kind === "park" && presentation?.speculative) {
    void presentation.parkAfterFrames().catch(report);
    return;
  }
  if (event.data?.kind === "deactivate") {
    active = false;
    gamepads = [];
    animation?.pause();
    return;
  }
  if (event.data?.kind === "browser-state") {
    gamepads = active ? event.data.gamepads : [];
    pointerLock = event.data.pointerLock;
    fullscreen = event.data.fullscreen;
    return;
  }
  if (event.data?.kind !== "boot" || ready) return;
  const boot = event.data as Boot;
  rpc.setLimits({
    maxCalls: boot.options.limits?.maxCalls ?? 128,
    maxMessageBytes: boot.options.limits?.maxMessageBytes ?? 16 * 1024 * 1024,
  });
  surface = boot.canvas;
  metrics = boot.metrics;
  surface.width = metrics.backingWidth;
  surface.height = metrics.backingHeight;
  const signal = controller.signal;
  const request = (callback: (time: number) => void) => {
    if (typeof scope.requestAnimationFrame === "function") {
      const id = scope.requestAnimationFrame(callback);
      return () => scope.cancelAnimationFrame(id);
    }
    let cancelled = false;
    void rpc
      .call<number>(["druid:openui/animation", "nextFrame"])
      .then((time) => {
        if (!cancelled) callback(time);
      }, report);
    return () => {
      cancelled = true;
    };
  };
  const output = new WorkerPresentation(
    !!boot.options.speculative,
    boot.options.park,
    request,
    () => scope.postMessage({ kind: "parked" }),
    report,
  );
  presentation = output;
  animation = createAnimation(signal, (callback) => output.frame(callback));
  if (!active) animation.pause();
  const resources = new Resources(
    signal,
    Math.ceil((boot.options.limits?.maxResources ?? 256) / 2),
  );
  const surfaces = new Surfaces<OffscreenCanvas>(
    resources,
    (id) => (id === "canvas" ? surface : new OffscreenCanvas(1, 1)),
    (value) =>
      value === surface
        ? { ...metrics, backingWidth: value.width, backingHeight: value.height }
        : {
            cssWidth: value.width,
            cssHeight: value.height,
            backingWidth: value.width,
            backingHeight: value.height,
            pixelRatio: 1,
          },
  );
  surfaces.canvas("canvas", metrics.backingWidth, metrics.backingHeight);
  const remote = (namespace: string, names: string[]) =>
    Object.fromEntries(
      names.map((method) => [
        method,
        (...args: unknown[]) => rpc.call([namespace, method], args),
      ]),
    );
  const localVideo = video(surfaces, resources);
  const remotePlayer = (handle: number) =>
    resources.get<number>(handle, "remote-video");
  const workerVideo = {
    ...localVideo,
    async open(...args: unknown[]) {
      const handle = await rpc.call<number>(
        ["druid:openui/video", "open"],
        args,
      );
      try {
        return resources.add("remote-video", handle);
      } catch (error) {
        await rpc.call(["druid:openui/video", "close"], [handle]);
        throw error;
      }
    },
    play: (handle: number) =>
      rpc.call(["druid:openui/video", "play"], [remotePlayer(handle)]),
    pause: (handle: number) =>
      rpc.call(["druid:openui/video", "pause"], [remotePlayer(handle)]),
    seek: (handle: number, seconds: number) =>
      rpc.call(["druid:openui/video", "seek"], [remotePlayer(handle), seconds]),
    status: (handle: number) =>
      rpc.call(["druid:openui/video", "status"], [remotePlayer(handle)]),
    async drawFrame(handle: number, target: number) {
      const frame = await rpc.call<ImageBitmap>(
        ["internal", "video-frame"],
        [remotePlayer(handle)],
      );
      try {
        const output = surfaces.getCanvas(target);
        surfaces
          .context2d(target)
          .drawImage(frame, 0, 0, output.width, output.height);
      } finally {
        frame.close();
      }
    },
    async close(handle: number) {
      if (resources.kind(handle) === "remote-video") {
        await rpc.call(["druid:openui/video", "close"], [remotePlayer(handle)]);
        resources.remove(handle);
      } else localVideo.close(handle);
    },
  };
  const additionalImports = Object.fromEntries(
    Object.entries(boot.remote).map(([name, methods]) => [
      name,
      name === "druid:browser/websocket"
        ? socketBindings(remoteOps(rpc, name))
        : name === "druid:browser/bluetooth"
          ? bluetoothBindings(remoteOps(rpc, name))
          : remote(name, methods),
    ]),
  );
  if (boot.localAvatars) {
    bindWorkerAvatars(additionalImports, signal);
  }
  const mediaCapture = mediaBindings(
    remoteOps(rpc, "druid:openui/media-devices"),
  );
  const stages = new Set<string>();
  const progress = !boot.trackStartup ? undefined : (stage: "graphics" | "configured" | "submitted") => {
    if (stages.has(stage) || stages.has("submitted")) return;
    stages.add(stage);
    scope.postMessage({ kind: "startup", stage });
  };
  const browser = {
    surfaces,
    imports: {
      ...createWasi(signal, {
        resources,
        restricted: boot.options.restricted,
        storageId: boot.options.storageId,
        connectedCacheId: boot.options.connectedCacheId,
        allowWrite: () => !output.speculative,
        maxFilesystemBytes: boot.options.limits?.maxFilesystemBytes,
        maxBytes: boot.options.limits?.maxSaveBytes,
        maxValueBytes: boot.options.limits?.maxSaveValueBytes,
      }),
      "druid:openui/canvas": imports(canvas(surfaces, resources), signal),
      "druid:openui/webgl": imports(webgl(surfaces, resources), signal),
      ...wasiWebgpu(surfaces, resources, signal, progress),
      "druid:openui/webgpu": imports(webgpu(surfaces, resources, progress), signal),
      ...mediaCapture.imports,
      "druid:openui/webrtc": rtcBindings(
        remoteOps(rpc, "druid:openui/webrtc"),
        mediaCapture,
      ),
      "druid:openui/audio": remote("druid:openui/audio", [
        "open",
        "resume",
        "suspend",
        "time",
        "createBuffer",
        "writeChannel",
        "decode",
        "play",
        "setListener",
        "playAt",
        "updateVoices",
        "stop",
        "startProcessor",
        "close",
      ]),
      "druid:openui/video": imports(workerVideo, signal),
      "druid:openui/http": remote("druid:openui/http", ["request"]),
      "druid:openui/clipboard": remote("druid:openui/clipboard", [
        "writeText",
        "setPasteEnabled",
      ]),
      "druid:openui/pointer-lock": {
        state: () => pointerLock,
        ...remote("druid:openui/pointer-lock", ["request", "exit"]),
      },
      "druid:openui/fullscreen": {
        state: () => fullscreen,
        request: () => rpc.call(["druid:openui/fullscreen", "request"]),
        exit: () => rpc.call(["druid:openui/fullscreen", "exit"]),
      },
      "druid:openui/viewport": { getMetrics: () => viewportMetrics(metrics) },
      "druid:openui/gamepad": { snapshot: () => gamepads },
      "druid:openui/animation": {
        now: animation.now,
        nextFrame: animation.nextFrame,
      },
    },
  };
  ready = loadCanvasClient(boot.prepared, signal, {
    browserInterop: browser,
    additionalImports,
    session: {
      call: (operation, params) =>
        rpc.call<string>(["druid:openui/host", "call"], [operation, params]),
    },
    onError: report,
  });
  void ready.catch(report);
});
scope.postMessage({ kind: "heartbeat" });
setInterval(() => scope.postMessage({ kind: "heartbeat" }), 250);
