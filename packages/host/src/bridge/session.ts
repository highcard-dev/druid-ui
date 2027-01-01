import { denyAccess, instanceImports } from "./capabilities";
import { viewportMetrics } from "../browser/viewport";
import { usesLocalAvatars } from "./avatars";
import { transport } from "./browser/resource-api";
import type {
  CanvasMetrics,
  GamepadState,
  FullscreenStatus,
  PointerLockStatus,
} from "@druid-ui/client/types";
import { createBrowserInterop } from "./browser";
import { MediaFocus } from "./capabilities/media-focus";
import { createToolSession } from "../tools";
import {
  loadCanvasClient,
  type CanvasWasmClient,
  type PreparedWasm,
} from "./component";
import type { RuntimeEnvironment } from "../runtime-environment";
import { RpcPeer } from "./worker/rpc";
import { imports } from "./browser/resources";
import { createClipboard } from "./capabilities/clipboard";
import { createAnimation } from "./capabilities/animation";

/** The embedding document promotes the same worker and canvas on selection. */
export interface CanvasStandby {
  parked(activate: () => void): void;
}

export interface CanvasRuntimeLimits {
  maxArtifactBytes?: number;
  maxCacheBytes?: number;
  maxCalls?: number;
  maxMessageBytes?: number;
  maxResources?: number;
  watchdogMs?: number;
  /** OPFS bytes per storageId. Default 4 GiB. Zero disables the mount. */
  maxFilesystemBytes?: number;
  maxSaveBytes?: number;
  maxSaveValueBytes?: number;
}
export interface CanvasRuntimeOptions {
  /** @internal */
  onStartupStage?: (stage: "graphics" | "configured" | "submitted" | "ready") => void;
  connections?: import("./connections").ConnectionHost;
  /** @internal Host-owned path for bounded nested provider sessions. */
  providerPath?: readonly string[];
  /** @internal Set by CanvasSession after resolving the restricted guest capabilities. */
  providerImports?: (signal: AbortSignal) => Record<string, unknown>;
  /** Trusted HTTP(S) directory of this canvas’s published files, ending in /. */
  bundleBaseUrl?: string;
  execution?: "worker" | "main-thread";
  active?: boolean;
  /** Lock the Canvas pointer on a trusted click. */
  pointerLock?: boolean;
  /** @internal Owned by the embedding document. */
  standby?: CanvasStandby;
  muted?: boolean;
  storageId?: string;
  /** @internal Host-selected cache partition for a connected provider. */
  connectedCacheId?: string;
  childStorageId?: (id: string, artifactUrl: string) => string | undefined;
  fullscreenTarget?: { readonly current: HTMLElement | null };
  limits?: CanvasRuntimeLimits;
  controls?: { current: { unlockAudio(): Promise<unknown> } | null };
  /** @internal Serialize feed guests through their entire teardown. */
  group?: object;
}
const sessionGroups = new WeakMap<object, Promise<void>>();
export type CanvasStatus = "loading" | "ready" | "inactive" | "error";
export interface CanvasBridgeSession extends Omit<CanvasWasmClient, "init"> {
  setMuted(muted: boolean): void;
  unlockAudio(): Promise<unknown>;
  dispose(reason?: "inactive" | "hidden" | "reload" | "dispose"): Promise<void>;
}

