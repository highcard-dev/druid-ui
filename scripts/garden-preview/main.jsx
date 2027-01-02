import React from "react";
import { createRoot } from "react-dom/client";
import { DruidUIHost } from "@druid-ui/host";
const base = location.origin + "/";
// Scoped to this page. Exercise Studio's compare-and-swap contract without
// touching account data or persisting content across preview sessions.
let saved = { version: 0, data: "" };
const connections = {
  maxProviderBytes: 80 * 1024 * 1024,
  appsApiBaseUrl: base,
  consumerId: "studio",
  contracts: [
    {
      name: "druid:bevy-editor/editor@0.1.0",
      methods: [
        "request",
        "open",
        "listPrefabs",
        "spawnPrefab",
        "setMode",
        "save",
      ],
      digest: "local",
    },
  ],
  discover: async () => [
    {
      appId: "garden",
      name: "Garden",
      revision: "local",
      bundleBaseUrl: base,
      wasmUrl: base + "garden.wasm",
      digest: __GARDEN_SHA256__,
    },
  ],
  confirm: async () => true,
};
createRoot(document.getElementById("root")).render(
  <DruidUIHost
    additionalImports={{
      "druid:browser/websocket": {
        connect: async () => {
          throw "Unavailable";
        },
      },
      "druid:account/saves": {
        read: async () => ({ tag: "stored", val: saved }),
        write: async (version, data) => {
          if (version !== saved.version) return { tag: "conflict" };
          if (new TextEncoder().encode(data).length > 65536)
            return { tag: "too-large" };
          saved = { version: version + 1, data };
          return { tag: "stored", val: saved };
        },
      },
    }}
    wasmUrl="/studio.wasm"
    canvasRuntime={{
      connections,
      bundleBaseUrl: base,
      execution: "worker",
      limits: {
        maxResources: 8192,
        maxArtifactBytes: 100000000,
        watchdogMs: 45000,
      },
    }}
    onRuntimeError={console.error}
  />,
);
