#!/usr/bin/env bash
set -e

SCRIPT_DIR="$(cd "$(dirname "$BASH_SOURCE")" && pwd)"
echo 脚本目录为 $SCRIPT_DIR

"$SCRIPT_DIR/js-build.sh"
"$SCRIPT_DIR/wasm-config.sh" && "$SCRIPT_DIR/wasm-compile.sh"
echo Build all over.
