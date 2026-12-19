# Druid canvas game project

Prefer Rust for the game in `guest/src/`. The guest owns `world.wit` and
implements the generated canvas, viewport, keyboard, pointer and game-session exports.
`init` receives an already mounted, measured surface handle. Return after setup;
use `wit_bindgen::spawn_local` with `async-spawn` for background animation.

- Keep simulation in `game.rs`, independent of WIT and browser clocks. Run its
  native tests when changing gameplay. Rendering maps a fixed logical playfield
  into the backing dimensions; pointer coordinates are CSS pixels.
- Bindings use the guest world and its dependencies via `DRUID_WIT_PATH`. Keep Cargo.lock.
- Build without an OpenUI document: `./build.sh guest/Cargo.toml dist --name=game`.
  `npm run dev` runs the React host and rebuilds the real WASM guest through Vite.
  Rust-only builds require the WASM target and wasm-tools 1.262.0; Node 24+ is
  needed for the browser host and npm tooling.
- **Live preview** follows the [README](README.md#live-preview-in-druid). Verify a guest rebuild updates the open preview at the same WASM URL.
- Application state, HUD and controls belong to the guest. Browser capabilities
  use the typed WIT imports. Audio starts muted and resumes from an input event.
- Save versioned checkpoints during play and from `game-session.suspend`. Keep
  the host's stable storage identity separate from guest-controlled data. Verify
  restoration and unavailable-storage behavior when changing saves.
- Host code owns credentials, allowed tools and HTTP confirmation. Reload and
  unmount cancel the guest and release its browser resources. Keep these policies
  when adding custom imports or tools.
