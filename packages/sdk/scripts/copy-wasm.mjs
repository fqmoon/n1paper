// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { copyFile, mkdir } from 'node:fs/promises';

const source = new URL('../wasm/build/wasm_core.wasm', import.meta.url);
const destination = new URL('../dist/n1paper.wasm', import.meta.url);

await mkdir(new URL('../dist/', import.meta.url), { recursive: true });
await copyFile(source, destination);
