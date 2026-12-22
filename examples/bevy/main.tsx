import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { DruidUIHost, type CanvasStatus } from "@druid-ui/host";

const webgpu = new URLSearchParams(location.search).get("backend") === "webgpu";
const renderer = webgpu ? "WebGPU" : "WebGL 2";
const base = webgpu ? "./pkg/webgpu" : "./pkg";
document.title = `Sunwake · ${renderer} · Druid UI`;

function Example() {
  const [status, setStatus] = useState<CanvasStatus>("loading");
  const [detail, setDetail] = useState("");
  if (webgpu && (!("gpu" in navigator) || status === "error")) {
    return (
      <div id="unsupported" role="alert">
        <strong>WebGPU unavailable</strong>
        <p>
          {!window.isSecureContext
            ? "Open this page over HTTPS or localhost."
            : "This browser could not launch the WebGPU build."}
        </p>
        {detail && <p>{detail}</p>}
        <a href="?backend=webgl">Play with WebGL 2</a>
      </div>
    );
  }
  return (
    <>
      <DruidUIHost
        wasmUrl={`${base}/sunwake_bg.wasm`}
        webModuleUrl={`${base}/sunwake.js`}
        webModuleAutoFocus
        canvasRuntime={{ limits: { maxArtifactBytes: 80 * 1024 * 1024 } }}
        canvas={{
          label:
            "Sunwake. Press Space to launch and use arrows to steer, or tap the two sides of the screen.",
        }}
        onCanvasStatusChange={setStatus}
        onRuntimeError={(error) => {
          console.error(error);
          setDetail(error instanceof Error ? error.message : String(error));
        }}
      />
      <a
        id="backend"
        href={webgpu ? "?backend=webgl" : "?backend=webgpu"}
        title={`Restart with ${webgpu ? "WebGL 2" : "WebGPU"}`}
        aria-label={`Using ${renderer}. Restart with ${webgpu ? "WebGL 2" : "WebGPU"}`}
      >
        {renderer} ⇄
      </a>
      {status === "loading" && (
        <div id="loading" role="status">
          <strong>SUNWAKE</strong>
          <progress />
          <span>Coral Bay · {renderer}</span>
        </div>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<Example />);
