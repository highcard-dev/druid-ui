#!/bin/bash
set -eu
cd "$(dirname "$0")"
CARGO_TARGET_DIR=$PWD/../entity/runtime/target cargo build --locked --manifest-path host/Cargo.toml
cd guest
for pack in shared game external;do
 f=$pack; if [[ $f == shared ]]; then f="";fi
 if [[ $pack == external ]]; then export SHARED_PIN=$(shasum -a 256 target/shared.wasm|cut -d' ' -f1);fi
 RUSTFLAGS="-Clink-arg=--max-memory=16777216" cargo build --offline --release --target wasm32-unknown-unknown --features "$f"
 wasm-tools component new target/wasm32-unknown-unknown/release/druid_brush.wasm -o target/$pack.wasm
 wasm-tools validate --features all target/$pack.wasm
done
RUSTFLAGS="-Clink-arg=--max-memory=16777216" cargo build --locked --release --target wasm32-unknown-unknown --features gallery
wasm-tools component new target/wasm32-unknown-unknown/release/druid_brush.wasm -o target/gallery.wasm
wasm-tools validate --features all target/gallery.wasm
