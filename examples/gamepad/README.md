# Orbit Arena

A compact twin-stick arcade game: shoot the orbiting drones, avoid collisions, and keep three hull points. Each cleared formation respawns.

![Orbit Arena running as real WASM](docs/preview.png)

## Run

From the repository root, install Node.js 24+, npm, stable Rust and the WASM target:

```sh
rustup target add wasm32-unknown-unknown
npm ci
npm run build
npm run dev --workspace=druid-gamepad-example
```

Open the URL printed by Vite. For a production build:

```sh
npm run build --workspace=druid-gamepad-example
npm run preview --workspace=druid-gamepad-example
```

Serve the output over HTTP(S); do not open index.html through file://. Vite uses a relative base, so production assets also work below a URL prefix.

## Controls

The arena fills the allocated canvas in portrait and landscape. HUD text and
pause/restart touch targets keep their CSS-pixel sizes; the play area adapts
without changing saved simulation coordinates. Drag inside the play area on a
touchscreen to move and fire automatically. The feed's floating knob retains its
own gestures outside those game controls.

Focus the canvas. Left stick moves, right stick aims and fires; A also fires. Keyboard: WASD/arrows move, mouse aims, Space fires, P pauses, R restarts. Touch-drag moves and fires upward.

## How it works

Controller snapshots are sampled on the host and delivered to the focused worker. A 0.15 deadzone removes drift. Versioned ARN1 checkpoints preserve simulation, bullets and best score; keyboard/touch require no controller.

The source guest selects **druid-game**. Relevant imports: **druid:openui/gamepad; wasi:keyvalue/store@0.2.0-draft2**, plus the existing drawing, animation and input interfaces. All four focused examples share example-only rendering and rules in ../game-support; each builds a separate WASM artifact. None mounts an OpenUI renderer. Editing shared Rust modules triggers the normal Vite rebuild and browser reload.

Clocks/randomness are WASI Phase 3 proposals; key-value storage is a Phase 2 draft. Fullscreen and gamepad use Druid WIT over browser APIs. Exact definitions and upstream licenses ship with @druid-ui/client.

The default runtime executes the guest in a dedicated worker. Rendering uses OffscreenCanvas, and disposal releases the instance's input, timers and browser resources. See [the runtime guide](../../docs/canvas-runtime.md) for budgets and the explicit trusted compatibility backend.

## Browser support and failures

Use a browser with WebAssembly JSPI and OffscreenCanvas. The host reports missing prerequisites rather than changing execution mode. Browser capabilities remain subject to their own availability and activation rules.

Saves stay on this device and origin; there is no cloud/account adapter. IndexedDB denial, browser quota or site-data deletion can prevent or remove a save. Errors stay visible in the guest; a successful in-memory action is not reported as a durable save.

## Verify and troubleshoot

Connect a controller and press a button if the browser requires activation. Check the controller HUD, move both sticks, then disconnect or focus the header: held controller input must stop. Reload after a checkpoint to resume.

```sh
npm run test:games
npm run test:game:browser
```

The browser suite executes built artifacts. Build examples first, or run npm run build:examples -- --exclude-native. It checks real WASM behavior and captures README images when invoked with --screenshots. Set CHROME_PATH if using a separately installed JSPI-capable Chrome.

For a document-free build without Node/npm, install wasm-tools 1.262.0 and run from the repository root:

```sh
./packages/client/build-rust.sh examples/gamepad/guest/Cargo.toml .verification/gamepad --name=game
```

Keep Cargo.lock and the selected world together. Native C/Zig toolchains are not required to run this Rust example.
