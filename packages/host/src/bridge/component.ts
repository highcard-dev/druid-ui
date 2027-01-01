import type {
  ClientExports,
  CanvasClientExports,
  ViewportClientExports,
  CanvasMetrics,
  KeyboardExports,
  KeyEvent,
  PointerExports,
  PointerEvent,
  GameSessionExports,
  StateImports,
  HostImports,
} from "@druid-ui/client/types";
import { viewportMetrics } from "../browser/viewport";
import { detectUIMode, type UIMode } from "@druid-ui/client/format";
import { createToolSession, type ToolSession } from "../tools";
import { createBrowserInterop, type GuestInterop } from "./browser/index";
import type { ConfirmHttpRequest } from "./browser/http";
import { deniedRuntimeImports } from "./capabilities/wasi";
import {
  allowPersistence,
  cacheKey,
  readOutput,
  saveOutput,
} from "./transpile-cache";
import type { CanvasSurface } from "./browser/surfaces";

export interface WasmClient {
  resize?: ViewportClientExports["resize"];
  dispatch(action: string, params: unknown): void;
  dispatchKey?: (event: KeyEvent) => void;
  dispatchPointer?: (event: PointerEvent) => void;
}

export type WasmState = StateImports;
export type ResourceFetcher = typeof globalThis.fetch;
type ImportMap = Record<string, Record<string, unknown>>;
export type AdditionalImports =
  ImportMap | ((signal: AbortSignal) => ImportMap);
export interface WasmLoadOptions {
  confirmHttpRequest?: ConfirmHttpRequest;
  fetchResource?: ResourceFetcher;
  additionalImports?: AdditionalImports;
  session?: Pick<ToolSession, "call">;
  onError?: (error: unknown) => void;
  browserInterop?: GuestInterop<CanvasSurface>;
  /** @internal Already fetched/transpiled by DruidUIHost. */
  prepared?: PreparedWasm;
  persist?: boolean;
}

type TranspiledFiles = Array<[string, Uint8Array]>;

export interface PreparedWasm {
  bytes: Uint8Array;
  mode: UIMode;
  files: TranspiledFiles;
  imports?: string[];
}

function transpile(
  buffer: ArrayBuffer,
  signal: AbortSignal,
): Promise<{
  files: TranspiledFiles;
  exports: Array<[string, string]>;
  imports?: string[];
}> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const worker = new Worker(
      new URL("./transpile.worker.ts", import.meta.url),
      {
        type: "module",
      },
    );
    const finish = () => {
      clearTimeout(timeout);
      signal.removeEventListener("abort", abort);
      worker.terminate();
    };
    const abort = () => {
      finish();
      reject(signal.reason);
    };
    const timeout = setTimeout(() => {
      finish();
      reject(new Error("WASM transpilation timed out"));
    }, 30_000);
    signal.addEventListener("abort", abort, { once: true });
    worker.onmessage = (
      event: MessageEvent<
        | {
            files: TranspiledFiles;
            exports: Array<[string, string]>;
            imports?: string[];
          }
        | { error: string }
      >,
    ) => {
      finish();
      if ("error" in event.data) reject(new Error(event.data.error));
      else resolve(event.data);
    };
    worker.onerror = (event) => {
      finish();
      reject(new Error(event.message || "WASM transpilation failed"));
    };
    try {
      worker.postMessage(buffer, [buffer]);
    } catch (error) {
      finish();
      reject(error);
    }
  });
}

// Only reuse generated code after the caller has fetched the same artifact.
// Keep guest instances, imports and state out of the page-local cache.
const recent: PreparedWasm[] = [];
const cacheBudget = 128 * 1024 * 1024;
function remember(prepared: PreparedWasm) {
  if (prepared.mode !== "openui") return;
  const size = (item: PreparedWasm) =>
    item.bytes.byteLength +
    item.files.reduce((sum, [, data]) => sum + data.byteLength, 0);
  let total = size(prepared);
  if (total > cacheBudget) return;
  for (const entry of recent) total += size(entry);
  while (total > cacheBudget || recent.length >= 8)
    total -= size(recent.shift()!);
  recent.push(prepared);
}

