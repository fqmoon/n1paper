// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { readFile, readdir } from 'node:fs/promises';

const dist = new URL('../dist/', import.meta.url);
const files = await readdir(dist, { recursive: true });
const wasmFiles = files.filter((file) => file.endsWith('.wasm'));
if (wasmFiles.length !== 1) {
  throw new Error(`Expected one Demo WASM asset, found: ${wasmFiles.join(', ') || 'none'}`);
}

const javascriptFiles = files.filter((file) => file.endsWith('.js'));
const javascript = (await Promise.all(
  javascriptFiles.map((file) => readFile(new URL(file, dist), 'utf8')),
)).join('\n');
if (javascript.includes('data:application/wasm')) {
  throw new Error('Demo JavaScript contains an inline WASM data URL');
}
if (!javascript.includes(wasmFiles[0].split('/').at(-1))) {
  throw new Error(`Demo JavaScript does not reference ${wasmFiles[0]}`);
}
