# Druid UI — OpenUI and Canvas WASM SDK

The breaking v4 release candidate is `4.0.0-rc.1`, available through the npm
`next` channel after publication. Stable `latest` remains on v3. See the
[release notes](docs/releases/v4.0.0-rc.1.md) for opt-in installation and migration requirements.

Authored OpenUI Lang describes the view. React renders it. A WASM client handles
named actions, updates state, and calls explicitly registered host tools. Rust is
the preferred guest language; the starters and generated projects use it by default.
React/TypeScript remains the host language, and TypeScript guests remain supported.
Canvas-only guests draw their own UI and controls through the same browser WIT
bindings. Each artifact implements exactly one lifecycle.

**[Download the Bevy SDK and game starter](https://github.com/highcard-dev/druid-ui/releases/tag/bevy-v0.1.0)** from GitHub Releases. The starter includes the host, client, Rust SDK, Garden editor example and platform patches. See the [installation notes](docs/bevy-release.md).

[Sunwake](examples/bevy) runs the stock Bevy 3D renderer and UI in a single
Druid component through the experimental WASI WebGPU backend.

| Package            | Responsibility                                                 |
| ------------------ | -------------------------------------------------------------- |
| `@druid-ui/host`   | React runtime, asset loading, state bridge, instance lifecycle |
| `@druid-ui/client` | Lightweight async guest SDK and canonical WIT                  |
| `@druid-ui/platform` | Typed Druid platform API for page and canvas guests         |
| `@druid-ui/build`  | Guest builds, type generation, Vite integration (`/vite`)      |

## Create a standalone project

Run `druid init` or `npx --yes @highcard-dev/druid-cli@latest init` for the
wizard. For automation, use `druid init my-app --template starter --yes`.
The SDK supplies starter, starter-client, platform, custom-wit and game
sources. The CLI downloads them from artifacts.druid.gg.

## Develop the SDK

```sh
rustup target add wasm32-unknown-unknown
npm ci
npm run build
npm test
npm run dev:openui
```

The starter runs at http://127.0.0.1:5173. Preview performs an asynchronous
WASM → host-tool → WASM → state update. Save uses an OpenUI mutation. Set the
server name to `fail` to exercise a rejected guest tool call. Values are local
to the page; there is no backend in the demo.

The [examples](examples/README.md) also cover counter/routing, async HTTP,
file/config editing, custom React components, and guest-only host-tool calls.

```tsx
import { OpenUIHost } from "@druid-ui/host";

<OpenUIHost
  library={library}
  wasmUrl="/client/index.wasm"
  toolProvider={{
    load_message: async (args, { signal }) => {
      const response = await fetch("/api/message", { signal });
      if (!response.ok) throw new Error("Load failed");
      return response.json();
    },
  }}
/>;
```

`WasmRoot` accepts a document through `response` and renders caller-supplied
children. `OpenUIHost` fetches one WASM component, extracts its embedded document, and defaults to `Renderer.Content`.
Omit `wasmUrl` for ordinary OpenUI without guest behavior. Theme/styles belong
to the application, not the runtime.

The host shows the initial OpenUI document while the WASM runtime starts.
The root stays inert with `aria-busy="true"` until initialization succeeds.
Custom children mount early too. Embedded canvas apps wait for the parent
runtime. Give the document useful defaults for fields populated by `init`.

Each URL load still goes through the configured fetcher and its HTTP cache
policy. Within a page, identical OpenUI bytes can reuse generated bindings
and compiled core modules across mounts. The cache keeps up to eight artifacts
with a combined 128 MiB limit on source and generated files. Each mount creates
a fresh guest with its own state and permissions.

The packaged host also keeps up to 512 MiB of generated OpenUI JavaScript
and core WASM files in IndexedDB per origin, evicting least recently used
entries first. The key combines the artifact SHA-256 with a build fingerprint
of the pinned JCO version and transpiler worker source. A reload still fetches
the artifact and compiles core modules, but a disk hit skips the JCO worker.
The host checks cached output for corruption before use. Like other site
storage, this cache assumes scripts on the same origin are trusted.

Generated code can survive logout and browser restarts. Serve sensitive
artifacts with `Cache-Control: no-store` to bypass persistent reads and writes.
This does not purge previously stored entries. If storage is unavailable or
the browser evicts entries, the host transpiles on demand.

## Single-file UI artifacts

Build with `--document=src/view.openui` (or `buildWasm({ document })`) to embed
UTF-8 OpenUI source in the outer component's `druid:openui/v1` custom section.
Only `<name>.wasm` is emitted. The view and guest stay separate source files.
`OpenUIHost` requires this metadata and accepts only `wasmUrl`; it fetches once.
Use `transformDocument` for host-side localization after extraction.
`WasmRoot` also accepts `wasmBytes` instead of `wasmUrl` for already fetched
components. Bare guest builds and caller-authored `response` remain supported.

This is a breaking change: rebuild and republish existing UI pairs, remove
`ui.<scope>.openui` from Scroll declarations, and update public listings to the
new WASM URL. The `openuiUrl`/`openui_url` publication fields are removed.
WIT interfaces do not change. See [migration details](docs/releases/single-file-ui.md).

## Guest WIT

Each guest owns one world in `world.wit`. It imports each host interface it
uses and exports either the page lifecycle or the canvas lifecycle. For example:

```wit
package example:backups;

world backups {
    import druid:platform/api;
    export druid:openui/client;
}
```

Install `@druid-ui/client` for the lifecycle and browser interfaces. Install
`@druid-ui/platform` for platform calls. Put project-specific dependency packages
under `deps/`. Package definitions make interfaces available to the compiler.
The guest world chooses which interfaces to link. The host supplies their implementations.

CLI builds, Vite, and `druid-ui-gen-types` use the same file. Multi-guest projects
can select each root with `--wit=path/to/world.wit` or Vite's `wit` option.
The host reads the compiled component's exports to choose its lifecycle.

## Canvas applications

`DruidUIHost` selects OpenUI or canvas mode from the component's exported
interface metadata. OpenUI requires an embedded document and `library`; canvas
mode mounts only a canvas and requires neither. Artifacts exporting both
lifecycles or neither are rejected. Existing `OpenUIHost` and `WasmRoot` remain
available for the OpenUI path.

```tsx
import { DruidUIHost } from "@druid-ui/host";

<DruidUIHost
  wasmUrl="/game.wasm"
  canvas={{ className: "game", style: { height: "80dvh" } }}
/>;
```

Allocate a nonzero container height. The host fills it, measures CSS dimensions,
updates backing dimensions for DPR, and calls serialized, coalesced `resize`
callbacks. It defers zero-size initialization. Pointer input focuses the canvas;
keyboard input is scoped to focus, with Tab and browser shortcuts preserved.
Pointer capture, cancel/blur and abort cleanup use the existing browser bindings.

### App viewport

OpenUI and Canvas guests can read the space allocated to their own app during
`init` using `viewport.get-metrics()`. Give the host a definite width and height.
Each embedded CanvasApp has its own viewport. Add these lines to the guest world
to read the size and receive live updates:

```wit
import druid:openui/viewport;
export druid:openui/viewport-client;
```

Metrics contain `width` and `height` in CSS pixels and `pixel-ratio`. The host
calls `viewport-client.resize(metrics)` after initialization at a positive size,
then serializes and coalesces changes, including changes to pixel ratio alone.
OpenUI can omit either declaration when unused. Use `scroll.metrics(id)` for
a ScrollView's content extent.

Canvas guests must export `druid:openui/canvas-client` for `init(surface)` and
`druid:openui/viewport-client` for resize. Read backing dimensions from
`canvas.get-metrics(surface)`. Add `import druid:openui/canvas;` for
drawing and `export druid:openui/pointer;` for pointer events. Omit the
OpenUI document when building a canvas guest.

```ts
druidUI({
  entry: "guest/Cargo.toml",
  language: "rust",
  name: "game",
});
```

TypeScript guests can write `export const canvasClient = createCanvasClient(setup)`.
The helper uses `druid:openui/host` for logging and tool calls. Export keyboard
and pointer handlers separately when the world declares them. Rust guests should return from `init` after
setup and use `wit_bindgen::spawn_local` with `async-spawn` for animation.

New games start with Sunwake, a playable Rust and Bevy game using Druid’s WASI WebGPU backend.

```sh
druid init my-game --template game
```

See [the Bevy game starter](examples/bevy) for scene setup, controls, assets and browser checks. [Breakout](examples/breakout) demonstrates lower-level Canvas APIs.

Add imports for saves, clocks, randomness, fullscreen or controllers as needed. Canvas execution now defaults to dedicated workers;
the explicit trusted `main-thread` option preserves legacy integrations.
[The runtime guide](docs/canvas-runtime.md) explains the contracts, limits,
save identities, lifecycle and bridge organization.

OpenUI guests can scroll a `ScrollView` and activate independent canvas guests.
On isolated hosts, adjacent guests can draw and park until selected.
See the focused [persistence](examples/persistence),
[fullscreen](examples/fullscreen), [gamepad](examples/gamepad) and
[clocks/randomness](examples/clocks-randomness) examples, each with a walkthrough
and real-browser screenshot.

### Embedding a separate canvas guest

Register `browserComponents` in the enclosing OpenUI library:

```text
Viewport(
  CanvasApp("game", "/game.wasm"),
  [Overlay("top", [TextContent("Game controls")])]
)
```

`Canvas(...)` remains a surface owned by the enclosing guest. `CanvasApp(...)`
loads an independent canvas artifact, with positional `id`, `wasmUrl`, optional
`width`, `height`, and `label`. Its responsive default is 640×360 CSS layout;
backing pixels follow DPR. Each child has its own runtime, resources, tool
session and cancellation signal. Approved tools, confirmation and custom-import
factories are reused, with the factory called with the child's signal. Child
failures stay local; URL changes, removal, parent reload and unmount clean up.
There is no state/event bridge or binary composition between guests.

Relative child URLs resolve against the parent WASM URL, or document base for
low-level hosts without one. Child fetches omit credentials by default and never
inherit an authenticated parent fetcher. The trusted host may opt in through
`fetchCanvasResource`. Serve child files independently and configure CORS for
remote origins. Reload the parent or use versioned child URLs when remote guests
change. See [the embedding example](examples/canvas-embedding).

## Accessing Druid data

Import `druid:platform/api` into a page or canvas world to call the Druid SPA as the visiting user. A guest can await `getBackups(undefined)` to list that visitor’s backups, or pass a deployment ID to filter the list. The SPA supplies the query cache and applies the same mutation invalidations as its React hooks. These calls work before a view mounts and return their results directly to the guest. [Platform WIT and guest example](packages/platform/README.md).

## Guest behavior

```rust
// Inside the generated client trait's async handle_action implementation:
match host::call("load_message".to_owned(), params).await {
    Ok(json) => state::set_value("$message", &json),
    Err(error) => state::set_value("$message", &serde_json::json!(error).to_string()),
}
```

The complete Rust trait and `wit_bindgen::generate!` setup live in
[the guest-only starter](examples/starter-component/guest/src/lib.rs).
The build tool supplies `DRUID_WIT_PATH` with the guest world and its dependencies. Keep each guest's `Cargo.lock`.
TypeScript guests can still use `createClient` and `callTool` from `@druid-ui/client`.

`host.call` is a native async WIT function returning `result<string, string>`.
Guest code awaits it directly; there are no SDK request IDs, pending Promise maps,
or `client.complete` export. `init` and `handle-action` are async exports as well.
Host tools receive an instance AbortSignal. Reload/unmount rejects pending work,
even when a handler ignores cancellation, and suppresses stale state updates.
There are no automatic retries or global callback queues.

State access covers top-level fields and `$variables`. Values cross WIT as JSON;
an absent value differs from JSON null. DOM construction, browser event objects,
render hooks, and manual rerender are not guest capabilities.

## Building and extending

### Browser graphics and media

The host includes standalone typed WIT imports for Canvas 2D, WebGL2, WebGPU,
Web Audio, video/WebCodecs and animation timing. They need no Druid platform or
JSON tools. Import individual interfaces in the guest world. Each API has its own WIT file under
`packages/client/wit/`. Register the shared `browserComponents` from
`@druid-ui/host` in your OpenUI library: `[...browserComponents, ...yourComponents]`.
This supplies Canvas, Video, Keyboard and Pointer schemas, rendering and authoring guidance
without redefining them in every app. The React surfaces remain available directly.
The host manages their instance-local resources and cleanup.

For keyboard input, register `BrowserKeyboard` in your library and wrap the
interactive content with an instance-local `id` and explicit `codes` (e.g.
`["Space", "ArrowLeft"]`). The guest exports `keyboard.handle-event` from
`keyboard.wit`. Declare `export druid:openui/keyboard;` in the guest world. Events are typed key-down,
key-up and focus-loss records with physical code, logical key, modifiers, repeat
and timestamp. They call the guest directly, without JSON or frame polling.
Only the focused region receives keys. Native controls/editable fields are left
alone, and modified browser shortcuts are not cancelled. Regions are inert in
isolated previews or guests without the keyboard export.

For mouse/pen/touch input, compose `Pointer("scene", ["move", "down", "up", "wheel"], [Canvas("scene", 640, 400)])`.
Guests export `pointer.handle-event` from `pointer.wit`.
The host also exports `BrowserPointer` for React composition. Coordinates/dimensions
are region-relative CSS pixels: map `x * backingWidth / width` into a canvas.
Button bitmasks, pressure, device, modifiers, movement and normalized wheel deltas
are typed WIT fields, not JSON actions. Moves coalesce once per pointer per frame;
down/up/click/wheel are immediate. Dragging captures the pointer beyond the region.
Cancel/blur always release held state. Native controls and unregistered events are
untouched; modified wheel gestures retain browser defaults. Set the optional
`preventContextMenu` functional prop only when right-click belongs to the UI.
Active regions disable touch panning; previews and guests without this export are
inert. Pointer lock/global listeners are intentionally not provided.

Use `Viewport(surface, children)` with `Overlay("top" | "bottom" | "center", children, interactive?)`
for accessible controls inside a drawing surface. For example,
`Viewport(Canvas("world", 960, 640), [Overlay("top", [TextContent("HP 100")], false)])`
keeps a click-through HUD within the canvas bounds. Center panels are bounded and
scrollable; ordinary buttons and inputs stay native, not painted into the GPU.
Register your own content/control components alongside `browserComponents`.

Custom typed imports may use `additionalImports={(signal) => imports}`. The
factory runs once per guest and receives its lifetime signal; use it to release
resources and pending operations on unmount, replacement or failed loading.
Ordinary import maps are still supported. Reserved SDK imports cannot be replaced.

The browser world's `druid:openui/http.request(options)` supports methods, headers
and optional binary request bodies, returning status, CORS-visible headers and a
`list<u8>` response directly into WASM without JSON/base64 or `callTool`.
Declare `import druid:openui/http;`. In Rust, for example:

```rust
let response = http::request(http::RequestOptions {
    url: "https://assets.example/characters.tar".into(),
    method: "GET".into(), headers: vec![], body: None,
}).await?;
let bytes = response.body;
```

Both typed HTTP and JSON host tools can use the exported `requestHttp` implementation.
It uses browser HTTP/CORS, omits credentials, rejects non-success statuses and cancels
with the guest. GET/HEAD ignore bodies. Every request requires confirmation,
including retries; denial sends no request and approval is never remembered.
Supply `confirmHttpRequest={(url) => showYourConfirmationModal(url)}` to
`OpenUIHost`/`WasmRoot` (or the loader option) to use an asynchronous application
modal. Reject that promise on denial; resolving approves the request. Druid's
public and private hosts supply their existing confirmation modal. Standalone
hosts default to native browser confirmation. Package loading remains separate:
fetching the host's self-contained WASM artifact does not trigger this guest-request prompt.
Serve assets with
appropriate CORS headers; a single uncompressed GLB/tar can avoid runtime ZIP
decompression. WebGL matrix uniforms also accept mat4 arrays for GPU skinning.

Rendering uses batches and binary lists, with persistent GPU resources. Audio
DSP uses a dedicated WASM AudioWorklet. This is a focused interface, not a full
Web API mirror or a zero-copy guarantee. See the [browser API example](examples/browser-apis/README.md)
for supported operations, Rust code, browser checks and performance limits.

[Cycling Lab](examples/cycling/README.md) shows how a Rust guest uses the
optional `druid:browser/bluetooth` interface to discover BLE devices, read and
write GATT characteristics and subscribe to notifications. The host provides
the consent dialog. Try the simulator without hardware.

### Rust guests without Node/npm

Rust-only builds need Cargo, the WASM target and the native
[wasm-tools CLI](https://github.com/bytecodealliance/wasm-tools). They do not need
Node, npm or installed Druid npm packages:

```sh
rustup target add wasm32-unknown-unknown
cargo install --locked wasm-tools --version 1.262.0
# From this SDK checkout, for example:
./packages/client/build-rust.sh examples/starter-component/guest/Cargo.toml dist \
  --wit=examples/starter-component/world.wit --name=index --document=examples/starter-component/src/view.openui
```

Scaffolded standalone projects include the build script, the guest world, and SDK interface definitions in `deps/`.
Run `./build.sh guest/Cargo.toml dist --name=index --document=src/view.openui`.
The script supplies `DRUID_WIT_PATH`, compiles a locked release cdylib, wraps the
core module as a component, and verifies the Druid client export before replacing
outputs. Pass `--wit` to select a different guest root.
A standard Rust container is sufficient; no combined Node/Rust image is needed.
Append `--watch` to rebuild when Rust, Cargo, WIT or the document changes, keeping
the last output on a build failure. The builder does not run a browser host or publish.

### C and Zig guests

`@druid-ui/build` also accepts one C source entry (plus local headers) or one
Zig root (plus local Zig imports). Both implement Druid's native async lifecycle
and await host calls through generated C WIT bindings.

Install `wit-bindgen 0.63.0` on PATH and WASI SDK 34; set `WASI_SDK_PATH` to the
SDK installation directory. Zig guests additionally require Zig 0.17.1 on PATH.
These versions are checked by the builder. No compiler is downloaded at runtime.

```sh
cargo install --locked wit-bindgen-cli --version 0.63.0
# Download WASI SDK 34 and, for Zig guests, Zig 0.17.1 separately.
export WASI_SDK_PATH=/path/to/wasi-sdk

druid-ui-build guest/main.c dist --language=c --name=index
druid-ui-build guest/main.zig dist --language=zig --name=index
```

The same options work in Vite:

```ts
druidUI({
  entry: "guest/main.zig", // Or main.c with language: "c"
  language: "zig",
  name: "index",
});
```

The builder generates `druid.h`, C glue and component metadata for the selected
world in staging. C includes `druid.h`; Zig imports the translated declarations
with `@import("druid")`. C uses WASI SDK Clang; Zig emits an object that Clang
links with the generated glue and SDK libc. All languages build the guest-owned world.
`druid-ui-gen-types` continues to generate TypeScript declarations only.

Exports use the generated async callback ABI: keep task state in Druid's task-local
context, await host subtasks with waitable sets, and release strings, task state,
subtasks and sets on completion. See the runnable [C](examples/c-client/README.md)
and [Zig](examples/zig-client/README.md) examples for complete implementations,
custom WIT imports, state access, and failed host calls. Native paths, sockets and processes remain unavailable. Scoped browser storage uses WASI filesystem preopens. Custom native build projects and external native libraries
are not supported by these source-entry builders.

Vite and CLI watch C headers, Zig modules, WIT and document dependencies, rebuilding
and reloading after success. Failed builds keep the previous outputs. Generated
staging directories, compiler caches and output files are ignored. Zig's global
cache defaults to `<outDir>/.druid-cache/zig`; `ZIG_GLOBAL_CACHE_DIR` can override it.

Run `DRUID_TEST_NATIVE=1 npm test -- packages/build/src/native.test.ts` with the
native tools installed for real JCO/JSPI execution and CLI watch checks. The CI
native job installs pinned tools and runs both examples. `npm run build:examples`
builds all examples; append `-- --exclude-native` to omit C/Zig when their tools
are unavailable.

### Optional Node/Vite integration

Use `druid-ui-build guest/Cargo.toml dist --rust --name=index`, or
`druidUI({ entry: "guest/Cargo.toml", language: "rust", name: "index" })`
from `@druid-ui/build/vite`. Stable Rust/Cargo and the
`wasm32-unknown-unknown` target are required. Rust builds are locked and use
`wit-bindgen` for bindings; the build tool wraps the core module as a component.
For TypeScript, use `druid-ui-build src/index.ts dist` and
`druid-ui-gen-types generated` as before.
The plugin uses real WASM in development, rebuilds guest/WIT dependencies, and
retains the last artifact when a build fails. Build staging stays in the output
directory. The plugin also configures JCO's browser asset handling.

TypeScript guests are compiled with QuickJS (`componentize-qjs` 0.5.0); browser bindings use
JCO's standalone transpiler (`@bytecodealliance/jco-transpile` 0.20.0).
ComponentizeJS/StarlingMonkey is not part of the build. Versions are pinned;
rerun packed-package, real WASM, and browser checks when upgrading.

Native async requires WebAssembly JSPI (`WebAssembly.Suspending` and
`WebAssembly.promising`). Use Node.js 24+ for development/tests and a JSPI-capable
browser; unsupported engines show an explicit error. There is no synchronous
fallback. OpenUI documents without WASM do not need JSPI.

Bind custom typed imports through `additionalImports`. Reserved host/state and built-in browser imports
cannot be overridden. See [custom-wit](examples/custom-wit).

`fetchResource` customizes document/WASM downloads (for example, authenticated
fetch). `reloadKey` explicitly reloads an unchanged URL. Tool/callback changes
do not reload the guest; changes to additional imports or download policy take
effect on the next reload. `onRuntimeError` reports runtime failures.

## Safety and migration

Only register capabilities the guest may use. Authentication, path validation,
deployment scope, command approval, and HTTP confirmation belong in the trusted
host handlers. Custom imports must follow the same policy. Mark asynchronous
custom WIT functions `async`; only those imports may return JavaScript Promises.

This is the breaking v4 SDK. Old renderer packages and raw JavaScript mode are
not supported. Existing applications must remain pinned to their previous SDK
until their documents, guest behavior, asset delivery, and host tools are migrated.
This repository change does not migrate or deploy those applications.

Verification: `npm run build:examples`, `npm run verify:packages`, and with the
starter running `npm run test:assets --workspace=druid-openui-starter`.
`npm run test:rust` compiles and executes the Rust starters and the dedicated Rust example.

Refresh the bundled host catalog from the platform's generated artifact with
`node scripts/update-reference.mjs /path/to/public/llm/components.md`.
Run the script without arguments to regenerate browser-apis.md from client WIT.
After regeneration check the diff and run `npm run build:templates`. The platform host
supplies druid:browser/websocket. The SDK ships the interface in deps/druid-browser.

### Browser contracts

The SDK projects a subset of [WHATWG WebSocket](https://websockets.spec.whatwg.org/)
into Druid WIT. Hosts opt in with `createWebSocketImports(signal, confirm)`.
Reject the confirmation promise to deny access. The asynchronous factory
waits for open. Use the returned web-socket resource for protocol, url,
ready-state, buffered-amount, send, receive and close. Receive delivers one
message or close event. Drop releases the socket even after a pending read.
Text and bytes are supported. Each receive queue holds up to 256 events and
4 MiB. A 4 MiB send backlog rejects additional output.

Run `node scripts/web-standards.mjs --write` and `node scripts/update-reference.mjs`
after updating the pinned W3C WebRef snapshot. CI verifies the generated
declarations and selected browser members. Consent, pull events and async
worker calls are SDK adaptations. These interfaces use Druid package names.

After building the SDK and templates, run `node scripts/verify-dev-recovery.mjs` to exercise two generated game projects and recovery from an initial Rust compiler error.

For large binaries, import `wasi:filesystem/preopens@0.2.8` and
`wasi:filesystem/types@0.2.8`. Look up `/cache` and handle missing or evicted
files as cache misses. See [browser filesystem limits](docs/canvas-runtime.md#browser-filesystem).

Small saves use the WASI KeyValue draft `wasi:keyvalue/store@0.2.0-draft2`.
Call `open("default")` and handle typed errors. Missing scope returns
`access-denied`, unknown names return `no-such-store`, and unavailable
IndexedDB returns `other`. Handle later I/O failures too, since opening a
bucket cannot guarantee persistence.

Microphone capture requires HTTPS or localhost, foreground confirmation,
browser device permission and an AudioWorklet-compatible script policy.
Start on user input and expose mute and stop. A hidden document or ended
track stops capture. Read mono PCM blocks and pass their sampleRate and
samples to audio.create-buffer and audio.write-channel for playback.
See examples/microphone.mjs for a WSS sender. Agree on sample rate with
the receiver before playback. No audio is sent by the SDK automatically.

### Media capture

The [Media Capture and Streams](https://www.w3.org/TR/mediacapture-streams/)
subset exposes enumerate-devices and get-user-media. Set audio and/or video
to a constraint record, optionally with an exact device-id. An absent input
is disabled. Camera capture uses this same API independently of WebRTC.

Streams and tracks are owned resources. Dropping the last local owner stops
the source. Stop explicitly to end capture for all references. Use set-enabled
for user mute. The muted getter reports the browser source state. Poll for
mute, unmute and ended events. The SDK-specific audio-capture.open borrows
a live audio track and returns a bounded PCM reader backed by AudioWorklet.
Drop the reader and release the stream and tracks when finished.

### Peer connections

The [W3C WebRTC](https://www.w3.org/TR/webrtc/) subset maps peer connections,
RTP senders and data channels to owned resources. Confirm peer access with
create-peer-connection. Borrow a live media-stream-track for add-track and
keep the capture source alive. Closing a peer leaves local hardware under
the caller's control. Use remove-track to detach a sender.

An offer or answer has a type and SDP. Explicitly set the local description
and deliver it to the other peer through your own signaling channel. Set its
remote description before forwarding queued ICE candidates. An absent
candidate marks end of gathering. Poll each peer for track, data-channel,
negotiation, state and ICE events. Poll each channel for messages and state
events. Channel payloads may be text or bytes, up to 64 KiB per message.
Queues hold 64 events and the send backlog is capped at 4 MiB. Drop owned
resources when finished. No signaling service or relay configuration is supplied.

Run `node scripts/verify-browser-resources.mjs`, `node scripts/verify-media.mjs`
and `node scripts/verify-webrtc.mjs` after building the SDK. These exercise
a Rust guest with direct and RPC bindings, simulated capture, WSS and local
peer negotiation in Chromium. Real devices and cross-browser operation need
separate testing.

See [WASI WebGPU on Druid](docs/wasi-webgpu.md) for the upstream graphics interface, the canvas bridge and the Rust browser test.
