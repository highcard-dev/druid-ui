#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p target/linux/{src,.cargo}
cp Cargo.toml Cargo.lock target/linux/
cp src/main.rs target/linux/src/
cargo vendor --locked target/linux/vendor >target/linux/vendor.txt
sed 's|target/linux/vendor|vendor|g' target/linux/vendor.txt >target/linux/.cargo/config.toml
docker run --rm --network none -v "$PWD/target/linux:/work" -w /work rust:1.100.1-bookworm cargo build --locked --offline -j 4
