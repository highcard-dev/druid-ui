import {
  Renderer,
  useGetFieldValue,
  useSetFieldValue,
  type Library,
  type RendererProps,
} from "@openuidev/react-lang";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import {
  loadWasmClient,
  type WasmClient,
  type ResourceFetcher,
  type AdditionalImports,
  type PreparedWasm,
} from "./wasm";
import {
  createToolSession,
  type ToolSession,
  type ToolProvider,
} from "./tools";
import { createBrowserInterop } from "./bridge/browser/index";
import type { ConfirmHttpRequest } from "./bridge/browser/http";
import { BrowserSurfacesContext, type Surfaces } from "./browser/surfaces";
import { KeyboardContext } from "./browser/keyboard";
import {
  fetchCanvas,
  RuntimeEnvironmentContext,
  type RuntimeEnvironment,
} from "./runtime-environment";
import { CanvasPreparationCache } from "./bridge/preparation-cache";
import { measureViewport, observeResizes } from "./browser/viewport";
import { ScrollContext, ScrollViews } from "./browser/scroll";
import { imports } from "./bridge/browser/resources";
import { PointerContext } from "./browser/pointer";

export type WasmRootProps<L extends Library<any>> = Omit<
  RendererProps<L>,
  "children" | "toolProvider"
> & {
  reloadKey?: string | number;
  fetchCanvasResource?: ResourceFetcher;
  canvasRuntime?: import("./bridge/session").CanvasRuntimeOptions;
  /** @internal Null while the automatic host validates and prepares the guest. */
  prepared?: PreparedWasm | null;
  /** @internal Honor the source response cache policy. */
  persist?: boolean;
  /** @internal Original URL when instantiated from bytes. */
  sourceUrl?: string;
  fetchResource?: ResourceFetcher;
  /** Replace imports for this instance only. Embedded CanvasApp guests use additionalImports. */
  instanceImports?: AdditionalImports;
  additionalImports?: AdditionalImports;
  confirmHttpRequest?: ConfirmHttpRequest;
  instanceToolProvider?: ToolProvider;
  toolProvider?: ToolProvider;
  onRuntimeError?: (error: unknown) => void;
  children: ReactNode;
} & (
    | { wasmUrl?: string; wasmBytes?: never }
    | { wasmUrl?: never; wasmBytes: Uint8Array }
  );

export function WasmRoot<L extends Library<any>>({
  reloadKey,
  ...props
}: WasmRootProps<L>) {
  const source = useRef({ bytes: props.wasmBytes, revision: 0 });
  if (source.current.bytes !== props.wasmBytes) {
    source.current = {
      bytes: props.wasmBytes,
      revision: source.current.revision + 1,
    };
  }
  return (
    <RootSession
      key={JSON.stringify([props.wasmUrl, reloadKey, source.current.revision])}
      {...props}
    />
  );
}

