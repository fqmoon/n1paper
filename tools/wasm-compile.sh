#!/usr/bin/env bash
set -e

echo Build wasm files...


# build using the sub-directory build path
cmake --build packages/sdk/wasm/build

echo Copy wasm_core.js to packages/sdk/wasm
cp packages/sdk/wasm/build/wasm_core.js packages/sdk/wasm/

echo Copy wasm_core.wasm to SDK source assets
mkdir -p packages/sdk/src/wasm
cp packages/sdk/wasm/build/wasm_core.wasm packages/sdk/src/wasm/

echo Build wasm files over.
