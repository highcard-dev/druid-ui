# Reaction lab

A small reaction game contrasting UTC wall time, monotonic elapsed time, presentation frames, cancellable timers, Web Crypto and an explicit seeded PRNG.

![Reaction lab running as real WASM](docs/preview.png)

## Run

From the repository root, install Node.js 24+, npm, stable Rust and the WASM target:

```sh
rustup target add wasm32-unknown-unknown
npm ci
npm run build
npm run dev --workspace=druid-clocks-randomness-example
```

Open the URL printed by Vite. For a production build:

```sh
npm run build --workspace=druid-clocks-randomness-example
npm run preview --workspace=druid-clocks-randomness-example
```

Serve the output over HTTP(S); do not open index.html through file://. Vite uses a relative base, so production assets also work below a URL prefix.

## Controls

Tap a target or press Space. D switches secure targets / seeded replay, C cancels and drops the timer, and R rearms it.

## How it works

A one-second monotonic subscription moves the target. Rendering stays on next-frame. Secure WASI randomness always comes from Web Crypto; seeded replay uses a separate deterministic xorshift generator in the guest.

The source guest declares its interfaces in **world.wit**. Relevant imports: **wasi:clocks@0.2.8; wasi:io/poll@0.2.8; wasi:random@0.2.8**, plus the existing drawing, animation and input interfaces. All four focused examples share example-only rendering and rules in ../game-support; each builds a separate WASM artifact. None mounts an OpenUI renderer. Editing shared Rust modules triggers the normal Vite rebuild and browser reload.

Clocks/randomness are WASI Phase 3 proposals; key-value storage is a Phase 2 draft. Fullscreen and gamepad use Druid WIT over browser APIs. Exact definitions and upstream licenses ship with @druid-ui/client.

The default runtime executes the guest in a dedicated worker. Rendering uses OffscreenCanvas, and disposal releases the instance's input, timers and browser resources. See [the runtime guide](../../docs/canvas-runtime.md) for budgets and the explicit trusted compatibility backend.

## Browser support and failures

Use a browser with WebAssembly JSPI and OffscreenCanvas. The host reports missing prerequisites rather than changing execution mode. Browser capabilities remain subject to their own availability and activation rules.

Saves stay on this device and origin; there is no cloud/account adapter. IndexedDB denial, browser quota or site-data deletion can prevent or remove a save. Errors stay visible in the guest; a successful in-memory action is not reported as a durable save.

## Verify and troubleshoot

Watch UTC and elapsed milliseconds, hit targets, cancel and rearm the timer. Toggle seeded replay off and on to repeat the same target sequence. Closing the guest disposes its timer resources.

```sh
npm run test:games
npm run test:game:browser
```

The browser suite executes built artifacts. Build examples first, or run npm run build:examples -- --exclude-native. It checks real WASM behavior and captures README images when invoked with --screenshots. Set CHROME_PATH if using a separately installed JSPI-capable Chrome.

For a document-free build without Node/npm, install wasm-tools 1.262.0 and run from the repository root:

```sh
./packages/client/build-rust.sh examples/clocks-randomness/guest/Cargo.toml .verification/clocks-randomness --name=game
```

Keep Cargo.lock and the selected world together. Native C/Zig toolchains are not required to run this Rust example.
