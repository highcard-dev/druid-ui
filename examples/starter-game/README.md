# Rust Breakout starter

A canvas-only Rust game: 50 bricks, a paddle and ball, score, three lives,
win/game-over states, and synthesized collision sounds that start muted.
The React host mounts `DruidUIHost` without an OpenUI library or document.
The guest world imports scoped WASI saves; the default host executes the guest
in a dedicated worker and restores a versioned checkpoint on reload.

```sh
rustup target add wasm32-unknown-unknown
npm install
npm run dev
npm run build
```

From the SDK checkout, use `npm run dev --workspace=druid-game-starter`.
Generate an independent project with `create-druid-ui my-game --template game`.
Node 24+ and a JSPI-capable browser are required. Keep `guest/Cargo.lock`.

## Live preview in Druid

Keep `npm run dev` running so Vite rebuilds the WASM on changes. Use its
printed localhost origin and the stable path `/client/game.wasm`. With Vite
on port 5173 and Druid on port 3000, open:

```text
http://localhost:3000/app-preview?wasm=http%3A%2F%2F127.0.0.1%3A5173%2Fclient%2Fgame.wasm&live=1
```

Edit the guest and verify that the preview updates after the build completes.
When opening the preview on hosted Druid, serve the WASM from a localhost
server that allows the exact Druid origin through CORS. Allow the browser's
localhost access prompt if it appears. See the [Druid app guide](https://druid.gg/llm.txt).

Click or tap to launch. Arrows/A/D move; Space starts/resumes; P pauses,
R restarts, and M enables/disables sound. Move the pointer to steer the paddle.
Touch controls are drawn inside the canvas. Focus loss pauses the simulation.

`guest/src/game.rs` is deterministic and contains no WIT or rendering code.
`lib.rs` runs a bounded fixed 120 Hz simulation separately from browser-paced
rendering. `layout.rs` maps stable simulation coordinates into a responsive play
area and lays out the HUD and touch controls in CSS pixels. `render.rs` applies
DPR to that viewport layout. Portrait and landscape use the full canvas rather
than shrinking the complete landscape screen into a letterbox.
Pointer positions arrive in CSS pixels; drawing uses measured backing pixels.
Checkpoints preserve simulation every second and after control changes. The
host's stable `druid-breakout-v1` storage identity keeps saves separate from other
games. Unknown save versions are rejected, storage failure is logged, and play
continues. `game-session.suspend` attempts a final bounded checkpoint. Browser
eviction or clearing site data removes saves; there is no account/cloud storage.
The async `init(surface)` returns after setup; `wit_bindgen::spawn_local`
(`async-spawn`) runs animation independently. Await audio resume only from input.

For a Rust-only build, install `wasm-tools` 1.262.0 and run:

```sh
./build.sh guest/Cargo.toml public/client --name=game
# Add --watch for shared source/manifests/lockfile rebuilds.
```

The checkout wrapper builds `world.wit` with SDK interfaces. Generated projects carry the interface files in `deps/`. No `--document` is accepted in canvas mode.
Run simulation tests from the SDK root with `npm run test:games`, or compile
`guest/src/game.rs` with `rustc --edition=2021 --test`.
