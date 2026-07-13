#!/usr/bin/env bash
set -e

SCRIPT_DIR="$(cd "$(dirname "$BASH_SOURCE")" && pwd)"
echo 脚本目录为 $SCRIPT_DIR

"$SCRIPT_DIR/wasm-config.sh" && "$SCRIPT_DIR/wasm-compile.sh"
npx vite build
echo Build all over.
