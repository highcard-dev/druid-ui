# World Studio support for Bevy 0.20.1

Add this crate alongside bevy-druid to enable editing. The editor depends on the
runtime and enables its editor-bindings feature. Runtime-only games omit this
dependency. The game still owns the viewport, serialization and simulation.

## Migrating an existing starter

Keep the starter's web-time and web-task patches and link step. Move backend.wit
beside guest.wit in the runtime package. Replace the old editor feature with
a dependency on bevy-druid-editor. Import Scene, Mode, Prefab and
DruidEditorPlugin from bevy_druid_editor::prelude. Retain the game macro and
call bevy_druid_editor::editor!(DruidGame, MyScene) in the same module.
Use the starter’s path dependency on ../sdk/bevy-druid-editor for local builds.
Update the lockfile and check the new guest export against your expected world.

## Registry release

Both Druid crates use the [MIT License](LICENSE). Keep the upstream WebGPU
and WIT notices in the runtime. Both packages target crates.io. Verify the archives
with the starter patches and publish the runtime first. Wait for its version
to appear in the index before publishing the editor.
Replace the two SDK dependency paths with version "0.1" in consumers only
after both releases are available. The runtime snapshots the OpenUI definitions
in wit/deps for standalone packaging. DRUID_WIT_PATH overrides these with the
game's guest.wit, backend.wit and deps. Run the SDK sync script on WIT changes.

## Automatic history

Spawn, delete and reflected component writes share one undo cursor. The plugin
uses Scene::save for before and after images. Include stable instance IDs,
relationships and every editable value in this round trip. Scene::load must
rebuild references, and Scene::apply must validate before publishing the new
view. Runtime handles can change after restoration. Query the scene again.

Use transaction::<MyScene>(label, change) for a grouped custom edit to the
serialized world. The callback runs on the next editor frame. External effects
outside that world need a game adapter. No-op images retain the redo stack.
Override Scene::history_limits for a different entry count and byte budget.
Open clears history. Play and pause suspend it. editor.history returns the
labels, applied entry count and revision. editor.undo and editor.redo return
a JSON-RPC error when unavailable.

## Interactive viewport

After DruidEditorPlugin(MyScene), register DruidViewport3dPlugin::<MyScene>::default().
Mark a dedicated Camera3d with EditorCamera. The plugin toggles it in edit mode.
Disable gameplay input and the play camera during editing in your game's mode
handler. Mark pickable surfaces with PlacementSurface and rendered mesh roots
with Editable(authoring_entity). Rebuild these links in Scene::apply whenever
the game loads a new authoring world. Return validation errors for unsupported
placements. Override set_transform when your editable pose uses custom fields.

Alt + left drag orbits, middle drag pans and wheel zooms. In fly mode hold
right and use WASD and Q/E. Select a mesh, then W/E/R to move, rotate or
scale. F focuses. Escape cancels. Ctrl/Cmd+Z undoes and Shift modifies to redo.
The placement cursor is a unit wire cube. Tool changes go through editor.set_tool
with tool select, move, rotate or scale. Use editor.set_camera with mode orbit
or fly, editor.set_snap with enabled and local flags, editor.begin_placement
with prefab id, and editor.select with a string authoring ID.

## Garden and the brush adapter

Run `bash scripts/build-editor-garden.sh` from the SDK root with wasm-tools
1.262.0, Node 24 and the wasm32-unknown-unknown target. This builds a debug
game component under the editor target's wasm32-unknown-unknown/debug/examples.
Use an explicit **trusted host** connections.maxProviderBytes of 83886080
for this local example. The default 32 MiB cap remains unchanged. Never take
the budget from a game or its manifest.

Enable the brush feature and add DruidBrushPlugin::<MyScene>::default() after
the viewport plugin. Implement BrushScene for the game's authoring adapter.
Catalog IDs must resolve to approved immutable revisions. B paints using the
selected brush. Hold the left mouse button to sample the footprint. A release
commits one stroke. Escape cancels. Points retain game heights and the WIT
footprint encodes XZ in millimeters. Limit one stroke to 512 samples.

Garden uses the runtime’s `brush-provider` feature for the reviewed WASM
provider and composes it at build time using
wasm-tools 1.262.0. The game reads the provider catalog, sends each sampled
point as a dab, validates the resulting tree, house or raised-ground data,
and stores the generated layer in one undoable edit. Terrain deforms a pickable height field with smooth falloff.
Old garden-1 layers remain readable. Use the local preview instructions in
[the handover](../../docs/bevy-editor-handover.md) to connect World Studio.

Only compose code trusted to run inside your game. Run untrusted providers
through the separate resource-limited Wasmtime host and validate their output
before applying any changes. The example has no remote provider service.

From the SDK root with default target directories:

```sh
bash packages/brush/build-garden.sh
cargo build --locked --manifest-path packages/brush/host/Cargo.toml --features content-v2
python3 scripts/test-garden-provider.py packages/brush/host/target/debug/druid-brush-host packages/brush/guest/target/garden.wasm
```

The feature selects a 0.2 host build. Use the existing default host for 0.1
providers. Keep both revisions pinned to their corresponding contracts.
