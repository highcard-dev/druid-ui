# Sunwake • Bevy on Druid

Steer a boat through 18 gates. Click or tap to launch, then use the left and
right halves of the screen or A/D and the arrow keys. Space starts or pauses,
P pauses and R restarts. On touch, tap the upper right to pause.

## Run locally

Use a WebGPU and JSPI capable browser. The tested toolchain is Chrome on
macOS, stable Rust 1.100.1, wasm-tools 1.262.0 and the repository's npm
dependencies. From the repository root run

```sh
npm ci
npm run build
rustup target add wasm32-unknown-unknown
cargo install --locked wasm-tools --version 1.262.0
cd examples/bevy
npm run build
npm run verify
npm run preview
```

Open the printed localhost URL. The default uses a worker with OffscreenCanvas.
Append `?main` for the main thread. The Vite configuration sends COOP and
COEP headers. The first release build compiles Bevy and can take several
minutes. Use `npm run dev` for the development server and rerun `npm run game`
after editing Rust.

## What runs where

- The React page mounts one DruidUIHost. It fetches one guest artifact,
  `game/target/public/game.wasm`. The host supplies its normal JavaScript
  component bindings and WebGPU implementation. The game ships no JavaScript.
- The guest runs crates.io Bevy 0.20.1 including RenderPlugin, its render
  graph, PBR, core pipeline, text and UI. See [the game](game/src/lib.rs) for
  the app configurator. The scene uses procedural geometry and the bundled font.
- [bevy-druid](../../packages/bevy-druid) drives the app from Druid frames,
  owns the window handle, translates input and viewport changes, and supplies
  a WebGPU device to Bevy. Cargo replaces two platform dependencies, web-time
  and web-task, for the clock and single-threaded executor. Keep those patches
  at the Cargo workspace root when reusing the example.
- [druid-wgpu-wasi](../../packages/wgpu-wasi) implements wgpu 30's custom
  backend over the pinned WASI WebGPU proposal. Druid supplies the canvas ID.
  A GPU texture holds the frame across browser turns and presentation uses one
  GPU copy. There is no CPU pixel readback in the rendering path.

## What the checks prove

The build uses wasm32-unknown-unknown as the core code generation target.
wit-bindgen and wasm-tools turn that core into a component. The build validates
it and compares its actual root world with [expected-world.txt](expected-world.txt).
The two WIT worlds select existing interfaces. No Bevy-specific host API is
required. See [the proposal integration](../../docs/wasi-webgpu.md).

The browser test checks pixels for the course, HUD and boat, then plays through
keyboard input, a portrait resize, touch, a crash, mouse replay and the finish
in both modes. It checks the guest request and rejects iframes or runtime errors.
Screenshots are saved under game/target. For smaller checks run

```sh
node ../../packages/bevy-druid/test-link.mjs
rustc --edition 2024 --test game/src/race.rs -o game/target/test-race
game/target/test-race
```

## Boundaries

This is a renderer integration for a single surface. The example raises its
artifact allowance to 64 MiB and its resource limit to 8192. Production hosts
need to set suitable budgets. The WebGPU proposal is experimental and the
example has no WebGL fallback. Browser touch emulation does not establish
physical device performance.

Stock wasm32 dependencies still compile browser-specific code. The build-time
[link step](../../packages/bevy-druid/link.mjs) turns a reviewed terminal
group of wasm-bindgen function imports into typed local traps. It rejects
unreviewed symbols and incompatible layouts. A trap reports its index in
`game/target/core.wasm.traps.json`. Browser HTTP asset loading, clipboard
access and other browser-dependent features require platform implementations
before use. Keep assets embedded or procedural. Review the symbol list and
rerun both browser modes after dependency or Rust toolchain changes.
