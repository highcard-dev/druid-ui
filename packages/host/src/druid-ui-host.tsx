import { Renderer, type Library } from "@openuidev/react-lang";
import {
  findOpenUiDocument,
  readOpenUiDocument,
} from "@druid-ui/client/format";
import {
  ScreenHost,
  type ContentProps,
  type LoadingScreenProps,
} from "./loading-screen";
import {
  type ComponentType,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import type { OpenUIHostProps } from "./openui-host";
import { WasmRoot } from "./wasm-root";
import { prepareWasm, type PreparedWasm } from "./wasm";
import { CanvasSession, type CanvasPresentation } from "./canvas-host";
import { usePageVisible } from "./hooks/use-page-visible";
import { RuntimeEnvironmentContext } from "./runtime-environment";
import type { CanvasStatus } from "./bridge/session";

export type DruidUIHostProps<L extends Library<any> = Library<any>> = Omit<
  OpenUIHostProps<L>,
  "library" | "prepared"
> & {
  /** Overrides the built-in loading and error UI for this guest. */
  loadingScreen?: ComponentType<LoadingScreenProps>;
  library?: L;
  canvas?: CanvasPresentation;
  onCanvasStatusChange?: (status: CanvasStatus) => void;
  /** @internal CanvasApp prohibits nested OpenUI applications. */
  canvasOnly?: boolean;
  /** @internal Activity-managed CanvasApp uses its own placeholder and status actions. */
  parentHandlesLoading?: boolean;
};

export function DruidUIHost<L extends Library<any>>(
  props: DruidUIHostProps<L>,
) {
  if (!props.loadingScreen) return <HostContent {...props} />;
  return (
    <ScreenSession
      key={JSON.stringify([props.wasmUrl, props.reloadKey])}
      {...props}
    />
  );
}

function ScreenSession<L extends Library<any>>(props: DruidUIHostProps<L>) {
  const [attempt, setAttempt] = useState(1);
  return (
    <ScreenHost<L>
      key={attempt}
      host={props}
      Content={HostContent}
      Screen={props.loadingScreen!}
      attempt={attempt}
      retry={() => setAttempt((n) => n + 1)}
    />
  );
}

function HostContent<L extends Library<any>>({
  loadingScreen: _screen,
  progress,
  wasmUrl,
  reloadKey,
  fetchResource,
  fetchCanvasResource,
  canvasOnly,
  parentHandlesLoading,
  canvas,
  canvasRuntime = {},
  onCanvasStatusChange,
  library,
  transformDocument,
  children,
  ...props
}: ContentProps<L>) {
  const inherited = useContext(RuntimeEnvironmentContext);
  const sessionGroup = useRef({});
  const latest = useRef({ fetchResource, onError: props.onRuntimeError });
  latest.current = { fetchResource, onError: props.onRuntimeError };
  const [loaded, setLoaded] = useState<{
    url: string;
    key: typeof reloadKey;
    prepared: PreparedWasm | null;
    bytes: Uint8Array;
    document?: string;
  }>();
  const [error, setError] = useState<string>();
  const visible = usePageVisible();
  const startup = useRef(progress);
  startup.current = progress;
  const status = useRef(onCanvasStatusChange);
  status.current = onCanvasStatusChange;
  const preparationCache =
    canvasOnly && parentHandlesLoading
      ? inherited?.preparationCache
      : undefined;
  const active = (canvasRuntime.active ?? true) && visible;
  useEffect(() => {
    if (loaded?.prepared?.mode === "canvas" && !active)
      status.current?.("inactive");
  }, [loaded, active]);
  useEffect(() => {
    const controller = new AbortController();
    const abort = () => controller.abort();
    const parent = inherited?.signal;
    parent?.addEventListener("abort", abort, { once: true });
    if (parent?.aborted) controller.abort();
    setLoaded(undefined);
    setError(undefined);
    status.current?.("loading");
    void (async () => {
      const prepared = await (preparationCache?.load(
        wasmUrl,
        controller.signal,
      ) ??
        prepareWasm(wasmUrl, controller.signal, latest.current.fetchResource, {
          maxArtifactBytes: canvasRuntime.limits?.maxArtifactBytes,
          persist: !canvasOnly,
          onBytes(bytes) {
            if (controller.signal.aborted) return;
            startup.current?.({
              stage: "wasm",
              artifactBytes: bytes.byteLength,
            });
            if (canvasOnly || !library) return;
            const document = findOpenUiDocument(bytes);
            if (document !== undefined)
              setLoaded({
                url: wasmUrl,
                key: reloadKey,
                bytes,
                document,
                prepared: null,
              });
          },
        }));
      if (canvasOnly && prepared.mode !== "canvas")
        throw new Error("CanvasApp requires a canvas guest");
      let document: string | undefined;
      if (prepared.mode === "openui")
        document = readOpenUiDocument(prepared.bytes);
      else if (findOpenUiDocument(prepared.bytes) !== undefined)
        throw new Error("Canvas guests must not contain an OpenUI document");
      controller.signal.throwIfAborted();
      if (startup.current && !library && prepared.mode === "openui")
        throw new Error("An OpenUI library is required for this artifact");
      startup.current?.({
        stage: "init",
        mode: prepared.mode,
        artifactBytes: prepared.bytes.byteLength,
      });
      setLoaded({
        url: wasmUrl,
        key: reloadKey,
        bytes: prepared.bytes,
        prepared,
        document,
      });
    })().catch((cause) => {
      if (controller.signal.aborted) return;
      setError(cause instanceof Error ? cause.message : String(cause));
      status.current?.("error");
      latest.current.onError?.(cause);
    });
    return () => {
      parent?.removeEventListener("abort", abort);
      controller.abort();
    };
  }, [
    wasmUrl,
    reloadKey,
    canvasOnly,
    inherited?.signal,
    preparationCache,
    canvasRuntime.limits?.maxArtifactBytes,
  ]);
  if (error) return <p data-druid-error>Could not load UI: {error}</p>;
  if (!loaded || loaded.url !== wasmUrl || loaded.key !== reloadKey)
    return parentHandlesLoading ? null : <p data-druid-status>Loading UI…</p>;
  const environment = {
    sourceUrl: wasmUrl,
    signal: inherited?.signal,
    fetchCanvasResource,
    toolProvider: props.instanceToolProvider ?? props.toolProvider,
    additionalImports: props.instanceImports ?? props.additionalImports,
    confirmHttpRequest: props.confirmHttpRequest,
    canvasRuntime,
  };
  if (loaded.prepared?.mode === "canvas") {
    if (!active)
      return parentHandlesLoading ? null : (
        <div data-druid-status style={{ width: "100%", height: "100%" }}>
          Canvas inactive
        </div>
      );
    return (
      <CanvasSession
        key={JSON.stringify([wasmUrl, reloadKey])}
        prepared={loaded.prepared}
        environment={environment}
        presentation={canvas}
        runtime={{
          ...canvasRuntime,
          onStartupStage: progress
            ? (stage) => startup.current?.({ stage })
            : undefined,
          group: canvasRuntime.group ?? sessionGroup.current,
        }}
        onStatusChange={onCanvasStatusChange}
        parentHandlesLoading={parentHandlesLoading}
        onError={props.onRuntimeError}
      />
    );
  }
  if (!library)
    return (
      <p data-druid-error>An OpenUI library is required for this artifact</p>
    );
  return (
    <WasmRoot
      {...props}
      library={library}
      wasmBytes={loaded.bytes}
      prepared={loaded.prepared}
      sourceUrl={wasmUrl}
      reloadKey={reloadKey}
      fetchResource={fetchResource}
      fetchCanvasResource={fetchCanvasResource}
      canvasRuntime={
        progress
          ? {
              ...canvasRuntime,
              onStartupStage: (stage) => startup.current?.({ stage }),
            }
          : canvasRuntime
      }
      response={
        transformDocument
          ? transformDocument(loaded.document!)
          : loaded.document!
      }
    >
      {children ?? <Renderer.Content />}
    </WasmRoot>
  );
}
