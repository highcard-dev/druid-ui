import { scheduleOnReady } from "./scheduler";
import { generate, $init } from "@bytecodealliance/jco-transpile/component";

// WIT async functions suspend automatically. Sync imports backed by worker
// RPC, IndexedDB or polling still need JSPI. Suspending every WebGPU call
// would await device.lost during startup instead of returning its WIT future.
const suspending = [
  "wasi:io/poll#poll",
  "wasi:io/poll#[method]pollable.block",
  ...["get", "set", "exists", "delete", "list-keys"].map(
    (name) => "wasi:keyvalue/store#[method]bucket." + name,
  ),
  ...["open", "pause", "seek", "status", "draw-frame", "close"].map(
    (name) => "druid:openui/video#" + name,
  ),
  ...[
    "open",
    "time",
    "create-buffer",
    "write-channel",
    "play",
    "set-listener",
    "play-at",
    "update-voices",
    "stop",
    "close",
  ].map((name) => "druid:openui/audio#" + name),
  "druid:openui/scroll#metrics",
  "druid:openui/scroll#scroll-to",
  "druid:openui/state#get-value",
  "druid:openui/state#set-value",
];

self.onmessage = async (event: MessageEvent<ArrayBuffer>) => {
  try {
    await $init;
    const compile = (imports: string[]) =>
      generate(new Uint8Array(event.data), {
        name: "client",
        instantiation: { tag: "async" },
        noTypescript: true,
        noNodejsCompat: true,
        base64Cutoff: 0,
        asyncMode: { tag: "jspi", val: { imports, exports: ["*"] } },
      });
    let result = await compile(suspending);
    // Embedders can supply arbitrary Promise-returning sync imports. Retain the
    // existing wildcard behavior for those components outside WASI WebGPU.
    if (
      !result.imports.some((name) => name.startsWith("wasi:webgpu/")) &&
      result.imports.some(
        (name) =>
          !name.startsWith("druid:openui/") &&
          !name.startsWith("wasi:") &&
          !name.startsWith("druid:browser/"),
      )
    ) {
      result = await compile(["*"]);
    }
    for (const file of result.files) {
      if (file[0] !== "client.js") continue;
      const source = new TextDecoder().decode(file[1]);
      const updated = scheduleOnReady(source);
      if (updated !== source) file[1] = new TextEncoder().encode(updated);
    }
    self.postMessage({
      files: result.files,
      exports: result.exports,
      imports: result.imports,
    });
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
