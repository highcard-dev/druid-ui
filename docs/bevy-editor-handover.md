# Druid Bevy editor handover

## Review order and ownership

The SDK and Studio changes below have merged into main.

| Pull request | Responsibility |
| --- | --- |
| [druid-ui #61](https://github.com/highcard-dev/druid-ui/pull/61) | Separate bevy-druid and bevy-druid-editor, bundle WebGPU with the runtime, retain platform patches in the starter |
| [#62](https://github.com/highcard-dev/druid-ui/pull/62) | Entity 0.2 describes definitions. Brush 0.2 owns spatial instructions and generated placements. Keep 0.1 for legacy consumers |
| [#63](https://github.com/highcard-dev/druid-ui/pull/63) | Restricted BRP methods and snapshot history for serialized changes |
| [#64](https://github.com/highcard-dev/druid-ui/pull/64) | Bevy picking, camera navigation, transform gizmos and placement |
| [#65](https://github.com/highcard-dev/druid-ui/pull/65) | Brush integration, Garden and local preview |
| [druid-world-studio #3](https://github.com/highcard-dev/druid-world-studio/pull/3) | Toolbar, inspector, brush settings, layers and history |

The game owns its camera, canvas, scene, transforms, persistence and play mode. Studio discovers capabilities through the existing Bevy editor WIT and sends editor and BRP requests. The editor plugin snapshots Scene::save before and after each transaction, with defaults of 100 entries and 16 MiB. Games must round-trip editable state, stable IDs and references. Requery entity handles after restoring. External side effects require a game adapter.

## Reproduce from sibling checkouts

Use Node 24, Rust with wasm32-unknown-unknown, and wasm-tools 1.262.0. Install workspace dependencies using the repository lockfile. Start in druid-ui.

```sh
bash scripts/check-content-wit.sh
bash scripts/sync-bevy-wit.sh --check
node_modules/.bin/turbo build --filter=@druid-ui/host
node_modules/.bin/vitest run packages/host/src/bridge/connections.test.ts
rustc --edition 2024 --test packages/bevy-druid-editor/src/history.rs -o /tmp/druid-history
/tmp/druid-history
export CARGO_TARGET_DIR="$PWD/packages/bevy-druid-editor/target"
bash scripts/build-editor-garden.sh
(cd ../druid-world-studio && unset CARGO_TARGET_DIR && npm test && bash build.sh)
node scripts/garden-preview/run.mjs \
  "$CARGO_TARGET_DIR/wasm32-unknown-unknown/debug/examples/game.wasm" \
  ../druid-world-studio/game/target/druid/studio.wasm
```

Open the loopback URL printed by Vite. Choose Garden, wait for the Block prefab and tools, select Block and click the ground. Select Forest, drag across the ground and release. Verify a layer and a single history entry appear. Undo should remove only the stroke. Redo should restore the identical result. Repeat with Terrain and Settlement, then test layer visibility and deletion. Check camera controls, transform snapping, Escape, play and stop. Test persistence separately in a real authorized host.

The local preview pins the exact game bytes with SHA-256, accepts only the configured local game and stubs account saves and networking. It raises the trusted connection limit to 80 MiB for the debug build. Keep the default production limit of 32 MiB. Never grant a size override or connection approval based on a guest request.

## Release gates

- Run Studio tests from a clean checkout. The tests include a snapshot of the sample clearing and use a small fixture when the external catalog is absent. Repeat with a packaged catalog to test the full art library. A missing catalog is distinct from malformed catalog data, which must fail.
- Both crates use MIT for Druid code. Keep the waos MIT notice and vendored WIT notices in the runtime archive.
- Update both manifests and lockfiles together. Keep the starter link in README.md current. Run [Release Bevy SDK](https://github.com/highcard-dev/druid-ui/actions/workflows/bevy-release.yml) from main with the exact stable version. The bevy-release environment needs CRATES_IO_TOKEN with publish-update permission for these two crates.
- The workflow checks the generated starter and Garden, publishes missing crates in dependency order and compares indexed archives with the checkout before creating a bevy-v tag and GitHub Release. Retry a partial upload at the same revision. A source mismatch requires a new version.

## Brush path and limitations

Garden uses a build-time component composition. The game imports the 0.2 provider, reads its catalog and issues a dab for each accepted point. The provider receives pinned tree and house resources. The adapter checks output counts, prefab revisions and coordinates, then stores the generated results in one garden-2 layer. Redo restores those saved results without rerunning the generator. Legacy garden-1 layers still load.

Garden rebuilds a pickable height field from visible terrain strokes. Each stroke uses the maximum falloff-weighted height per vertex, then adds it to the previous strokes. Static linking is for reviewed code only. A dynamic third-party provider service still needs a trust and revision resolver, resource-limited execution, validation and an authenticated return path to the authoring transaction. The sandbox smoke test exercises the provider independently.

```sh
cargo build --manifest-path packages/brush/host/Cargo.toml --locked --features content-v2
python3 scripts/test-garden-provider.py "$CARGO_TARGET_DIR/debug/druid-brush-host" "$CARGO_TARGET_DIR/provider/garden.wasm"
```

The pinned wasm-tools command emits a deprecation warning for compose. Replace it with wac when upgrading and check that game.wit exports the editor interface without a remaining provider function import.

## Browser diagnosis

Tests used Debian Chromium 156 and Playwright at 1280 × 800. The default headless configuration lost the GPU device after two presents. Some Vulkan configurations produced an empty canvas and Chromium logged "Unable to initialize SkSurface". An independent WebGPU canvas cleared to red reproduced the display failure. With the following test-only Chromium arguments the control rendered red and the game presented continuously.

```text
--enable-unsafe-webgpu
--use-angle=swiftshader
--use-vulkan=swiftshader
--enable-features=Vulkan,SkiaGraphite
```

These settings are for an isolated local test. Do not change production browser security settings. The adapter reported SwiftShader even with Mesa installed. Allow about a minute for the debug component to transpile and initialize. "Druid editor frame ready" only indicates that one update completed. Check actual scene pixels and history entries before declaring success.

The old request queue could leave Studio waiting for a future frame. Commit 5d1d62c makes the authoring world available between frames. The browser then loaded the catalog and inspector, placed a block and removed it with Undo. The inspector alone does not establish that mesh picking works, since placement falls back to the ground plane on a missed raycast.

## Garden viewport regression check

With the matching Studio build and the preview running, use the loopback URL printed by Vite.

```sh
CHROME_CHANNEL=chrome node scripts/garden-preview/check.mjs http://127.0.0.1:4173/
```

The check uses installed Chrome on macOS. Omit the environment variable for Playwright Chromium. It checks the initial toolbar before any resize, visible ground, Forest selection, a painted layer and tree pixels, then one undo and one redo. Finally it places a block, drags the Move gizmo along X, and checks that one undo restores the block and clears the axes.

The gray frame reproduced on Apple M1 Pro Metal. Bevy's transform gizmo camera cleared the scene after the editor camera rendered it. The editor plugin now preserves the underlying color buffer and matches the editor camera’s MSAA setting so dragging leaves no trails. The unlit overlay uses no tonemapping to keep the axis colors distinct without optional lookup textures. Bevy 0.20 keeps the overlay marker private, so verify the gizmo render layer and camera order when upgrading Bevy.

Studio used the play layout on first connection because it calculated the viewport before recording Edit mode. This covered the toolbar until another layout event. Studio now records the mode first. A visible layer without geometry is possible, so keep both the UI and pixel assertions.

![Original gray frame before the overlay fix](garden-placement-debug.png)

Focus loss cancels a drag but keeps the selected tool. This lets a Studio command survive a queued blur from the same toolbar click. Escape explicitly exits the tool. A mouse release followed by a cursor exit in the same frame now commits the sampled stroke even when the last cursor position is unavailable.

The check also enters Play, returns to editing, saves and reopens a project in memory, and verifies terrain deformation with undo and redo. Reloading the preview page clears its temporary save. Test account persistence separately on an authorized host.
