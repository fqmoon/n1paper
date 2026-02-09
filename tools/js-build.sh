#!/usr/bin/env bash

echo 构建 WASM + WebGPU 三角形项目...

dst="$PWD/dist"
echo Dist=$dst

echo generate html files...
cp ./src/index.html "$dst"

echo generate js files...
mkdir "$dst/js" -p
cp ./src/js/* "$dst/js"

echo Build html and js files over.
