#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
cargo build --target wasm32-unknown-unknown --release --locked
wasm-tools component new target/wasm32-unknown-unknown/release/druid_authoring.wasm -o target/authoring.wasm
wasm-tools validate --features all target/authoring.wasm
node ../link.mjs authoring authoring
