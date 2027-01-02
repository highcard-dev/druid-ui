# Sunwake · Bevy game starter

Run a playable 3D race, then replace its systems with your own 2D or 3D game.
Druid provides rendering, input and a single canvas. Bevy runs inside the
WebAssembly component.

## Run locally

Use Node 24+, Rust 1.100.1, Bash and Chrome with WebGPU and JSPI support.

```sh
rustup target add wasm32-unknown-unknown
cargo install --locked wasm-tools --version 1.262.0
npm install
npm run dev
```

Open the printed URL. The first build compiles Bevy and can take several
minutes. Click or tap to launch. Steer with A/D, the arrow keys or the two
halves of the screen. P pauses and R restarts. Add `?main` to test the
main thread instead of the default worker.

## Build your game

- Register Bevy systems in [game/src/lib.rs](game/src/lib.rs). Replace
  [race.rs](game/src/race.rs) for rules and [scenery.rs](game/src/scenery.rs)
  for scene setup. Keep the Druid game entry point.
- Run `npm run game` after Rust edits, then reload the same URL. Keep
  `/game.wasm` stable. [package-assets.mjs](package-assets.mjs) copies the font and license into the public directory.
- Use `npm run build` then `npm run verify` for a release build and browser
  checks. The checks exercise both execution modes, keyboard and touch,
  resizing, a crash, replay and the finish. Update verify.mjs as the game
  changes. Use `npm run preview` to inspect the built site.
- The component is `game/target/public/game.wasm`. The assembled site is
  `game/target/site/`. Publish with `--bundle-root game/target/public`,
  `ui.wasm: game.wasm` and `ui.assets: [hud.ttf, FiraMono-LICENSE]` in scroll.yaml.
  Load files by their bundle-relative paths using Bevy AssetServer.
  Confirm the publishing host supports the WASI WebGPU imports, package
  assets and an artifact of this size. Local settings cannot raise remote
  limits. Check [Druid’s game guide](https://druid.gg/llm/games.md).

The bundled SDK includes [bevy-druid](sdk/bevy-druid), the [wgpu
backend](sdk/bevy-druid/src/backend) and [WIT interfaces](sdk/client/wit). Keep the
local Cargo patches for the Druid clock and task executor. The guest uses
stock Bevy without guest JavaScript, an iframe or an engine fork.