function matches(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export async function prepareWasm(
  source: string | Uint8Array,
  signal: AbortSignal,
  fetchResource?: ResourceFetcher,
  {
    maxArtifactBytes = 32 * 1024 * 1024,
    onBytes,
    persist = true,
  }: {
    maxArtifactBytes?: number;
    onBytes?: (bytes: Uint8Array) => void;
    persist?: boolean;
  } = {},
): Promise<PreparedWasm> {
  signal.throwIfAborted();
  const engine = WebAssembly as typeof WebAssembly & {
    Suspending?: unknown;
    promising?: unknown;
  };
  if (
    typeof engine.Suspending !== "function" ||
    typeof engine.promising !== "function"
  )
    throw new Error(
      "This WASM client requires WebAssembly JSPI (Suspending/promising). Use a JSPI-capable browser or Node.js 24+.",
    );
  let buffer: ArrayBuffer;
  if (typeof source === "string") {
    const response = await (fetchResource ?? globalThis.fetch)(source, {
      signal,
    });
    if (!response.ok)
      throw new Error(`WASM request failed (${response.status})`);
    persist &&= allowPersistence(response);
    if (Number(response.headers?.get("content-length")) > maxArtifactBytes)
      throw new Error("WASM artifact exceeds its byte limit");
    if (response.body) {
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > maxArtifactBytes)
            throw new Error("WASM artifact exceeds its byte limit");
          chunks.push(value);
        }
      } catch (error) {
        await reader.cancel().catch(() => {});
        throw error;
      }
      const bytes = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
      }
      buffer = bytes.buffer;
    } else buffer = await response.arrayBuffer();
  } else {
    // The worker transfers its buffer; keep the caller's bytes reusable on reload.
    buffer = new Uint8Array(source).buffer;
  }
  const bytes = new Uint8Array(buffer);
  if (bytes.byteLength > maxArtifactBytes)
    throw new Error("WASM artifact exceeds its byte limit");
  signal.throwIfAborted();
  const hit = recent.findIndex((entry) => matches(bytes, entry.bytes));
  if (hit !== -1) {
    const cached = recent.splice(hit, 1)[0]!;
    recent.push(cached);
    return { ...cached, bytes };
  }
  onBytes?.(bytes);
  const key = persist ? await cacheKey(bytes) : undefined;
  signal.throwIfAborted();
  if (key) {
    const output = await readOutput(key);
    signal.throwIfAborted();
    if (output) {
      const prepared: PreparedWasm = {
        bytes,
        mode: "openui",
        files: output.files,
        imports: output.imports,
      };
      remember(prepared);
      return prepared;
    }
  }
  const result = await transpile(new Uint8Array(bytes).buffer, signal);
  signal.throwIfAborted();
  if (!result.files.some(([name]) => name === "client.js"))
    throw new Error("WASM transpiler did not return client.js");
  const prepared = {
    bytes,
    files: result.files,
    imports: result.imports,
    mode: detectUIMode(result.exports.map(([name]) => name)),
  };
  remember(prepared);
  if (key && prepared.mode === "openui") void saveOutput(key, prepared);
  return prepared;
}

function customImports(
  options: WasmLoadOptions,
  signal: AbortSignal,
): ImportMap | undefined {
  signal.throwIfAborted();
  const imports =
    typeof options.additionalImports === "function"
      ? options.additionalImports(signal)
      : options.additionalImports;
  for (const name of [
    "druid:openui/host",
    "druid:openui/state",
    "druid:openui/viewport",
  ]) {
    if (Object.hasOwn(imports ?? {}, name))
      throw new Error(`Reserved WIT import: ${name}`);
  }
  return imports;
}

export interface CanvasWasmClient extends Omit<
  WasmClient,
  "dispatch" | "resize"
> {
  invoke?(name: string, method: string, args: unknown[]): Promise<unknown>;
  init(surface: number): Promise<void>;
  resize(metrics: CanvasMetrics): Promise<void>;
  suspend?(reason: Parameters<GameSessionExports["suspend"]>[0]): Promise<void>;
}

export async function loadWasmClient(
  source: string | Uint8Array,
  signal: AbortSignal,
  state: WasmState,
  options: WasmLoadOptions = {},
): Promise<WasmClient> {
  const imports = customImports(options, signal);
  const prepared =
    options.prepared ??
    (await prepareWasm(source, signal, options.fetchResource, {
      persist: options.persist,
    }));
  if (prepared.mode !== "openui") throw new Error("Expected an OpenUI guest");
  const loaded = await instantiateWasm(
    prepared,
    signal,
    state,
    options,
    imports,
  );
  if (!loaded.client) throw new Error("Missing OpenUI client lifecycle");
  await loaded.client.init();
  signal.throwIfAborted();
  return {
    ...loaded.input,
    ...(loaded.viewportClient && { resize: loaded.viewportClient.resize }),
    dispatch(action, params) {
      signal.throwIfAborted();
      void loaded
        .client!.handleAction(action, JSON.stringify(params) ?? "null")
        .catch(loaded.report);
    },
  };
}

