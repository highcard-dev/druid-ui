#!/usr/bin/env bash
# Build the connected Garden provider. Run from a checkout with wasm-tools on PATH.
set -eu
cd "$(dirname "$0")/.."
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$PWD/packages/bevy-druid-editor/target}"
out="$CARGO_TARGET_DIR/wasm32-unknown-unknown/debug/examples"
cargo build --locked --manifest-path packages/bevy-druid-editor/Cargo.toml \
    --target wasm32-unknown-unknown --features brush --example garden
cargo run --locked --manifest-path scripts/wasm-import-order/Cargo.toml -- \
    "$out/garden.wasm" "$out/ordered.wasm"
node packages/bevy-druid/link.mjs "$out/ordered.wasm" "$out/core.wasm"
wasm-tools component new "$out/core.wasm" -o "$out/consumer.wasm"
CARGO_TARGET_DIR="$CARGO_TARGET_DIR/provider" bash packages/brush/build-garden.sh
wasm-tools compose "$out/consumer.wasm" -d "$CARGO_TARGET_DIR/provider/garden.wasm" -o "$out/game.wasm"
wasm-tools validate --features all "$out/game.wasm"
wasm-tools component wit "$out/game.wasm" >"$out/game.wit"
grep 'export druid:bevy-editor/editor@0.1.0;' "$out/game.wit"
