#!/usr/bin/env bash
set -e

echo Build wasm files...


# build using the sub-directory build path
cmake --build packages/sdk/wasm/build

echo Copy wasm_core.js to packages/sdk/wasm
cp packages/sdk/wasm/build/wasm_core.js packages/sdk/wasm/

echo Build wasm files over.
