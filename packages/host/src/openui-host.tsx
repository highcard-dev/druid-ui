import { Renderer, type Library } from "@openuidev/react-lang";
import { readOpenUiDocument } from "@druid-ui/client/format";
import { useEffect, useRef, useState } from "react";
import { allowPersistence } from "./bridge/transpile-cache";
import { WasmRoot, type WasmRootProps } from "./wasm-root";

export type OpenUIHostProps<L extends Library<any>> = Omit<
  WasmRootProps<L>,
  "response" | "children" | "wasmUrl" | "wasmBytes" | "persist"
> & {
  wasmUrl: string;
  transformDocument?: (source: string) => string;
  children?: WasmRootProps<L>["children"];
};
export function OpenUIHost<L extends Library<any>>({
  wasmUrl,
  reloadKey,
  fetchResource,
  transformDocument,
  children,
  ...props
}: OpenUIHostProps<L>) {
  const latest = useRef({
    fetchResource,
    onRuntimeError: props.onRuntimeError,
  });
  latest.current = { fetchResource, onRuntimeError: props.onRuntimeError };
  const [loaded, setLoaded] = useState<{
    url: string;
    reloadKey: string | number | undefined;
    source: string;
    bytes: Uint8Array;
    persist: boolean;
  }>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    const controller = new AbortController();
    setLoaded(undefined);
    setError(undefined);
    void (async () => {
      const response = await (latest.current.fetchResource ?? globalThis.fetch)(
        wasmUrl,
        { signal: controller.signal },
      );
      if (!response.ok)
        throw new Error(`WASM request failed (${response.status})`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      controller.signal.throwIfAborted();
      const source = readOpenUiDocument(bytes);
      setLoaded({
        url: wasmUrl,
        reloadKey,
        source,
        bytes,
        persist: allowPersistence(response),
      });
    })().catch((cause) => {
      if (!controller.signal.aborted) {
        setError(cause instanceof Error ? cause.message : String(cause));
        latest.current.onRuntimeError?.(cause);
      }
    });
    return () => controller.abort();
  }, [wasmUrl, reloadKey]);
  if (error) return <p data-druid-error>Could not load UI: {error}</p>;
  if (!loaded || loaded.url !== wasmUrl || loaded.reloadKey !== reloadKey)
    return <p data-druid-status>Loading OpenUI and WASM…</p>;
  return (
    <WasmRoot
      key={JSON.stringify([wasmUrl, reloadKey])}
      {...props}
      wasmBytes={loaded.bytes}
      persist={loaded.persist}
      sourceUrl={wasmUrl}
      response={
        transformDocument ? transformDocument(loaded.source) : loaded.source
      }
      reloadKey={reloadKey}
      fetchResource={fetchResource}
    >
      {children ?? <Renderer.Content />}
    </WasmRoot>
  );
}
