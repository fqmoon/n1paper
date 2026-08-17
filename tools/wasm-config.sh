#!/usr/bin/env bash
set -e

echo Configure wasm project...
cd packages/sdk/wasm

# cmake config
SD_SDK_VERSION="$(node -p "require('../package.json').version")"
emcmake cmake -B build -DSD_APP_VERSION="$SD_SDK_VERSION"

# for clangd
envsubst < .clangd.in > .clangd

echo Configure wasm project over.
