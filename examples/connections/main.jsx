import React from "react";
import { createRoot } from "react-dom/client";
import { DruidUIHost } from "@druid-ui/host";

const { contracts, provider } = await (await fetch("/contracts.json")).json();
const connections = {
  contracts,
  discover: async () => [provider],
  confirm: async (p) => window.confirm("Connect to " + p.name + "?"),
};
createRoot(document.getElementById("root")).render(
  <DruidUIHost
    wasmUrl="/studio.wasm"
    onRuntimeError={console.error}
    canvasRuntime={{
      execution: location.search.includes("main") ? "main-thread" : "worker",
      connections,
      storageId: "studio-example",
    }}
  />,
);
