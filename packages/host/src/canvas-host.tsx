import { providerImports, providers } from "./bridge/providers";
import {
  connectionImports,
  connections,
  type Surface,
} from "./bridge/connections";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { canvasMetrics, observeResizes } from "./browser/viewport";
import { BrowserKeyboard } from "./components/keyboard";
import { KeyboardContext } from "./browser/keyboard";
import { BrowserPointer } from "./components/pointer";
import { PointerContext, pointerEvents } from "./browser/pointer";
import {
  startCanvasSession,
  type CanvasBridgeSession,
  type CanvasRuntimeOptions,
  type CanvasStatus,
} from "./bridge/session";
import type { PreparedWasm } from "./wasm";
import type { RuntimeEnvironment } from "./runtime-environment";

export interface CanvasPresentation {
  label?: string;
  className?: string;
  style?: CSSProperties;
}

/** Presentation only: the bridge owns execution, capabilities and disposal. */
export function CanvasSession({
  prepared,
  environment,
  presentation = {},
  runtime = {},
  onError,
  onStatusChange,
  parentHandlesLoading,
  onReady,
}: {
  prepared: PreparedWasm;
  environment: RuntimeEnvironment;
  presentation?: CanvasPresentation;
  runtime?: CanvasRuntimeOptions;
  onError?: (error: unknown) => void;
  onStatusChange?: (status: CanvasStatus) => void;
  parentHandlesLoading?: boolean;
  onReady?: (client: CanvasBridgeSession) => void;
}) {
  const [surfaces, setSurfaces] = useState<Map<string, Surface>>(
    () => new Map(),
  );
  const containers = useRef(new Map<string, HTMLDivElement>());
  const mount = useRef<HTMLDivElement>(null);
  const latest = useRef({ environment, runtime, onError, onStatusChange });
  latest.current = { environment, runtime, onError, onStatusChange };
  const [client, setClient] = useState<CanvasBridgeSession | null>(null);
  const [error, setError] = useState<string>();
  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    const parent = latest.current.environment.signal;
    const abortParent = () => controller.abort();
    parent?.addEventListener("abort", abortParent, { once: true });
    if (parent?.aborted) controller.abort();
    const fail = (cause: unknown) => {
      if (signal.aborted) return;
      setError(cause instanceof Error ? cause.message : String(cause));
      latest.current.onStatusChange?.("error");
      latest.current.onError?.(cause);
      controller.abort();
      setClient(null);
    };
    setClient(null);
    setError(undefined);
    latest.current.onStatusChange?.("loading");
    const element = mount.current!;
    const canvas = document.createElement("canvas");
    Object.assign(canvas.style, {
      width: "100%",
      height: "100%",
      display: "block",
      maxWidth: "none",
    });
    element.append(canvas);
    let session: CanvasBridgeSession | undefined;
    observeResizes(
      element,
      signal,
      (viewport) => session!.resize(canvasMetrics(viewport)),
      fail,
      async (viewport) => {
        const size = canvasMetrics(viewport);
        const env = latest.current.environment;
        const source = env.execution !== "connected" && latest.current.runtime.connections;
        const host =
          source && prepared.imports?.includes(connections)
            ? {
                ...source,
                contracts:
                  typeof source.contracts === "function"
                    ? await source.contracts(signal)
                    : source.contracts,
              }
            : undefined;
        const connected = host
          ? {
              ...env,
              additionalImports: (owner: AbortSignal) => {
                const base =
                  typeof env.additionalImports === "function"
                    ? env.additionalImports(owner)
                    : env.additionalImports;
                return {
                  ...base,
                  ...connectionImports(host, owner, (name, surface, focus) => {
                    if (signal.aborted) return;
                    setSurfaces((prev) => {
                      const next = new Map(prev);
                      if (surface) next.set(name, surface);
                      else next.delete(name);
                      return next;
                    });
                    if (focus)
                      containers.current
                        .get(name)
                        ?.querySelector<HTMLElement>("[tabindex]")
                        ?.focus();
                  }),
                };
              },
            }
          : env;
        const options = latest.current.runtime;
        const providerHost = options.connections;
        const path = options.providerPath ?? (providerHost?.consumerId ? [providerHost.consumerId] : []);
        const withProviders = providerHost?.appsApiBaseUrl && prepared.imports?.includes(providers)
          ? { ...options, providerImports: (owner: AbortSignal) =>
            providerImports(providerHost, path, owner, (key, surface) => {
              if (signal.aborted) return;
              setSurfaces(prev => {
                const next = new Map(prev);
                if (surface) next.set(key, surface);
                else next.delete(key);
                return next;
              });
            }) }
          : options;
        session = await startCanvasSession(
          canvas,
          prepared,
          size,
          connected,
          withProviders,
          signal,
          fail,
        );
        signal.throwIfAborted();
        session.setMuted(latest.current.runtime.muted ?? false);
        setClient(session);
        onReady?.(session);
        latest.current.onStatusChange?.("ready");
      },
    );
    return () => {
      parent?.removeEventListener("abort", abortParent);
      controller.abort();
      canvas.remove();
    };
  }, [
    prepared,
    runtime.execution,
    runtime.storageId,
    runtime.group,
    JSON.stringify(runtime.limits),
    runtime.bundleBaseUrl,
  ]);
  useEffect(() => {
    const controls = runtime.controls;
    if (!controls || !client) return;
    controls.current = client;
    return () => {
      if (controls.current === client) controls.current = null;
    };
  }, [client, runtime.controls]);
  useEffect(() => {
    client?.setMuted(runtime.muted ?? false);
  }, [client, runtime.muted]);
  const fill = { width: "100%", height: "100%" };
  return (
    <div
      data-druid-canvas-root
      className={presentation.className}
      style={{ ...fill, position: "relative", ...presentation.style }}
    >
      {error && <p data-druid-error>Could not load canvas: {error}</p>}
      {!error && !client && !parentHandlesLoading && (
        <span data-druid-status style={{ position: "absolute" }}>
          Loading canvas…
        </span>
      )}
      <KeyboardContext.Provider value={client?.dispatchKey ?? null}>
        <PointerContext.Provider value={client?.dispatchPointer ?? null}>
          <BrowserKeyboard
            id="canvas"
            style={error ? { display: "none" } : fill}
          >
            <BrowserPointer
              id="canvas"
              events={pointerEvents}
              pointerLock={runtime.pointerLock}
              style={fill}
              focusable={false}
            >
              <div ref={mount} style={fill} />
            </BrowserPointer>
          </BrowserKeyboard>
        </PointerContext.Provider>
      </KeyboardContext.Provider>
      {Array.from(surfaces, ([name, surface]) => {
        const { rect, provider } = surface;
        return (
          <div
            key={name + provider.revision}
            ref={(node) => {
              if (node) containers.current.set(name, node);
              else containers.current.delete(name);
            }}
            style={{
              position: "absolute",
              inset: 0,
              overflow: "hidden",
              pointerEvents: "none",
            }}
          >
            <div
              style={{
                position: "absolute",
                pointerEvents: "auto",
                visibility: rect?.width && rect.height ? "visible" : "hidden",
                ...(rect ?? { width: 1, height: 1 }),
              }}
            >
              <CanvasSession
                prepared={surface.prepared}
                onReady={surface.ready}
                onError={surface.fail}
                environment={{
                  signal: surface.signal,
                  execution: "connected",
                  additionalImports: environment.additionalImports,
                }}
                runtime={{
                  bundleBaseUrl: provider.bundleBaseUrl,
                  connections: runtime.connections,
                  providerPath: [...(runtime.providerPath ?? (runtime.connections?.consumerId ? [runtime.connections.consumerId] : [])), provider.appId],
                  storageId: "connected:" + provider.appId,
                  connectedCacheId: runtime.storageId
                    ? JSON.stringify([runtime.storageId, provider.appId])
                    : undefined,
                  limits: {
                    maxResources: 8192,
                    watchdogMs: runtime.limits?.watchdogMs,
                    maxFilesystemBytes: runtime.limits?.maxFilesystemBytes,
                  },
                  ...(runtime.execution
                    ? { execution: runtime.execution }
                    : {}),
                }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
