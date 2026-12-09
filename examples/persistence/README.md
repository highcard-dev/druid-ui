# Local save puzzle

A sixteen-tile Lights Out puzzle. Toggle a tile and its neighbours, switch theme, then reload to restore the exact device-local checkpoint.

![Local save puzzle running as real WASM](docs/preview.png)

## Run

From the repository root, install Node.js 24+, npm, stable Rust and the WASM target:

```sh
rustup target add wasm32-unknown-unknown
npm ci
npm run build
npm run dev --workspace=druid-persistence-example
```

Open the URL printed by Vite. For a production build:

```sh
npm run build --workspace=druid-persistence-example
npm run preview --workspace=druid-persistence-example
```

Serve the output over HTTP(S); do not open index.html through file://. Vite uses a relative base, so production assets also work below a URL prefix.

## Controls

Tap a tile, or move the cursor with arrows and press Space. M changes theme; R resets the puzzle and settings.

## How it works

The guest writes a versioned PUZ1 payload after changes. It upgrades legacy PUZ0 saves and commits the migrated format before reporting success. The host supplies example:persistence:v1; only its default bucket is available. Writes are confirmed after IndexedDB commit.

The source guest declares its interfaces in **world.wit**. Relevant imports: **wasi:keyvalue/store@0.2.0-draft2**, plus the existing drawing, animation and input interfaces. All four focused examples share example-only rendering and rules in ../game-support; each builds a separate WASM artifact. None mounts an OpenUI renderer. Editing shared Rust modules triggers the normal Vite rebuild and browser reload.

Clocks/randomness are WASI Phase 3 proposals; key-value storage is a Phase 2 draft. Fullscreen and gamepad use Druid WIT over browser APIs. Exact definitions and upstream licenses ship with @druid-ui/client.

The default runtime executes the guest in a dedicated worker. Rendering uses OffscreenCanvas, and disposal releases the instance's input, timers and browser resources. See [the runtime guide](../../docs/canvas-runtime.md) for budgets and the explicit trusted compatibility backend.

## Browser support and failures

Use a browser with WebAssembly JSPI and OffscreenCanvas. The host reports missing prerequisites rather than changing execution mode. Browser capabilities remain subject to their own availability and activation rules.

Saves stay on this device and origin; there is no cloud/account adapter. IndexedDB denial, browser quota or site-data deletion can prevent or remove a save. Errors stay visible in the guest; a successful in-memory action is not reported as a durable save.

## Verify and troubleshoot

Play two moves, wait for “Save committed”, and reload. Open ?deny-storage to exercise an explicit denied-save path; the puzzle stays playable and shows the error.

```sh
npm run test:games
npm run test:game:browser
```

The browser suite executes built artifacts. Build examples first, or run npm run build:examples -- --exclude-native. It checks real WASM behavior and captures README images when invoked with --screenshots. Set CHROME_PATH if using a separately installed JSPI-capable Chrome.

For a document-free build without Node/npm, install wasm-tools 1.262.0 and run from the repository root:

```sh
./packages/client/build-rust.sh examples/persistence/guest/Cargo.toml .verification/persistence --name=game
```

Keep Cargo.lock and the selected world together. Native C/Zig toolchains are not required to run this Rust example.
