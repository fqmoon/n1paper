#!/usr/bin/env bash

cd src/wasm

# cmake config
emcmake cmake -B build

# for clangd
envsubst < .clangd.in > .clangd
