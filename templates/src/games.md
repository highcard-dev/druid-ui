# Games with Bevy on Druid

Start new 2D and 3D games with Rust, stock Bevy and Druid’s WASI WebGPU backend. Reuse an existing project’s engine unless the creator asks for a switch.

```sh
druid init my-game --template game --yes
cd my-game
npm install
rustup target add wasm32-unknown-unknown
cargo install --locked wasm-tools --version 1.262.0
npm run dev
```

If the installed CLI lacks init, use `npx --yes @highcard-dev/druid-cli init my-game --template game --yes`. Keep project MCP setup and guest access enabled. Use Node 24+, Rust 1.100.1 and a WebGPU and JSPI capable Chrome browser. Run npm install if installation was skipped. Allow several minutes for the first Rust build.

Read AGENTS.md and README.md. Confirm the starter contains game/Cargo.toml and game/src/lib.rs. If the registry still serves the older Canvas starter, report the version mismatch before assuming Bevy is available. The hosted scaffold_druid_ui tool supplies only the platform template.

## Make the game your own

- Start from Sunwake. Keep `bevy_druid::game!(configure)` and register startup and update systems in game/src/lib.rs. Replace the rules in game/src/race.rs and the scene in game/src/scenery.rs. Use a Camera2d for 2D or a Camera3d for 3D.
- The adapter owns the window, frame scheduling, input and rendering. Keep gameplay, HUD and controls in Bevy. Avoid guest JavaScript, iframes and Bevy forks.
- Use AssetServer and package-assets.mjs for packaged assets. List files and licenses in scroll.yaml under `ui.assets`. Load assets by their paths relative to the bundle root. For the starter, use `--bundle-root game/target/public`, `ui.wasm: game.wasm` and `ui.assets: [hud.ttf, FiraMono-LICENSE]`. Preserve the Cargo lockfile, platform patches and vendored sdk/.
- Rebuild with npm run game after Rust edits and reload the same URL. Run npm run build and npm run verify. Update verify.mjs as gameplay changes. Test the default worker and ?main, keyboard, touch, resize and restart.
- The component is game/target/public/game.wasm. The standalone preview is game/target/site/. Verify host support for WASI WebGPU, package assets and the artifact budget before publishing. The example’s local limits do not change Druid’s published host.

## Lower-level Canvas projects

For an existing Canvas guest or a project requiring another renderer, inspect its own WIT world. A full-surface renderer exports `druid:openui/canvas-client` for init and `druid:openui/viewport-client` for resize. Use an OpenUI Canvas for an embedded drawing area.

Size the root to 100% width and height with a dynamic viewport height on
standalone pages. Read CSS dimensions from `viewport.get-metrics()` and backing dimensions from `canvas.get-metrics(surface)`. On init and
resize update the projection, hit regions, WebGL viewport or WebGPU depth and
multisample targets. Use rounded CSS size times device pixel ratio for backing
pixels. Map input from the element bounds into the same logical coordinates.
Preserve state and avoid restarting the guest. Respect safe areas for controls.
Test 360×640, 844×390, 713×487, ultrawide and 4K at DPR 1, 1.5, 2 and 3.
Check browser zoom, sidebar transitions and rotation while interacting.

## FPS mouse look

In world.wit add these lines inside the existing world, once each.

```wit
import druid:openui/pointer-lock;
export druid:openui/pointer;
```

Handle input in `pointer.handle-event`. Use the region ID `canvas` for full-surface
games. For OpenUI, use the ID of the Pointer wrapping your playfield. Choose one
activation method.

- In a guest, request the lock from a player click in the focused region.
  In Rust use `pointer_lock::request(event.region.clone()).await` and handle denial.
- For direct browser entry set the optional final `pointerLock` argument on OpenUI
  Pointer or set `canvasRuntime={{ pointerLock: true }}` when you control the React host.

Both paths request raw mouse movement by default. If the browser reports
`NotSupportedError`, the host tries standard pointer lock once. Older browsers
can ignore the raw option. An active lock confirms capture only. Keep the same
sensitivity calculation in both modes and never retry a denial automatically.

Check `pointer_lock::state().region.as_deref() == Some(event.region.as_str())`.
Workers get fresh state each frame. On locked moves add `event.movement_x * sensitivity`
to yaw and subtract `event.movement_y * sensitivity` from pitch. Clamp pitch and
do not scale deltas by frame time. Absolute coordinates stay fixed while locked.

Call `pointer_lock::exit().await` when opening a menu. Clear held inputs on blur.
Let Escape release the mouse. Wait for another player gesture before relocking.
Keep drag or touch aiming available when unsupported or denied. Verify that turning
continues at screen edges, Escape frees the cursor and clicking resumes play.
