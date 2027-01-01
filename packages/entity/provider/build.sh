#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
export DRUID_WIT_PATH="$PWD/target/wit"
mkdir -p "$DRUID_WIT_PATH/deps/openui"
cp entity.wit "$DRUID_WIT_PATH/"
cp ../../client/wit/{http,canvas-client,viewport}.wit "$DRUID_WIT_PATH/deps/openui/"
cargo build --release --locked --target wasm32-unknown-unknown
wasm-tools component new target/wasm32-unknown-unknown/release/entity_provider.wasm -o target/entity.wasm
wasm-tools validate --features all target/entity.wasm
node stage.mjs
