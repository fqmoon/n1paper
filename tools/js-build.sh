#!/usr/bin/env bash

echo 构建 WASM + WebGPU 三角形项目...

dst="$PWD/dist"
echo Dist=$dst

mkdir "$dst/js" -p
cp ./src/js/* "$dst/js"

cp index.html "$dst"

echo Build over.
