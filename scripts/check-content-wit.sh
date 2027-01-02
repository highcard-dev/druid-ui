#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/../packages"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
for version in wit wit-v2; do
    mkdir -p "$stage/$version/deps/entity"
    cp entity/$version/entity.wit "$stage/$version/deps/entity/"
    cp brush/$version/world-brush.wit "$stage/$version/"
    wasm-tools component wit "$stage/$version" >/dev/null
done
cmp entity/wit-v2/entity.wit bevy-druid/content/deps/entity/entity.wit
cmp brush/wit-v2/world-brush.wit bevy-druid/content/deps/brush/world-brush.wit
wasm-tools component wit bevy-druid/content >/dev/null
