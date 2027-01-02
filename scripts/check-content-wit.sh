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
