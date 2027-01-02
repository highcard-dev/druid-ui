#!/bin/bash
set -eu
cd "$(dirname "$0")"
base=$PWD/../entity/runtime/target/linux
mkdir -p "$base/brush"
cp -R host "$base/brush/"
cp -RL wit "$base/brush/"
cd "$base"
docker run --rm --platform linux/amd64 --network none -v "$PWD:/work" -w /work rust:1.100.1-slim-bookworm cargo build --manifest-path brush/host/Cargo.toml --offline --locked --target-dir amd64 -j 4
