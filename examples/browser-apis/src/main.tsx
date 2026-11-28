import { createRoot } from "react-dom/client";
import { DruidUIHost } from "@druid-ui/host";
import { library } from "./library";
import "./style.css";

const checks = new URLSearchParams(window.location.search).has("checks");
const invaders = new URLSearchParams(window.location.search).has("invaders");

createRoot(document.getElementById("root")!).render(
  <DruidUIHost
    library={library}
    canvasRuntime={{
      storageId: "druid-browser-gallery-v1",
      // Seven guests initialize together, including software GPU and video decoders.
      limits: { watchdogMs: 10000 },
    }}
    wasmUrl={
      import.meta.env.BASE_URL +
      `client/${invaders ? "invaders" : checks ? "checks" : "index"}.wasm`
    }
    canvas={{
      label:
        "Space Invaders. Arrows or A/D move, Space fires, P pauses, R restarts, M toggles sound. Touch controls are drawn at the bottom.",
      style: { height: "90dvh", minHeight: 360 },
    }}
  />,
);
