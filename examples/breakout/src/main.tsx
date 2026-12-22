import { createRoot } from "react-dom/client";
import { DruidUIHost } from "@druid-ui/host";
import "./style.css";
createRoot(document.getElementById("root")!).render(
  <DruidUIHost
    wasmUrl={`${import.meta.env.BASE_URL}client/game.wasm`}
    canvasRuntime={{ storageId: "druid-breakout-v1" }}
    canvas={{
      label:
        "Breakout. Arrows or A/D move, Space starts, P pauses, R restarts, M toggles sound. Drag to move the paddle.",
    }}
  />,
);
