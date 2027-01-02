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
