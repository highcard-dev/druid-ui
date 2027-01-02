import React from "react";
import { createRoot } from "react-dom/client";
import { DruidUIHost } from "@druid-ui/host";
const base = location.origin + "/";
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
        read: async () => ({ tag: "stored", val: { version: 0, data: "" } }),
        write: async () => ({ tag: "denied" }),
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
