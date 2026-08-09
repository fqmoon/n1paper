#!/usr/bin/env bash
set -e

echo Configure wasm project...
cd src/wasm

# cmake config
emcmake cmake -B build

# for clangd
envsubst < .clangd.in > .clangd

echo Configure wasm project over.
