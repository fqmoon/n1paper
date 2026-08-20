#!/usr/bin/env bash
# SPDX-License-Identifier: MIT
# Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WASM_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
SDK_DIR="$(cd "$WASM_DIR/.." && pwd)"
BUILD_DIR="$WASM_DIR/build"

echo Configure WASM project...
SDK_VERSION="$(node -p "require('$SDK_DIR/package.json').version")"
emcmake cmake -S "$WASM_DIR" -B "$BUILD_DIR" -DSD_APP_VERSION="$SDK_VERSION"
envsubst < "$WASM_DIR/.clangd.in" > "$WASM_DIR/.clangd"

echo Build WASM files...
cmake --build "$BUILD_DIR"
cp "$BUILD_DIR/wasm_core.js" "$WASM_DIR/wasm_core.js"
echo Build WASM files over.
