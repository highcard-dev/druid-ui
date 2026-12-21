# Fullscreen canvas

An animated display study that scales and letterboxes a logical canvas while showing live backing dimensions, DPR and fullscreen state.

![Fullscreen canvas running as real WASM](docs/preview.png)

## Run

From the repository root, install Node.js 24+, npm, stable Rust and the WASM target:

```sh
rustup target add wasm32-unknown-unknown
npm ci
npm run build
npm run dev --workspace=druid-fullscreen-example
```

Open the URL printed by Vite. For a production build:

```sh
npm run build --workspace=druid-fullscreen-example
npm run preview --workspace=druid-fullscreen-example
```

Serve the output over HTTP(S); do not open index.html through file://. Vite uses a relative base, so production assets also work below a URL prefix.

## Controls

Use the host Fullscreen / Exit fullscreen button. Escape is the browser exit. F asks through guest WIT and displays an actionable error when activation is unavailable.

## How it works

The React host selects a container containing the header and canvas. Trusted button handlers call the Fullscreen API directly. The guest reads state and receives normal resize metrics.

The source guest declares its interfaces in **world.wit**. Relevant imports: **druid:openui/fullscreen; wasi:clocks/monotonic-clock@0.2.8**, plus the existing drawing, animation and input interfaces. All four focused examples share example-only rendering and rules in ../game-support; each builds a separate WASM artifact. None mounts an OpenUI renderer. Editing shared Rust modules triggers the normal Vite rebuild and browser reload.

Clocks/randomness are WASI Phase 3 proposals; key-value storage is a Phase 2 draft. Fullscreen and gamepad use Druid WIT over browser APIs. Exact definitions and upstream licenses ship with @druid-ui/client.

The default runtime executes the guest in a dedicated worker. Rendering uses OffscreenCanvas, and disposal releases the instance's input, timers and browser resources. See [the runtime guide](../../docs/canvas-runtime.md) for budgets and the explicit trusted compatibility backend.

## Browser support and failures

Use a browser with WebAssembly JSPI and OffscreenCanvas. The host reports missing prerequisites rather than changing execution mode. Browser capabilities remain subject to their own availability and activation rules.

Saves stay on this device and origin; there is no cloud/account adapter. IndexedDB denial, browser quota or site-data deletion can prevent or remove a save. Errors stay visible in the guest; a successful in-memory action is not reported as a durable save.

## Verify and troubleshoot

Enter and exit fullscreen, resize the window, and move between displays with different DPR. Verify the HUD dimensions change and input remains focused correctly. Unsupported browsers omit the host fullscreen button.

```sh
npm run test:games
npm run test:game:browser
```

The browser suite executes built artifacts. Build examples first, or run npm run build:examples -- --exclude-native. It checks real WASM behavior and captures README images when invoked with --screenshots. Set CHROME_PATH if using a separately installed JSPI-capable Chrome.

For a document-free build without Node/npm, install wasm-tools 1.262.0 and run from the repository root:

```sh
./packages/client/build-rust.sh examples/fullscreen/guest/Cargo.toml .verification/fullscreen --name=game
```

Keep Cargo.lock and the selected world together. Native C/Zig toolchains are not required to run this Rust example.

Click the canvas with a mouse to start relative mouse look. Move to change yaw and pitch. Press Escape to return control to the browser or L to toggle the lock from the WASM guest. If the browser denies a worker request, click again.
