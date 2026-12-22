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
}: {
  prepared: PreparedWasm;
  environment: RuntimeEnvironment;
  presentation?: CanvasPresentation;
  runtime?: CanvasRuntimeOptions;
  onError?: (error: unknown) => void;
  onStatusChange?: (status: CanvasStatus) => void;
  parentHandlesLoading?: boolean;
}) {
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
        session = await startCanvasSession(
          canvas,
          prepared,
          size,
          latest.current.environment,
          latest.current.runtime,
          signal,
          fail,
        );
        signal.throwIfAborted();
        session.setMuted(latest.current.runtime.muted ?? false);
        setClient(session);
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
    JSON.stringify(runtime.packageAssets),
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
    </div>
  );
}
