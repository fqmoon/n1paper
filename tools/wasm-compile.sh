#!/usr/bin/env bash

dst="$PWD/dist"

cd src/wasm

# make
cmake --build build

echo Copy wasm_core files to "$dst/wasm"
mkdir "$dst/wasm" -p
cp build/wasm_core.* "$dst/wasm"