function RootSession<L extends Library<any>>({
  wasmUrl,
  wasmBytes,
  prepared,
  persist,
  sourceUrl,
  fetchCanvasResource,
  canvasRuntime,
  fetchResource,
  instanceImports,
  additionalImports,
  confirmHttpRequest,
  toolProvider,
  instanceToolProvider,
  onRuntimeError,
  onAction,
  children,
  ...rendererProps
}: WasmRootProps<L>) {
  const client = useRef<WasmClient | null>(null);
  const session = useRef<ToolSession | null>(null);
  const latest = useRef({
    toolProvider: instanceToolProvider ?? toolProvider,
    fetchResource,
    additionalImports: instanceImports ?? additionalImports,
    confirmHttpRequest,
    onRuntimeError,
  });
  latest.current = {
    toolProvider: instanceToolProvider ?? toolProvider,
    fetchResource,
    additionalImports: instanceImports ?? additionalImports,
    confirmHttpRequest,
    onRuntimeError,
  };
  const tools = useMemo(
    () =>
      Object.fromEntries(
        Object.keys(instanceToolProvider ?? toolProvider ?? {}).map((name) => [
          name,
          (args: Record<string, unknown>) => {
            if (!session.current)
              return Promise.reject(new Error("Runtime is not initialized"));
            return session.current.run(
              name,
              args as Parameters<ToolSession["run"]>[1],
            );
          },
        ]),
      ),
    [instanceToolProvider, toolProvider],
  );
  return (
    <Renderer.Root
      {...rendererProps}
      toolProvider={tools}
      onAction={(event) => {
        try {
          client.current?.dispatch(event.type, event.params);
        } catch (error) {
          (latest.current.onRuntimeError ?? console.error)(error);
        }
        onAction?.(event);
      }}
    >
      <WasmProvider
        wasmUrl={wasmUrl}
        wasmBytes={wasmBytes}
        prepared={prepared}
        persist={persist}
        environment={{
          sourceUrl: sourceUrl ?? wasmUrl,
          fetchCanvasResource,
          canvasRuntime,
          toolProvider,
          additionalImports,
          confirmHttpRequest,
        }}
        clientRef={client}
        sessionRef={session}
        latest={latest}
      >
        {children}
      </WasmProvider>
    </Renderer.Root>
  );
}

const allocation = { width: "100%", height: "100%", minWidth: 0, minHeight: 0 };

