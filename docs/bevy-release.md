**Start with the starter tarball** under Assets. Extract it into an empty directory and follow its README to run the Sunwake 3D game. It includes the matching JavaScript host and client, both Rust crates, platform patches and the WebAssembly linker. Check the downloads with `sha256sum -c SHA256SUMS` after downloading all three archives.

For a runtime-only game, use [bevy-druid](https://crates.io/crates/bevy-druid). For World Studio editing, also use [bevy-druid-editor](https://crates.io/crates/bevy-druid-editor), implement `Scene` and register `bevy_druid_editor::editor!(DruidGame, MyScene)` alongside the game macro. See `sdk/bevy-druid-editor/examples/garden.rs` for picking, transform controls, brushes and undo. Keep the starter's web-time and web-task patches and link step when using the registry packages.

The two `.crate` assets match the crates.io downloads. Druid Rust code is MIT licensed. Bundled dependencies retain their own notices.
