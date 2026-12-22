import { useEffect, useRef, useState } from "react";
import type { CanvasStatus } from "./bridge/session";
import type { CanvasPresentation } from "./canvas-host";

// The host supplies both URLs explicitly. A guest cannot opt into script
// execution via a component header, metadata, or a redirect in a Wasm file.
export interface WebModuleProps {
  wasmUrl: string;
  webModuleUrl: string;
  canvas?: CanvasPresentation;
  active?: boolean;
  autoFocus?: boolean;
  maxBytes?: number;
  onRuntimeError?: (error: unknown) => void;
  onCanvasStatusChange?: (status: CanvasStatus) => void;
}

// No guest strings are interpolated into the bootstrap or the parent DOM.
// The isolated document gets two byte arrays and a status-only port.
function bootstrap(nonce: string) {
  return `<!doctype html><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}' blob: 'wasm-unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data: blob:; base-uri 'none'; form-action 'none'">
<style>html,body{width:100%;height:100%;margin:0;overflow:hidden}canvas{display:block;touch-action:none;outline:none}</style>
<body><script nonce="${nonce}">
addEventListener('message',async function boot(event){
 if(event.source!==parent || event.data?.kind!=='boot' || !event.ports[0]) return;
 removeEventListener('message',boot);
 const port=event.ports[0];
 const fail=e=>port.postMessage({error:String(e?.message||e).slice(0,512)});
 const url=URL.createObjectURL(new Blob([event.data.glue],{type:'text/javascript'}));
 try {
   const {default:init}=await import(url);
   await init({module_or_path:event.data.wasm});
   port.postMessage('ready');
   addEventListener('unhandledrejection',e=>fail(e.reason));
   addEventListener('error',e=>fail(e.error||e.message));
 } catch(error){ fail(error) }
 finally { URL.revokeObjectURL(url) }
});
</script>`;
}

async function artifact(url: string, signal: AbortSignal, limit: number) {
  const response = await fetch(url, {
    signal,
    credentials: "omit",
    referrerPolicy: "no-referrer",
    redirect: "error",
  });
  if (!response.ok || !response.body)
    throw new Error(`Web module request failed (${response.status})`);
  if (Number(response.headers.get("content-length")) > limit)
    throw new Error("Web module too large");
  const reader = response.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let length = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > limit) {
      await reader.cancel();
      throw new Error("Web module too large");
    }
    chunks.push(value as Uint8Array<ArrayBuffer>);
  }
  return new Blob(chunks).arrayBuffer();
}

export function WebModule({
  wasmUrl,
  webModuleUrl,
  active = true,
  autoFocus = false,
  maxBytes = 64 * 1024 * 1024,
  canvas,
  onRuntimeError,
  onCanvasStatusChange,
}: WebModuleProps) {
  const mount = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string>();
  const callbacks = useRef({ onRuntimeError, onCanvasStatusChange });
  callbacks.current = { onRuntimeError, onCanvasStatusChange };
  useEffect(() => {
    setError(undefined);
    if (!active) {
      callbacks.current.onCanvasStatusChange?.("inactive");
      return;
    }
    const container = mount.current!;
    const controller = new AbortController();
    const { signal } = controller;
    const frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "allow-scripts");
    if (autoFocus) frame.allow = "focus-without-user-activation *";
    frame.title = canvas?.label ?? "WebAssembly application";
    frame.referrerPolicy = "no-referrer";
    frame.style.cssText = "display:block;width:100%;height:100%;border:0";
    const channel = new MessageChannel();
    const close = () => {
      controller.abort();
      frame.remove();
      channel.port1.close();
      channel.port2.close();
    };
    const fail = (cause: unknown) => {
      if (signal.aborted) return;
      close();
      setError(cause instanceof Error ? cause.message : String(cause));
      callbacks.current.onCanvasStatusChange?.("error");
      callbacks.current.onRuntimeError?.(cause);
    };
    const timeout = setTimeout(
      () => fail(new Error("Web module startup timed out")),
      60000,
    );
    signal.addEventListener("abort", () => clearTimeout(timeout), {
      once: true,
    });
    channel.port1.onmessage = ({ data }) => {
      if (signal.aborted) return;
      if (data === "ready") {
        clearTimeout(timeout);
        callbacks.current.onCanvasStatusChange?.("ready");
      } else if (typeof data?.error === "string")
        fail(new Error(data.error.slice(0, 512)));
    };
    callbacks.current.onCanvasStatusChange?.("loading");
    const loaded = new Promise<void>((resolve) =>
      frame.addEventListener("load", () => resolve(), { once: true }),
    );
    frame.srcdoc = bootstrap(
      btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18)))),
    );
    container.append(frame);
    void Promise.all([
      artifact(wasmUrl, signal, maxBytes),
      artifact(webModuleUrl, signal, Math.min(maxBytes, 8 * 1024 * 1024)),
      loaded,
    ])
      .then(([wasm, glue]) => {
        if (signal.aborted) return;
        if (wasm.byteLength + glue.byteLength > maxBytes)
          throw new Error("Web module too large");
        frame.contentWindow!.postMessage({ kind: "boot", wasm, glue }, "*", [
          wasm,
          glue,
          channel.port2,
        ]);
      })
      .catch(fail);
    return close;
  }, [wasmUrl, webModuleUrl, active, autoFocus, maxBytes, canvas?.label]);
  return (
    <div
      ref={mount}
      className={canvas?.className}
      style={{ width: "100%", height: "100%", ...canvas?.style }}
    >
      {error && (
        <p role="alert" data-druid-error>
          {error}
        </p>
      )}
    </div>
  );
}
