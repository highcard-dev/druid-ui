# Druid platform guest

Prefer Rust in guest/src/lib.rs for actions and state. Edit src/view.openui for layout.
The guest imports only built-in state. Keep world.wit at the root and preserve Cargo.lock.
Build with `sh build.sh guest/Cargo.toml dist --name=index --document=src/view.openui`.
The builder sets DRUID_WIT_PATH and embeds the document in dist/index.wasm.
Verify that Say hello changes Ready to Hello from Druid! before replacing the demonstration.
