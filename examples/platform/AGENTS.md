# Druid platform guest

Prefer Rust in guest/src/lib.rs for actions and state. Edit src/view.openui for layout.
The guest imports only built-in state. Keep world.wit at the root and preserve Cargo.lock.
Build with `sh build.sh guest/Cargo.toml dist --name=index --document=src/view.openui`.
The builder sets DRUID_WIT_PATH and embeds the document in dist/index.wasm.
Verify that Say hello changes Ready to Hello from Druid! before replacing the demonstration.

When editing .openui, identify the host and read the first 12 lines of reference/components.md. Look up only the groups and host additions you use. Check reference/examples/ for patterns and individual WIT files for guest calls. Verify layout and actions in preview.

Use the Druid agent guide for the full workspace, preview and publication workflow. Preserve existing projects and keep secrets and privileged operations in trusted hosts. Confirm before publishing. For new games use Rust and Bevy with `druid init my-game --template game --yes`.

Do not create accounts, login screens or substitute identities. Use `get-viewer` for identity and `get-avatar-url` or `get-avatar-pixels` for avatars when supported. A client-supplied ID cannot prove identity. Omit unavailable optional identity UI.
