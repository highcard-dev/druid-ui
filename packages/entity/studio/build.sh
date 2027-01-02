#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
cargo build --target wasm32-unknown-unknown --release --locked
wasm-tools component new target/wasm32-unknown-unknown/release/druid_studio.wasm -o target/studio.wasm
wasm-tools validate --features all target/studio.wasm
node ../link.mjs studio workspace
