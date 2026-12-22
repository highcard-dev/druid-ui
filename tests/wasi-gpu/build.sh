#!/bin/bash
set -eu
cd "$(dirname "$0")"
export DRUID_WIT_PATH="$PWD/target/wit"
mkdir -p "$DRUID_WIT_PATH/deps/openui"
cp world.wit "$DRUID_WIT_PATH"
cp ../../packages/client/wit/*.wit "$DRUID_WIT_PATH/deps/openui/"
cp -R ../../packages/client/wit/deps/. "$DRUID_WIT_PATH/deps/"
cargo build --target wasm32-unknown-unknown --release --locked
wasm-tools component new target/wasm32-unknown-unknown/release/probe.wasm -o target/game.wasm
