# Druid Bevy editor handover

## Review order and ownership

The five SDK pull requests form a stack. Review in order, then retarget each child to main when its parent lands. Test the tip with the matching Studio branch before merging. All are drafts.

| Pull request | Responsibility |
| --- | --- |
| [druid-ui #61](https://github.com/highcard-dev/druid-ui/pull/61) | Separate bevy-druid and bevy-druid-editor, bundle WebGPU with the runtime, retain platform patches in the starter |
| [#62](https://github.com/highcard-dev/druid-ui/pull/62) | Entity 0.2 describes definitions. Brush 0.2 owns spatial instructions and generated placements. Keep 0.1 for legacy consumers |
| [#63](https://github.com/highcard-dev/druid-ui/pull/63) | Restricted BRP methods and snapshot history for serialized changes |
| [#64](https://github.com/highcard-dev/druid-ui/pull/64) | Bevy picking, camera navigation, transform gizmos and placement |
| [#65](https://github.com/highcard-dev/druid-ui/pull/65) | Brush integration, Garden and local preview. Check out codex/editor-brushes for the complete stack |
| [druid-world-studio #3](https://github.com/highcard-dev/druid-world-studio/pull/3) | Check out codex/studio-3d for the toolbar, inspector, brush settings, layers and history |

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
- Review licensing with the rights holder, including WebGPU attribution. Both crates.io API lookups returned 404 during this check. This does not reserve names or establish publishing rights. Recheck both names at release. Keep publication disabled until approved.
- Package and verify the runtime first, then the editor. Test a fresh starter with both registry versions and the platform patches. Switch path dependencies only after both are available. No registry release or merge has been performed.

## Brush path and limitations

Garden uses a build-time component composition. The game imports the 0.2 provider, reads its catalog and issues a dab for each accepted point. The provider receives pinned tree and house resources. The adapter checks output counts, prefab revisions and coordinates, then stores the generated results in one garden-2 layer. Redo restores those saved results without rerunning the generator. Legacy garden-1 layers still load.

The demo renders boxes and raised slabs. It does not deform a terrain mesh. Static linking is for reviewed code only. A dynamic third-party provider service still needs a trust and revision resolver, resource-limited execution, validation and an authenticated return path to the authoring transaction. The sandbox smoke test exercises the provider independently.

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

## Current blocker and next debugging steps

The tested builds are druid-ui 69c2da3 and Studio 660360e. The 67,297,440-byte Garden component validated and opened. The WASM catalog supplied the capitalized Forest, Terrain and Settlement labels. Studio displayed a Transform and a Place prefab entry after clicking Block and then the canvas. Selecting Forest and dragging did not add a brush layer or history entry. Undo removed the block. The game canvas still showed a uniform gray clear color. Removing unused mesh UVs as in Sunwake did not restore geometry in this test.

![Local Chromium run with a placed block in the inspector but an empty viewport](garden-placement-debug.png)

1. Compare Garden with the runtime-only Sunwake example on the same WebGPU device. Log the active camera, physical viewport, view-projection and visible Mesh3d count after the edit-mode switch. Check camera visibility and AABB generation before debugging the Studio toolbar. Inspect shader compilation and GPU validation errors if geometry is visible to the camera.
2. In the editor viewport interaction system, trace the cursor, the ray hit on PlacementSurface and the button press and release frames. The brush requires a mesh hit. A missed ray can explain a missing stroke even while Block works. Check focus-loss events when switching from a Studio toolbar button into the game.
3. After the first successful stroke, verify the generated layer and history revision through brush.layers and editor.history. Verify one undo and one redo, then repeat after saving and reopening on a host with persistence. Keep the PRs in draft until this works on a supported desktop GPU.
