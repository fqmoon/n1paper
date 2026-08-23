// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const wasmModes = new Set(['debug', 'release']);
const wasmUrlFallback = /new URL\(\s*(['"])n1paper-core\.wasm\1\s*,\s*import\.meta\.url\s*\)(?:\.toString\(\))?/g;

export function postProcessGlue(source, fileName = 'Emscripten glue') {
  const matches = [...source.matchAll(wasmUrlFallback)];
  if (matches.length !== 1) {
    throw new Error(`Expected exactly one WASM URL fallback in ${fileName}, found ${matches.length}`);
  }
  return source.replace(wasmUrlFallback, "'n1paper-core.wasm'");
}

async function main() {
  const mode = process.argv[2];
  if (!wasmModes.has(mode)) {
    throw new Error('Usage: node scripts/post-process-glue.mjs <debug|release>');
  }

  const glue = new URL(`../wasm/build/${mode}/n1paper-core.js`, import.meta.url);
  const fileName = fileURLToPath(glue);
  const source = await readFile(glue, 'utf8');
  const processed = postProcessGlue(source, fileName);
  await writeFile(glue, processed);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
