# Druid OpenUI project

Prefer Rust for guest behavior in `guest/src/lib.rs`; React/TypeScript remains
the trusted rendering host. Views are authored in `.openui` documents and embedded in the final `.wasm` artifact.

- Rust implements the generated client trait. Await `host::call` for named host
  tools, and use `state` imports for JSON values. Declare imports and lifecycle exports in `world.wit`. The builder passes the assembled package through `DRUID_WIT_PATH`.
- The host registers named tools with `WasmRoot` or `OpenUIHost`. Keep credentials,
  authorization, confirmations, and deployment scope in those trusted handlers.
- Write JSON-compatible state through the guest context; OpenUI updates the view.
- Keep React/browser code in the host. The guest's only capabilities are its WIT
  imports. Both development and production execute real WASM.
- Bind custom imports through `additionalImports`;
  asynchronous custom functions must be `async func` in WIT.
- When `build.sh` is present, use `./build.sh guest/Cargo.toml dist --name=index --document=src/view.openui`;
  append `--watch` for rebuilds. Install stable Rust,
  the `wasm32-unknown-unknown` target and `wasm-tools` 1.262.0. Keep Cargo.lock.
  This path requires no Node/npm. Node 24+ is needed only for the optional npm
  tooling and browser host; the browser must support JSPI.
- After changes, build and exercise the browser flow, including a failed tool
  call. Preserve guest cancellation and host confirmation policies.

- Build with `--document=<source.openui>` to produce a self-contained WASM UI.
  Publish and watch only the `.wasm` output; separate `.openui` outputs are unsupported.

- **Browser-only WASM preview** follows the [Druid app guide](https://druid.gg/llm.txt) when the guest uses Druid’s built-in host capabilities. Verify a rebuild at the same WASM URL.

When editing .openui, identify the host and read the first 12 lines of reference/components.md. Look up only the groups and host additions you use. Check reference/examples/ for patterns and individual WIT files for guest calls. Verify layout and actions in preview.
Local React registrations can differ. Use reference/browser-apis.md and the
bundled deps/ for exact WIT signatures. For hosted sockets declare
`import druid:browser/websocket;` in world.wit. A local host must supply the
bridge and obtain permission. Use WSS on HTTPS. Never embed owner credentials.
For Bluetooth GATT declare `import druid:browser/bluetooth;` and supply
`createBluetoothImports` per guest. Require an explicit chooser click and
request only the service UUIDs and write access the device needs.
For opt-in reconnection, set a trusted per-user and per-app rememberScope,
offer choose(true) only with explicit consent and provide a forget action.
Use get-devices for existing permissions and handle unavailable devices.
Fill the available viewport on both axes and respond to live resize and DPR changes.

Use npm run dev -- --port 5180 to choose a port. A failed Rust compile
should recover after saving the corrected source. Verify Rust, Cargo and
the wasm32-unknown-unknown standard library before debugging browser imports.

For saves call open("default") on wasi:keyvalue/store@0.2.0-draft2.
Handle access-denied, no-such-store and other, including errors on subsequent I/O. A trusted host assigns storageId. Checkpoint small values
during play and in game-session.suspend (500 ms budget). Restore in init.
Ordinary resize must preserve state. Do not rely on unload to finish writing.
For editable text use OpenUI Input or Textarea with state bindings so the host
handles composition, selection and mobile keyboards. Draw committed text on
the canvas. Raw key events cannot reconstruct IME composition.
Use begin-path, circle or arc in radians, then fill or stroke. Set text-align
before fill-text and measure-text with the same font for wrapping.

Use the packaged browser reference for exact WIT signatures. Request audio
or video with media-devices.get-user-media after a user action. Release
streams, tracks and audio-capture readers when finished. Use set-enabled
for mute and stop to end a track. A WebSocket connection is an owned
resource. Await its methods and stop reading on a close event. WebRTC uses
typed descriptions and candidates. The application supplies signaling.

## Programmatic access

Share validation and state changes between UI handlers and typed asynchronous
WIT exports. Return useful state after actions and update the visible App.
Document how to operate the App in DOCUMENTATION.md. Include it in ui.assets
at the bundle root. Keep developer instructions in AGENTS.md.
