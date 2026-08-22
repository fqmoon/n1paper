// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const mode = process.argv[2];
if (!['debug', 'release'].includes(mode)) {
  throw new Error('Usage: node scripts/verify-dist.mjs <debug|release>');
}

const dist = new URL('../dist/', import.meta.url);
const actualFiles = (await readdir(dist, { recursive: true })).sort();
const expectedFiles = mode === 'debug'
  ? ['n1paper.js', 'n1paper.js.map', 'n1paper.wasm']
  : ['n1paper.js', 'n1paper.wasm'];
if (JSON.stringify(actualFiles) !== JSON.stringify(expectedFiles)) {
  throw new Error(`Unexpected SDK dist files: ${actualFiles.join(', ')}`);
}

const javascript = await readFile(new URL('n1paper.js', dist), 'utf8');
if (javascript.includes('data:application/wasm')) {
  throw new Error('SDK JavaScript contains an inline WASM data URL');
}
const wasmUrlFallback = /new URL\(\s*(['"])n1paper\.wasm\1\s*,\s*import\.meta\.url\s*\)(?:\.toString\(\))?/;
if (wasmUrlFallback.test(javascript)) {
  throw new Error('SDK JavaScript contains the Emscripten import.meta.url WASM fallback');
}

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const builtWasm = await readFile(new URL(`../wasm/build/${mode}/n1paper.wasm`, import.meta.url));
const packagedWasm = await readFile(new URL('n1paper.wasm', dist));
if (digest(builtWasm) !== digest(packagedWasm)) {
  throw new Error('Packaged n1paper.wasm differs from the current Emscripten build');
}
