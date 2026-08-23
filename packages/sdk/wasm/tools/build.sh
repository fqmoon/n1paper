#!/usr/bin/env bash
# SPDX-License-Identifier: MIT
# Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

set -e

MODE="${1:-}"
case "$MODE" in
  debug) CMAKE_BUILD_TYPE="Debug" ;;
  release) CMAKE_BUILD_TYPE="Release" ;;
  *)
    echo "Usage: $0 <debug|release>" >&2
    exit 1
    ;;
esac

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WASM_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
SDK_DIR="$(cd "$WASM_DIR/.." && pwd)"
BUILD_DIR="$WASM_DIR/build/$MODE"

echo "Configure $MODE WASM project..."
SDK_VERSION="$(node -p "require('$SDK_DIR/package.json').version")"
emcmake cmake -S "$WASM_DIR" -B "$BUILD_DIR" \
  -DCMAKE_BUILD_TYPE="$CMAKE_BUILD_TYPE" \
  -DSD_APP_VERSION="$SDK_VERSION"
envsubst < "$WASM_DIR/.clangd.in" > "$WASM_DIR/.clangd"

echo "Build $MODE WASM files..."
# The glue is post-processed after linking. Remove the generated outputs so a
# repeated build always recreates the unprocessed Emscripten artifacts first.
rm -f \
  "$BUILD_DIR/n1paper.js" "$BUILD_DIR/n1paper.wasm" \
  "$BUILD_DIR/n1paper-core.js" "$BUILD_DIR/n1paper-core.wasm"
cmake --build "$BUILD_DIR"
echo "$MODE WASM files built in $BUILD_DIR."
