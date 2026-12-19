#!/bin/sh
# Real Cargo/component builds; deliberately runnable without Node/npm.
set -eu
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
mkdir -p "$root/.verification"
fixture=$(mktemp -d "$root/.verification/native-rust-XXXXXX")
watcher=
cleanup() {
  if [ -n "$watcher" ]; then kill "$watcher" 2>/dev/null || true; wait "$watcher" 2>/dev/null || true; fi
  rm -rf -- "$fixture"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
mkdir "$fixture/space in project"
project="$fixture/space in project"
mkdir "$project/guest"
cp "$root/examples/starter-component/guest/Cargo.toml" "$project/guest/"
cp "$root/examples/starter-component/guest/Cargo.lock" "$project/guest/"
cp -R "$root/examples/starter-component/guest/src" "$project/guest/"
cp "$root/examples/starter-component/src/view.openui" "$project/view.openui"
printf '[workspace]\nmembers = ["guest"]\nresolver = "2"\n' > "$project/Cargo.toml"
cp "$project/guest/Cargo.lock" "$project/Cargo.lock"
printf 'pub const SHARED: u32 = 1;\n' > "$project/shared.rs"
printf '\n#[path="../../shared.rs"] mod shared;\n' >> "$project/guest/src/lib.rs"
cp "$root/packages/client/build-rust.sh" "$project/build-rust.sh"
cp "$root/examples/starter-component/world.wit" "$project/"
cp -R "$root/packages/client/wit/deps" "$project/deps"
mkdir "$project/deps/openui"
cp "$root/packages/client/wit/"*.wit "$project/deps/openui/"
cd "$project"
./build-rust.sh guest/Cargo.toml dist --name=example --document=view.openui
wasm-tools component wit dist/example.wasm | grep 'export druid:openui/client;'
test ! -e dist/example.openui
wasm-tools print dist/example.wasm | grep -q '(@custom "druid:openui/v1"'
original=$(cksum dist/example.wasm)
if ./build-rust.sh guest/Cargo.toml dist --name=example --document=missing.openui; then
  echo 'Missing document unexpectedly succeeded' >&2; exit 1
fi
test "$original" = "$(cksum dist/example.wasm)"
if ./build-rust.sh guest/Cargo.toml dist --name=../escape; then
  echo 'Invalid artifact name unexpectedly succeeded' >&2; exit 1
fi

./build-rust.sh guest/Cargo.toml . --name=example --document=view.openui --watch > watch.log 2>&1 &
watcher=$!
await_log() {
  count=0
  until grep -q "$1" watch.log; do
    count=$((count + 1))
    if [ "$count" -ge 60 ]; then tail -n 30 watch.log; exit 1; fi
    sleep 1
  done
}
await_log 'Built '
original=$(cksum example.wasm)
cp guest/src/lib.rs "$fixture/original.rs"
printf '\nthis is not Rust;\n' >> guest/src/lib.rs
await_log 'could not compile'
test "$original" = "$(cksum example.wasm)"
cp "$fixture/original.rs" guest/src/lib.rs
printf '\n// watch-rebuilt\n' >> view.openui
count=0
until test "$original" != "$(cksum example.wasm)"; do
  count=$((count + 1))
  if [ "$count" -ge 60 ]; then tail -n 30 watch.log; exit 1; fi
  sleep 1
done
echo 'PASS: standalone Rust build, embedded document, spaces, failures, watch recovery'
count_before=$(grep -c 'Built ' watch.log)
printf '// newly added shared workspace source\n' > new-shared.rs
count=0
until [ "$(grep -c 'Built ' watch.log)" -gt "$count_before" ]; do
  count=$((count + 1))
  if [ "$count" -ge 60 ]; then tail -n 30 watch.log; exit 1; fi
  sleep 1
done
kill "$watcher"; wait "$watcher" || true; watcher=
mkdir "$fixture/game"
cp "$root/examples/starter-game/world.wit" "$fixture/game/"
cp -R "$project/deps" "$fixture/game/"
cp -R "$root/examples/starter-game/guest" "$fixture/game/guest"
DRUID_WIT_PATH="$fixture/game" "$project/build-rust.sh" "$fixture/game/guest/Cargo.toml" "$fixture/game/dist" --name=game
wasm-tools component wit "$fixture/game/dist/game.wasm" | grep 'export druid:openui/canvas-client;'
wasm-tools component wit "$fixture/game/dist/game.wasm" | grep 'export druid:openui/viewport-client;'
original=$(cksum "$fixture/game/dist/game.wasm")
if DRUID_WIT_PATH="$fixture/game" "$project/build-rust.sh" "$fixture/game/guest/Cargo.toml" "$fixture/game/dist" --name=game "--document=$project/view.openui"; then
  echo 'Canvas document unexpectedly accepted' >&2; exit 1
fi
test "$original" = "$(cksum "$fixture/game/dist/game.wasm")"
echo 'PASS: workspace additions, standalone canvas build, rejected canvas document retains output'
