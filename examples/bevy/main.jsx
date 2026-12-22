import packageAssets from "./game/target/assets.json";
import React from "react";
import { createRoot } from "react-dom/client";
import { DruidUIHost } from "@druid-ui/host";
createRoot(document.getElementById("root")).render(
  <DruidUIHost
    canvasRuntime={{
      packageAssets,
      limits: {
        maxArtifactBytes: 64 * 1024 * 1024,
        maxResources: 8192,
        watchdogMs: 10000,
      },
      execution: location.search.includes("main") ? "main-thread" : "worker",
    }}
    wasmUrl="/game.wasm"
    onRuntimeError={console.error}
  />,
);
