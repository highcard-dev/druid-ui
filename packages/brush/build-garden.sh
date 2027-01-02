#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/guest"
out=${CARGO_TARGET_DIR:-target}
RUSTFLAGS="-Clink-arg=--max-memory=16777216" cargo build --locked --release --target wasm32-unknown-unknown --features garden
wasm-tools component new "$out/wasm32-unknown-unknown/release/druid_brush.wasm" -o "$out/garden.wasm"
wasm-tools validate --features all "$out/garden.wasm"
