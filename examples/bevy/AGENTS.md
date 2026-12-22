# Bevy games on Druid

Use Rust and stock Bevy for new 2D and 3D games. Start from the playable Sunwake
example and replace its rules, scene and HUD with the requested game. Keep
`bevy_druid::game!(configure)` in `game/src/lib.rs`. Register systems on the
provided App. Druid owns the window, frame loop, input, and WASI WebGPU device.
Use Bevy components, resources, Time and AssetServer. Keep gameplay in Rust.
The React page is a local host, and the guest needs no JavaScript or iframe.

- Read README.md and game/Cargo.toml. Preserve Cargo.lock, the two platform
  patches and the SDK sources. Use Node 24+, Rust 1.100.1 with the
  wasm32-unknown-unknown target and wasm-tools 1.262.0.
- Run npm install, then npm run dev. After Rust edits run npm run game and
  reload the same URL. Run npm run build and npm run verify in WebGPU and
  JSPI capable Chrome. Adapt verify.mjs to the intended interactions when
  changing the game. Check worker and main-thread runs, keyboard, touch,
  resizing, restart and persistence when applicable.
- Keep the WASM component and packaged assets together. Check the target
  host supports the component imports, bundle-relative assets and size budget before
  publishing. The local host settings do not change platform limits.
