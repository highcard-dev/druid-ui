import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { BrowserCanvasApp } from "../../../../packages/host/src/components/canvas-app";
import { RuntimeEnvironmentContext } from "../../../../packages/host/src/runtime-environment";

const environment = { canvasRuntime: { storageId: "standby-test" } };
function Fixture() {
  const [active, setActive] = useState(false);
  return (
    <RuntimeEnvironmentContext.Provider value={environment}>
      <div style={{ height: "100dvh" }}>
        <BrowserCanvasApp
          id="child"
          wasmUrl="./child.wasm"
          activity={active ? "active" : "standby"}
          fill
        />
      </div>
      <button
        style={{ position: "fixed", top: 0 }}
        onClick={() => setActive(true)}
      >
        Activate
      </button>
    </RuntimeEnvironmentContext.Provider>
  );
}
createRoot(document.getElementById("root")!).render(<Fixture />);
