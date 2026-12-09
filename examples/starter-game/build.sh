#!/bin/sh
# Build directly from the SDK checkout without Node/npm.
set -eu
root=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
exec "$root/packages/client/build-rust.sh" "$@" "--wit=$root/examples/starter-game/world.wit"
