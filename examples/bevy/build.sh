#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
export CARGO_TARGET_DIR="$PWD/game/target"
export DRUID_WIT_PATH="$PWD/game/target/wit"
mkdir -p game/target/public
rm -rf "$DRUID_WIT_PATH"
mkdir -p "$DRUID_WIT_PATH/deps/openui"
cp ../../packages/{bevy-druid/guest,bevy-druid/backend}.wit "$DRUID_WIT_PATH/"
cp ../../packages/client/wit/*.wit "$DRUID_WIT_PATH/deps/openui/"
cp -R ../../packages/client/wit/deps/. "$DRUID_WIT_PATH/deps/"
cargo build --manifest-path game/Cargo.toml --release --locked --target wasm32-unknown-unknown
cargo metadata --manifest-path game/Cargo.toml --format-version 1 --filter-platform wasm32-unknown-unknown --locked --offline | node package-assets.mjs
node ../../packages/bevy-druid/link.mjs game/target/wasm32-unknown-unknown/release/coral.wasm game/target/core.wasm
wasm-tools component new game/target/core.wasm -o game/target/game.wasm
wasm-tools validate --features all game/target/game.wasm
wasm-tools component wit game/target/game.wasm > game/target/world.wit
sed -n '/^world root {/,/^}/p' game/target/world.wit | diff -u expected-world.txt -
mv game/target/game.wasm game/target/public/game.wasm
