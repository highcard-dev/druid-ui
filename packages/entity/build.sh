#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
cargo build --manifest-path runtime/Cargo.toml --locked
cd guest
export RUSTFLAGS="-Clink-arg=--max-memory=16777216"
base=target/wasm32-unknown-unknown/release/druid_reference_behavior.wasm
cargo build --locked --release --target wasm32-unknown-unknown
wasm-tools component new "$base" -o target/server.wasm
wasm-tools validate --features all target/server.wasm
cargo build --locked --release --target wasm32-unknown-unknown --features client
cp "$base" target/client.wasm
cargo build --locked --release --target wasm32-unknown-unknown --features fast
wasm-tools component new "$base" -o target/fast.wasm
wasm-tools component new target/client.wasm -o target/client-component.wasm
diff <(wasm-tools component wit target/server.wasm) <(wasm-tools component wit target/client-component.wasm)
cd ..
bash authoring/build.sh
bash studio/build.sh
node publish.mjs
