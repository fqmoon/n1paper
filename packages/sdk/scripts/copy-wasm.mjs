// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { copyFile, mkdir } from 'node:fs/promises';

const mode = process.argv[2];
if (!['debug', 'release'].includes(mode)) {
  throw new Error('Usage: node scripts/copy-wasm.mjs <debug|release>');
}

const source = new URL(`../wasm/build/${mode}/n1paper-core.wasm`, import.meta.url);
const destination = new URL('../dist/n1paper-core.wasm', import.meta.url);

await mkdir(new URL('../dist/', import.meta.url), { recursive: true });
await copyFile(source, destination);
