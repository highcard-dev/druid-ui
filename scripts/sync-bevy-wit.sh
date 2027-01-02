#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/../packages"
dest=bevy-druid/wit/deps
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
mkdir -p "$stage/openui"
cp client/wit/*.wit "$stage/openui/"
cp -R client/wit/deps/. "$stage/"
if [[ ${1:-} == --check ]]; then
    diff -ru "$dest" "$stage"
else
    mkdir -p "$dest"
    cp -R "$stage/." "$dest/"
    diff -ru "$dest" "$stage"
fi
