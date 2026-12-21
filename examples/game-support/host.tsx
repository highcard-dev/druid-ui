import { useRef } from "react";
import { createRoot } from "react-dom/client";
import { DruidUIHost, useFullscreen } from "@druid-ui/host";
import "./style.css";
function CapabilityExample({
  title,
  storageId,
}: {
  title: string;
  storageId: string;
}) {
  const root = useRef<HTMLDivElement>(null);
  const fullscreen = useFullscreen(root);
  const restricted = new URLSearchParams(location.search).has("deny-storage");
  return (
    <main ref={root}>
      <header>
        <div>
          <span className="eyebrow">DRUID / CAPABILITY STUDIES</span>
          <h1>{title}</h1>
        </div>
        <nav>
          <a href="https://github.com/highcard-dev/druid-ui/tree/main/examples">
            Examples
          </a>
          {fullscreen.supported && (
            <button
              onClick={fullscreen.active ? fullscreen.exit : fullscreen.request}
            >
              {fullscreen.active ? "Exit fullscreen" : "Fullscreen"}
            </button>
          )}
        </nav>
      </header>
      {fullscreen.error && <p data-druid-error>{fullscreen.error}</p>}
      <div className="stage">
        <DruidUIHost
          wasmUrl={`${import.meta.env.BASE_URL}client/game.wasm`}
          canvasRuntime={{
            storageId: restricted ? undefined : storageId,
            fullscreenTarget: root,
            pointerLock: storageId === "example:fullscreen:v1",
          }}
        />
      </div>
      <footer>
        Real WASM · Dedicated worker · Keyboard, pointer and touch · Saves stay
        on this device
      </footer>
    </main>
  );
}
export function mountCapabilityExample(title: string, storageId: string) {
  createRoot(document.getElementById("root")!).render(
    <CapabilityExample title={title} storageId={storageId} />,
  );
}
