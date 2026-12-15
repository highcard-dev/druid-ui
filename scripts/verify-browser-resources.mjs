import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { buildWasm } from "@druid-ui/build";

const hostRequire = createRequire(
  new URL("../packages/host/package.json", import.meta.url),
);
const transpiler = hostRequire.resolve(
  "@bytecodealliance/jco-transpile/component",
);
const { generate, $init } = await import(pathToFileURL(transpiler).href);
process.env.CARGO_TARGET_DIR ??= resolve(
  ".verification/browser-resources/target",
);
const built = await buildWasm({
  entry: "tests/fixtures/browser-resources/Cargo.toml",
  language: "rust",
  outDir: ".verification/browser-resources",
  name: "client",
  wit: "tests/fixtures/browser-resources/world.wit",
});
await $init;
const { files } = generate(await readFile(built.file), {
  name: "client",
  instantiation: { tag: "async" },
  noTypescript: true,
  noNodejsCompat: true,
  base64Cutoff: 0,
  asyncMode: { tag: "jspi", val: { imports: ["*"], exports: ["*"] } },
});
import { build } from "esbuild";
import { chromium } from "playwright";
const js = await build({
  stdin: {
    contents: `
import {createBrowserInterop} from "./packages/host/src/bridge/browser";
import {RpcPeer} from "./packages/host/src/bridge/worker/rpc";
import {transport,remoteOps} from "./packages/host/src/bridge/browser/resource-api";
import {mediaBindings} from "./packages/host/src/bridge/browser/capture";
import {rtcBindings} from "./packages/host/src/bridge/browser/webrtc";
import {socketBindings,createWebSocketImports} from "./packages/host/src/bridge/browser/websocket";
const ctl=new AbortController();
const main={...createBrowserInterop(ctl.signal).imports,...createWebSocketImports(ctl.signal,async()=>{})};
const {port1,port2}=new MessageChannel();
port1.start();port2.start();
new RpcPeer(port1,ctl.signal,([name,method],args)=>transport(main[name])[method](...args));
const peer=new RpcPeer(port2,ctl.signal,()=>{throw Error("unexpected call")});
const media=mediaBindings(remoteOps(peer,"druid:openui/media-devices"));
const remote={...media.imports,"druid:openui/webrtc":rtcBindings(remoteOps(peer,"druid:openui/webrtc"),media),"druid:browser/websocket":socketBindings(remoteOps(peer,"druid:browser/websocket"))};
window.hosts=[main,remote];
`,
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
});
const browser = await chromium.launch({
  args: [
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
    "--autoplay-policy=no-user-gesture-required",
  ],
});
try {
  const page = await browser.newPage();
  page.on("console", (m) => console.log(m.text().slice(0, 200)));
  page.on("pageerror", (error) => console.error(error.message));
  const assets = new Map(files);
  await page.route("https://localhost/**", (r) => {
    const file = new URL(r.request().url()).pathname.slice(1);
    return file
      ? r.fulfill({
          contentType: file.endsWith(".js")
            ? "text/javascript"
            : "application/wasm",
          body: Buffer.from(assets.get(file)),
        })
      : r.fulfill({ body: "<p>Guest</p>", contentType: "text/html" });
  });
  await page.routeWebSocket("wss://localhost/guest", (socket) =>
    socket.onMessage((data) => socket.send(data)),
  );
  await page.goto("https://localhost/");
  await page.addScriptTag({ content: js.outputFiles[0].text });
  page.on("dialog", (d) => d.accept());
  await page.evaluate(async () => {
    const { instantiate } = await import("/client.js");
    for (const host of window.hosts) {
      const instance = await instantiate(
        (name) => WebAssembly.compileStreaming(fetch("/" + name)),
        host,
      );
      await Promise.race([
        instance.client.init(),
        new Promise((_, reject) =>
          setTimeout(() => reject(Error("Guest timed out")), 12000),
        ),
      ]);
    }
  });
  console.log("Rust resource guest passed");
} finally {
  await browser.close();
}