/** One public session boundary hides worker transport and browser ownership. */
export async function startCanvasSession(
  canvas: HTMLCanvasElement,
  prepared: PreparedWasm,
  metrics: CanvasMetrics,
  environment: RuntimeEnvironment,
  options: CanvasRuntimeOptions,
  signal: AbortSignal,
  onError: (error: unknown) => void,
): Promise<CanvasBridgeSession> {
  let speculative = !!options.standby;
  let pendingSize: CanvasMetrics | undefined;
  let muted = options.muted ?? false;
  let release = () => {};
  if (options.group) {
    const previous = sessionGroups.get(options.group);
    const disposed = new Promise<void>((resolve) => {
      release = resolve;
    });
    sessionGroups.set(options.group, disposed);
    await previous;
    if (signal.aborted) {
      release();
      signal.throwIfAborted();
    }
  }
  signal.throwIfAborted();
  const controller = new AbortController();
  const animation = createAnimation(controller.signal);
  const media = new MediaFocus(document.hidden || speculative || muted);
  const focused = () =>
    document.hasFocus() &&
    !!canvas
      .closest("[data-druid-canvas-root]")
      ?.contains(document.activeElement);
  const restricted = environment.execution === "connected";
  const browser = createBrowserInterop(
    controller.signal,
    restricted ? denyAccess : environment.confirmHttpRequest,
    {
      restricted,
      storageId: options.storageId,
      connectedCacheId: options.connectedCacheId,
      bundleBaseUrl: options.bundleBaseUrl,
      maxFilesystemBytes: options.limits?.maxFilesystemBytes,
      maxBytes: options.limits?.maxSaveBytes,
      maxValueBytes: options.limits?.maxSaveValueBytes,
      maxResources:
        options.execution === "main-thread"
          ? options.limits?.maxResources
          : Math.floor((options.limits?.maxResources ?? 256) / 2),
      media,
      animation,
      canvas: options.execution === "main-thread" ? canvas : undefined,
      focused,
      pointerRoot: () => canvas.closest<HTMLElement>("[data-druid-canvas-root]"),
      fullscreenTarget: () =>
        options.fullscreenTarget?.current ??
        canvas.closest<HTMLElement>("[data-druid-canvas-root]"),
    },
  );
  let custom: Record<string, Record<string, unknown>> = {};
  const tools = createToolSession(
    controller.signal,
    () => restricted ? {} : environment.toolProvider ?? {},
  );
  let client: CanvasWasmClient;
  let cleanup = () => {};
  let quiesce = () => {};
  let stopping = false;
  browser.imports["druid:openui/clipboard"] = imports(
    createClipboard(
      canvas.closest<HTMLElement>('[data-druid-keyboard="canvas"]'),
      controller.signal,
      () => !restricted && !stopping && !speculative,
      (text) => {
        void client?.invoke?.("druid:openui/clipboard-events", "onPaste", [text])
          .catch((error) => { if (!stopping) onError(error); });
      },
    ),
    controller.signal,
  );
  let closed: Promise<void> | undefined;
  const dispose = (
    reason: "inactive" | "hidden" | "reload" | "dispose" = "dispose",
  ) =>
    (closed ??= (async () => {
      stopping = true;
      media.setMuted(true);
      animation.pause();
      quiesce();
      let deadline: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          speculative ? undefined : client?.suspend?.(reason),
          new Promise((resolve) => {
            deadline = setTimeout(resolve, 500);
          }),
        ]);
      } catch {
        /* Checkpoints are best effort; committed saves remain valid. */
      } finally {
        clearTimeout(deadline);
        controller.abort();
        cleanup();
        media.dispose();
        release();
      }
    })());
  let heartbeat = performance.now();
  const syncMute = () =>
    media.setMuted(stopping || speculative || document.hidden || muted);
  const visibility = () => {
    // Background timers may have been frozen for longer than the watchdog.
    if (!document.hidden) heartbeat = performance.now();
    syncMute();
  };
  document.addEventListener("visibilitychange", visibility);
  const abort = () => {
    void dispose(document.hidden ? "hidden" : "dispose");
  };
  cleanup = () => {
    document.removeEventListener("visibilitychange", visibility);
    signal.removeEventListener("abort", abort);
  };
  signal.addEventListener("abort", abort, { once: true });
  try {
    if (speculative && options.execution === "main-thread")
      throw new Error("Canvas standby requires worker execution");
    const source = instanceImports(environment.additionalImports, environment.execution ?? "standalone");
    custom = typeof source === "function" ? source(controller.signal) : (source ?? {});
    if (options.providerImports) {
      custom = { ...custom, "druid:apps/providers": options.providerImports(controller.signal) };
    }
    if (speculative && Object.keys(custom).length) {
      if (!prepared.imports || prepared.imports.some(name => Object.hasOwn(custom, name)))
        throw new Error("Guests with custom capabilities require activation");
      custom = {};
    }
    if (options.execution === "main-thread") {
      const handle = browser.surfaces.canvas(
        "canvas",
        metrics.backingWidth,
        metrics.backingHeight,
      );
      Object.assign(canvas.style, {
        width: "100%",
        height: "100%",
        maxWidth: "none",
      });
      browser.imports["druid:openui/viewport"] = { getMetrics: () => viewportMetrics(metrics) };
      client = await loadCanvasClient(prepared, controller.signal, {
        browserInterop: browser,
        additionalImports: custom,
        session: tools,
        onError,
      });
      await client.init(handle);
      const resize = client.resize;
      client.resize = (size) => {
        metrics = size;
        if (canvas.width !== size.backingWidth) canvas.width = size.backingWidth;
        if (canvas.height !== size.backingHeight) canvas.height = size.backingHeight;
        return resize(size);
      };
    } else {
      if (!canvas.transferControlToOffscreen)
        throw new Error(
          "Worker canvas execution requires OffscreenCanvas; choose the trusted main-thread backend explicitly if appropriate",
        );
      custom = Object.fromEntries(
        Object.entries(custom).map(([name, api]) => [name, transport(api)]),
      );
      for (const [name, methods] of Object.entries(custom)) {
        if (name.startsWith("druid:openui/") || name.startsWith("wasi:"))
          throw new Error(`Reserved WIT import: ${name}`);
        for (const fn of Object.values(methods)) {
          if (
            typeof fn !== "function" ||
            (fn.prototype &&
              Object.getOwnPropertyNames(fn.prototype).some(
                (name) => name !== "constructor",
              ))
          )
            throw new Error(
              "Custom resource imports require the trusted main-thread backend",
            );
        }
      }
      if (
        speculative &&
        (!globalThis.crossOriginIsolated ||
          typeof SharedArrayBuffer === "undefined")
      )
        throw new Error("Canvas standby requires cross-origin isolation");
      const worker = new Worker(
        new URL("./worker/execution.worker.ts", import.meta.url),
        { type: "module" },
      );
      quiesce = () => worker.postMessage({ kind: "deactivate" });
      const rpc = new RpcPeer(
        worker,
        controller.signal,
        async ([namespace, method], args) => {
          if (stopping) throw new Error("Canvas session disposed");
          if (
            speculative &&
            !(
              namespace === "druid:openui/animation" ||
              (namespace === "druid:openui/host" && method === "log")
            )
          )
            throw new Error("Capability unavailable before activation");
          if (namespace === "internal" && method === "video-frame")
            return browser.videoFrame!(args[0] as number);
          if (namespace === "druid:openui/host") {
            if (method === "log") {
              console.info("[Druid WASM]", args[0]);
              return;
            }
            if (method === "call")
              return tools.call(args[0] as string, args[1] as string);
          }
          const object = Object.hasOwn(custom, namespace)
            ? custom[namespace]
            : transport(browser.imports[namespace]);
          if (
            !object ||
            !Object.hasOwn(object, method) ||
            typeof object[method] !== "function"
          )
            throw new Error(`Unknown host import: ${namespace}#${method}`);
          return (object[method] as (...args: unknown[]) => unknown)(...args);
        },
        {
          maxCalls: options.limits?.maxCalls ?? 128,
          maxMessageBytes: options.limits?.maxMessageBytes ?? 16 * 1024 * 1024,
        },
      );
      let parked = false;
      const park =
        speculative &&
        globalThis.crossOriginIsolated &&
        typeof SharedArrayBuffer !== "undefined"
          ? new Int32Array(new SharedArrayBuffer(4))
          : undefined;
      let standbyDeadline: ReturnType<typeof setTimeout> | undefined;
      if (speculative) {
        standbyDeadline = setTimeout(
          () => onError(new Error("Canvas standby timed out")),
          5000,
        );
      }
      let started = false;
      const receive = (event: MessageEvent) => {
        if (event.data?.kind === "startup") {
          if (!stopping && !controller.signal.aborted) options.onStartupStage?.(event.data.stage);
          return;
        }
        if (event.data?.kind === "parked") {
          if (!speculative || stopping || !park || !options.standby) return;
          clearTimeout(standbyDeadline);
          parked = true;
          options.standby.parked(() => {
            if (!parked || stopping) return;
            speculative = parked = false;
            syncMute();
            heartbeat = performance.now();
            Atomics.store(park, 0, 1);
            Atomics.notify(park, 0);
            if (pendingSize) void client.resize(pendingSize).catch(onError);
            pendingSize = undefined;
          });
        } else if (event.data?.kind === "heartbeat") {
          started = true;
          heartbeat = performance.now();
        } else if (event.data?.kind === "runtime-error")
          onError(new Error(event.data.message));
      };
      worker.addEventListener("message", receive);
      worker.addEventListener("error", (event) =>
        onError(new Error(event.message || "Canvas worker failed")),
      );
      const watchdog = setInterval(() => {
        if (
          !parked &&
          !document.hidden &&
          performance.now() - heartbeat >
            (started ? (options.limits?.watchdogMs ?? 2000) : 10000)
        ) {
          worker.terminate();
          controller.abort();
          onError(new Error("Canvas worker stopped responding"));
        }
      }, 250);
      let parkDeadline: number | undefined;
      let previous: BrowserState | undefined;
      let frame = 0;
      const snapshot = () => {
        if (controller.signal.aborted || stopping) return;
        if (
          parkDeadline !== undefined &&
          ((canvas.width === metrics.backingWidth &&
            canvas.height === metrics.backingHeight) ||
            performance.now() >= parkDeadline)
        ) {
          parkDeadline = undefined;
          worker.postMessage({ kind: "park" });
        }
        if (!speculative) {
          const state: BrowserState = {
            kind: "browser-state",
            gamepads: browser.imports["druid:openui/gamepad"].snapshot(),
            pointerLock: browser.imports["druid:openui/pointer-lock"].state(),
            fullscreen: browser.imports["druid:openui/fullscreen"].state(),
          };
          if (needsSnapshot(previous, state)) worker.postMessage(state);
          previous = state;
        }
        frame = requestAnimationFrame(snapshot);
      };
      frame = requestAnimationFrame(snapshot);
      const releaseListeners = cleanup;
      cleanup = () => {
        releaseListeners();
        clearTimeout(standbyDeadline);
        clearInterval(watchdog);
        cancelAnimationFrame(frame);
        worker.removeEventListener("message", receive);
        worker.terminate();
      };
      // The placeholder adopts the worker bitmap dimensions on presentation.
      if (speculative) {
        canvas.width = 0;
        canvas.height = 0;
      }
      const offscreen = canvas.transferControlToOffscreen();
      worker.postMessage(
        {
          kind: "boot",
          prepared: { files: prepared.files, mode: prepared.mode, imports: prepared.imports },
          metrics,
          canvas: offscreen,
          trackStartup: !!options.onStartupStage,
          localAvatars: usesLocalAvatars(custom["druid:platform/api"]),
          remote: Object.fromEntries(
            Object.entries(custom).map(([name, methods]) => [
              name,
              Object.keys(methods),
            ]),
          ),
          options: {
            restricted,
            storageId: options.storageId,
            connectedCacheId: options.connectedCacheId,
            limits: options.limits,
            speculative,
            park,
          },
        },
        [offscreen],
      );
      client = {
        invoke: (name, method, args) => rpc.call(["invoke"], [name, method, args]),
        init: () => rpc.call(["init"]),
        resize: (value) => rpc.call(["resize"], [value]),
        dispatchKey: (value) => {
          void rpc.call(["keyboard"], [value]).catch(onError);
        },
        dispatchPointer: (value) => {
          void rpc.call(["pointer"], [value]).catch(onError);
        },
        suspend: (reason) => rpc.call(["suspend"], [reason]),
      };
      await client.init(1);
      // Keep the worker event loop available until its first bitmap is visible.
      // Guests that wait for input before drawing can still park without a preview.
      if (speculative) parkDeadline = performance.now() + 1000;
    }
    signal.throwIfAborted();
    return {
      ...client,
      resize: async (size) => {
        if (stopping) return;
        if (speculative) pendingSize = size;
        else await client.resize(size);
      },
      dispatchKey: (event) => {
        if (!stopping && !speculative) client.dispatchKey?.(event);
      },
      dispatchPointer: (event) => {
        if (!stopping && !speculative) client.dispatchPointer?.(event);
      },
      setMuted: (value) => {
        muted = value;
        syncMute();
      },
      unlockAudio: () => media.unlock(),
      dispose,
    };
  } catch (error) {
    controller.abort();
    cleanup();
    media.dispose();
    release();
    throw error;
  }
}

export interface BrowserState {
  kind: "browser-state";
  gamepads: GamepadState[];
  fullscreen: FullscreenStatus;
  pointerLock: PointerLockStatus;
}

// Keep every connected gamepad sample and its final disconnect. Without
// gamepads, only focus/ownership transitions need to cross the worker boundary.
export function needsSnapshot(
  old: BrowserState | undefined,
  state: BrowserState,
) {
  return (
    !old ||
    old.gamepads.length > 0 ||
    state.gamepads.length > 0 ||
    old.fullscreen.active !== state.fullscreen.active ||
    old.fullscreen.supported !== state.fullscreen.supported ||
    old.pointerLock.active !== state.pointerLock.active ||
    old.pointerLock.supported !== state.pointerLock.supported ||
    old.pointerLock.region !== state.pointerLock.region
  );
}