function WasmProvider({
  wasmUrl,
  wasmBytes,
  prepared,
  persist,
  environment,
  clientRef,
  sessionRef,
  latest,
  children,
}: {
  wasmUrl: string | undefined;
  wasmBytes: Uint8Array | undefined;
  prepared: PreparedWasm | null | undefined;
  persist?: boolean;
  environment: RuntimeEnvironment;
  clientRef: RefObject<WasmClient | null>;
  sessionRef: RefObject<ToolSession | null>;
  latest: RefObject<{
    toolProvider: ToolProvider | undefined;
    fetchResource: ResourceFetcher | undefined;
    additionalImports: AdditionalImports | undefined;
    confirmHttpRequest: ConfirmHttpRequest | undefined;
    onRuntimeError: ((error: unknown) => void) | undefined;
  }>;
  children: ReactNode;
}) {
  const preparationCache = useMemo(
    () =>
      new CanvasPreparationCache(
        environment.fetchCanvasResource ?? fetchCanvas,
        environment.canvasRuntime?.limits?.maxCacheBytes,
        environment.canvasRuntime?.limits?.maxArtifactBytes,
      ),
    [
      environment.fetchCanvasResource,
      environment.canvasRuntime?.limits?.maxCacheBytes,
      environment.canvasRuntime?.limits?.maxArtifactBytes,
    ],
  );
  useEffect(() => () => preparationCache.dispose(), [preparationCache]);
  const views = useMemo(() => new ScrollViews(), []);
  const region = useRef<HTMLDivElement>(null);
  const runtime = environment.canvasRuntime;
  const currentRuntime = useRef(runtime);
  currentRuntime.current = runtime;
  const getFieldValue = useGetFieldValue();
  const setFieldValue = useSetFieldValue();
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string>();
  const [signal, setSignal] = useState<AbortSignal>();
  const [surfaces, setSurfaces] = useState<Surfaces | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    setSignal(controller.signal);
    const browser = createBrowserInterop(
      controller.signal,
      latest.current.confirmHttpRequest,
      {
        storageId: runtime?.storageId,
        maxFilesystemBytes: runtime?.limits?.maxFilesystemBytes,
        maxBytes: runtime?.limits?.maxSaveBytes,
        maxValueBytes: runtime?.limits?.maxSaveValueBytes,
        maxResources: runtime?.limits?.maxResources,
        pointerRoot: () => region.current,
        fullscreenTarget: () =>
          currentRuntime.current?.fullscreenTarget?.current ?? null,
        focused: () =>
          region.current !== null &&
          currentRuntime.current?.active !== false &&
          !document.hidden &&
          document.hasFocus() &&
          document.activeElement?.closest(
            "[data-druid-openui-root], [data-druid-canvas-root]",
          ) === region.current,
      },
    );
    browser.imports["druid:openui/viewport"] = {
      getMetrics: () => measureViewport(region.current!),
    };
    browser.imports["druid:openui/scroll"] = imports(
      { metrics: views.metrics, scrollTo: views.scrollTo },
      controller.signal,
    );
    setSurfaces(browser.surfaces);
    const session = createToolSession(
      controller.signal,
      () => latest.current.toolProvider ?? {},
    );
    setReady(false);
    setError(undefined);
    const load = async () => {
      if (prepared === null) return;
      if (wasmUrl && wasmBytes)
        throw new Error("Use either wasmUrl or wasmBytes");
      if (wasmUrl || wasmBytes) {
        const loaded = await loadWasmClient(
          wasmBytes ?? wasmUrl!,
          controller.signal,
          {
            getValue(name) {
              controller.signal.throwIfAborted();
              const value = getFieldValue(undefined, name);
              return value === undefined ? undefined : JSON.stringify(value);
            },
            setValue(name, json) {
              controller.signal.throwIfAborted();
              setFieldValue(undefined, undefined, name, JSON.parse(json));
            },
          },
          {
            persist,
            ...(prepared ? { prepared } : {}),
            fetchResource: latest.current.fetchResource,
            additionalImports: latest.current.additionalImports,
            browserInterop: browser,
            session,
            onError: (error) =>
              (latest.current.onRuntimeError ?? console.error)(error),
          },
        );
        if (controller.signal.aborted) return;
        clientRef.current = loaded;
        if (loaded.resize) {
          observeResizes(
            region.current!,
            controller.signal,
            loaded.resize,
            (error) => (latest.current.onRuntimeError ?? console.error)(error),
          );
        }
      }
      if (!controller.signal.aborted) {
        sessionRef.current = session;
        setReady(true);
        currentRuntime.current?.onStartupStage?.("ready");
      }
    };
    void load().catch((cause) => {
      if (controller.signal.aborted) return;
      setError(cause instanceof Error ? cause.message : String(cause));
      (latest.current.onRuntimeError ?? console.error)(cause);
      controller.abort();
    });
    return () => {
      controller.abort();
      clientRef.current = null;
      sessionRef.current = null;
    };
  }, [
    wasmUrl,
    wasmBytes,
    prepared,
    persist,
    getFieldValue,
    setFieldValue,
    clientRef,
    sessionRef,
    latest,
    runtime?.storageId,
    runtime?.limits?.maxFilesystemBytes,
    runtime?.limits?.maxSaveBytes,
    runtime?.limits?.maxSaveValueBytes,
    runtime?.limits?.maxResources,
  ]);
  if (error) return <p data-druid-error>Could not load UI: {error}</p>;
  return (
    <div
      ref={region}
      inert={!ready}
      aria-busy={!ready}
      data-druid-openui-root
      style={allocation}
    >
      {signal && (
        <RuntimeEnvironmentContext.Provider
          value={{
            ...environment,
            preparationCache,
            initializing: !ready,
            signal,
            dispatch: (name, params) =>
              clientRef.current?.dispatch(name, params),
          }}
        >
          <BrowserSurfacesContext.Provider value={surfaces}>
            <KeyboardContext.Provider
              value={clientRef.current?.dispatchKey ?? null}
            >
              <PointerContext.Provider
                value={runtime?.active === false ? null : clientRef.current?.dispatchPointer ?? null}
              >
                <ScrollContext.Provider value={views}>
                  {children}
                </ScrollContext.Provider>
              </PointerContext.Provider>
            </KeyboardContext.Provider>
          </BrowserSurfacesContext.Provider>
        </RuntimeEnvironmentContext.Provider>
      )}
    </div>
  );
}
