import React from "react";
import { createRoot } from "react-dom/client";
import { DruidUIHost } from "@druid-ui/host";
createRoot(document.getElementById("root")).render(
  <DruidUIHost
    canvasRuntime={{
      execution: location.search.includes("main") ? "main-thread" : "worker",
    }}
    wasmUrl="/game.wasm"
    onRuntimeError={console.error}
  />,
);
