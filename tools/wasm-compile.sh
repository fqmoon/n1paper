#!/usr/bin/env bash
set -e

echo Build wasm files...


# build using the sub-directory build path
cmake --build src/wasm/build

echo Copy wasm_core.js to src/wasm
cp src/wasm/build/wasm_core.js src/wasm/

echo Copy wasm_core.wasm to public/wasm
mkdir -p public/wasm
cp src/wasm/build/wasm_core.wasm public/wasm/

echo Build wasm files over.
