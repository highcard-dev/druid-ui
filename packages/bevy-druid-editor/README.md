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
Use a path dependency on ../sdk/bevy-druid-editor for the unreleased SDK.
Update the lockfile and check the new guest export against your expected world.

## Registry release

Publication is disabled until the owners confirm licensing and name availability.
Retain the WebGPU attribution. After approval set the license metadata, enable
publication, and package the runtime before the editor. Verify both archives
with the starter's target and platform patches, then publish the runtime first.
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