export async function loadCanvasClient(
  prepared: Omit<PreparedWasm, "bytes">,
  signal: AbortSignal,
  options: WasmLoadOptions = {},
): Promise<CanvasWasmClient> {
  if (prepared.mode !== "canvas")
    throw new Error("CanvasApp requires a canvas guest");
  const loaded = await instantiateWasm(
    prepared,
    signal,
    undefined,
    options,
    customImports(options, signal),
  );
  if (!loaded.viewportClient) throw new Error("Missing viewport-client resize");
  if (!loaded.canvasClient) throw new Error("Missing canvas client lifecycle");
  return {
    ...loaded.input,
    invoke: loaded.invoke,
    init: (surface) => loaded.canvasClient!.init(surface),
    resize: (metrics) =>
      loaded.viewportClient!.resize(viewportMetrics(metrics)),
    ...(loaded.gameSession && { suspend: loaded.gameSession.suspend }),
  };
}

const compiled = new WeakMap<Uint8Array, WebAssembly.Module>();

async function instantiateWasm(
  prepared: Omit<PreparedWasm, "bytes">,
  signal: AbortSignal,
  state: WasmState | undefined,
  options: WasmLoadOptions,
  additionalImports: ImportMap | undefined,
) {
  signal.throwIfAborted();
  const files = prepared.files;
  const javascript = files.find(([name]) => name === "client.js");
  if (!javascript) throw new Error("WASM transpiler did not return client.js");

  const moduleUrl = URL.createObjectURL(
    new Blob([new Uint8Array(javascript[1])], { type: "text/javascript" }),
  );
  try {
    const { instantiate } = (await import(/* @vite-ignore */ moduleUrl)) as {
      instantiate(
        compile: (filename: string) => Promise<WebAssembly.Module>,
        imports: {
          "druid:openui/host": HostImports;
          "druid:openui/state": WasmState;
        } & ImportMap,
      ): Promise<{
        client?: ClientExports;
        viewportClient?: ViewportClientExports;
        "druid:openui/viewport-client"?: ViewportClientExports;
        canvasClient?: CanvasClientExports;
        "druid:openui/canvas-client"?: CanvasClientExports;
        keyboard?: KeyboardExports;
        pointer?: PointerExports;
        gameSession?: GameSessionExports;
      }>;
    };
    const session = options.session ?? createToolSession(signal, () => ({}));
    const browser =
      options.browserInterop ??
      createBrowserInterop(signal, options.confirmHttpRequest);
    for (const name of Object.keys(browser.imports)) {
      if (Object.hasOwn(additionalImports ?? {}, name))
        throw new Error(`Reserved WIT import: ${name}`);
    }
    const instance = await instantiate(
      async (filename) => {
        signal.throwIfAborted();
        const file = files.find(([name]) => name === filename);
        if (!file) throw new Error(`Missing WASM core module: ${filename}`);
        const cached = compiled.get(file[1]);
        if (cached) return cached;
        const module = await WebAssembly.compile(new Uint8Array(file[1]));
        compiled.set(file[1], module);
        return module;
      },
      {
        ...deniedRuntimeImports(prepared.imports),
        ...browser.imports,
        ...additionalImports,
        "druid:openui/host": {
          log: (message) => {
            if (!signal.aborted) console.info("[OpenUI WASM]", message);
          },
          call: session.call,
        },
        "druid:openui/state": {
          getValue: (name) =>
            signal.aborted ? undefined : state?.getValue(name),
          setValue: (name, json) => {
            if (!signal.aborted) state?.setValue(name, json);
          },
        },
      },
    );
    signal.throwIfAborted();
    const { client, keyboard, pointer } = instance;
    const report = (error: unknown) => {
      if (!signal.aborted) (options.onError ?? console.error)(error);
    };
    return {
      client,
      async invoke(name: string, method: string, args: unknown[]) {
        signal.throwIfAborted();
        const api = Object.hasOwn(instance, name)
          ? (instance as ImportMap)[name]
          : undefined;
        const fn = api && Object.hasOwn(api, method) ? api[method] : undefined;
        if (typeof fn !== "function")
          throw new Error("Missing component export");
        return fn(...args);
      },
      viewportClient:
        instance.viewportClient ?? instance["druid:openui/viewport-client"],
      gameSession: instance.gameSession,
      canvasClient:
        instance.canvasClient ?? instance["druid:openui/canvas-client"],
      report,
      input: {
        ...(pointer && {
          dispatchPointer(event: PointerEvent) {
            if (!signal.aborted) void pointer.handleEvent(event).catch(report);
          },
        }),
        ...(keyboard && {
          dispatchKey(event: KeyEvent) {
            if (!signal.aborted) void keyboard.handleEvent(event).catch(report);
          },
        }),
      },
    };
  } finally {
    URL.revokeObjectURL(moduleUrl);
  }
}
