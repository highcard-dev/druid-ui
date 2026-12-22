# Sunwake

Race a twin-jet boat through 18 gates in Coral Bay. Each consecutive gold ring
increases the multiplier up to 5×. Hitting a red reef costs one of three hull
points. Your best score lasts until you close or reload the page.

| Action | Keyboard | Touch or mouse |
| --- | --- | --- |
| Start or replay | Space or Enter | Tap the water |
| Move one lane | ← and → or A and D | Tap the left or right side |
| Pause | P or Space | Tap II at top right |
| Resume | P or Space | Tap anywhere |
| Restart immediately | R | |

## Run from the repository root

Use the repository's Node toolchain, stable Rust and a browser with WebGL 2 or WebGPU.
The first Rust release build can take several minutes. The CLI version must match
the wasm-bindgen version in game/Cargo.lock. Set WASM_BINDGEN to use a local binary.

```sh
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.130 --locked
npm ci
npm run build
npm run build -w druid-bevy-example
npm run preview -w druid-bevy-example
```

Open the loopback address printed by Vite. For development, run
`npm run dev -w druid-bevy-example`. After editing Rust, rerun
`npm run game -w druid-bevy-example` and refresh the page.
The game directory is an ordinary Cargo project with only Bevy as a direct
dependency. The 3D scene, geometry, material colors, HUD, input, collision rules
and scoring live in Rust. It generates assets locally and needs no server state.

## Compare WebGPU and WebGL 2

Open the preview URL with `?backend=webgpu` for WebGPU, or use the base
URL for WebGL 2. On larger screens the button above the title switches
renderers and restarts the game. WebGPU requires a secure context such as
localhost or HTTPS and an available GPU adapter.

The build runs Cargo twice on the same game. The second pass adds
`--features bevy/webgpu` and places its generated pair in `pkg/webgpu/`.
Only the selected pair is downloaded. The host, sandbox, scene, input and
simulation stay the same. If WebGPU fails, the page offers a WebGL link.
The renderer label identifies the requested build. The verification script
checks the actual canvas context after the first frame.

The solid-color meshes omit texture coordinates in both builds. This keeps
Bevy's standard material shader from compiling an unused texture branch
that failed WebGPU validation in Playwright WebKit. If you add textured
materials, retest that browser before shipping.

## Host contract

```tsx
<DruidUIHost
  wasmUrl="./pkg/sunwake_bg.wasm"
  webModuleUrl="./pkg/sunwake.js"
  webModuleAutoFocus
  canvasRuntime={{ limits: { maxArtifactBytes: 80 * 1024 * 1024 } }}
/>
```

Give the container a definite width and height. The host supplies two trusted
URLs. Cargo targets wasm32-unknown-unknown and wasm-bindgen generates a
self-contained ES module with --target web. The host calls its default export
with `{module_or_path: bytes}`. There are no engine patches, custom Wasm imports
from Druid, edits to generated code or per-frame React calls. Bevy uses its
normal browser event loop and WebGL 2 or WebGPU through wgpu.

This format needs both files. It is separate from the WASI component lifecycle,
and a component-only upload endpoint cannot load this build. The generated JS
runs inside an opaque-origin sandbox with scripts enabled. Only select modules
you trust. The frame has no Druid tool connection, account APIs or persistent
origin storage. The frame policy blocks network asset fetches and workers.
Bundle external imports and embed required assets before use. The embedding
page's CSP must also permit the bootstrap, blob module and Wasm compilation.

The host downloads without credentials or redirects. The default combined
limit is 64 MiB with an 8 MiB JS cap. This example allows 80 MiB for toolchain
variation. These are download limits, not runtime CPU or memory quotas.
Use webModuleAutoFocus for a dedicated game view. The browser may still require
a click. Setting canvasRuntime.active to false disposes the frame. Changing
reloadKey starts a new instance. Ready signals module initialization, which
can precede the first rendered frame.

## Verify

```sh
rustc --edition 2024 --test examples/bevy/game/src/race.rs -o examples/bevy/game/target/test-race
examples/bevy/game/target/test-race
npm run verify -w druid-bevy-example
npm run verify:webgpu -w druid-bevy-example
```

After building, the browser test starts its own preview server and launches
Chrome via Playwright. It checks rendered pixels, keyboard and touch steering,
portrait resize, crash, replay, finish, sandbox origin and failed asset cleanup.
Set CHROME_CHANNEL to choose another installed Chromium channel.
For WebKit, install the Playwright browser with `npx playwright install webkit`
and run `BROWSER=webkit npm run verify -w druid-bevy-example`.

To check another project independently, build its own web export and change
only the two host URLs. For example, copy the Cargo project to a temporary
directory without its target folder and replace src/main.rs there with
Bevy 0.20.1's unchanged examples/3d/3d_scene.rs. Build the copy with the same
Rust target and wasm-bindgen flags in build-game.mjs. Serve its two generated
files alongside Sunwake and point the host at the new pair. Expect a blue cube
casting a shadow on a circular base. The racing controls and pixel assertions
are specific to Sunwake and do not apply to the cube.
