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

Read reference/components.md for the intended host before authoring a view.
Local React registrations can differ. Use reference/browser-apis.md and the
bundled deps/ for exact WIT signatures. For hosted sockets declare
`import druid:browser/websocket;` in world.wit. A local host must supply the
bridge and obtain permission. Use WSS on HTTPS. Never embed owner credentials.
Fill the available viewport on both axes and respond to live resize and DPR changes.
