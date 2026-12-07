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
const declarationFiles = [
  'brush-material.d.ts',
  'brush.d.ts',
  'canvas-present.d.ts',
  'color.d.ts',
  'n1paper-core.d.ts',
  'index.d.ts',
  'layer.d.ts',
  'layer-compositor.d.ts',
  'layer-id.d.ts',
  'layer-manager.d.ts',
  'n1paper.d.ts',
  'paper-animation.d.ts',
  'paper-layer.d.ts',
  'paper-layers.d.ts',
  'paper-file',
  'paper-file/container.d.ts',
  'paper-file/layer-file.d.ts',
  'paper-file/paper-file.d.ts',
  'pointer-state.d.ts',
  'render-context.d.ts',
  'render-scheduler.d.ts',
  'runtime-types.d.ts',
  'shader-abi.d.ts',
  'shader-parameter-recovery.d.ts',
  'shader-stage-uniform.d.ts',
  'spatial-gpu-object.d.ts',
  'strokes-gpu-object.d.ts',
  'viewer.d.ts',
  'webgpu-renderer.d.ts',
  'webgpu-unavailable-error.d.ts',
];
const expectedFiles = mode === 'debug'
  ? [...declarationFiles, 'n1paper-core.wasm', 'n1paper.js', 'n1paper.js.map', 'shader-api.md', 'shader-api.zh.md'].sort()
  : [...declarationFiles, 'n1paper-core.wasm', 'n1paper.js', 'shader-api.md', 'shader-api.zh.md'].sort();
if (JSON.stringify(actualFiles) !== JSON.stringify(expectedFiles)) {
  throw new Error(`Unexpected SDK dist files: ${actualFiles.join(', ')}`);
}

const javascript = await readFile(new URL('n1paper.js', dist), 'utf8');
if (javascript.includes('data:application/wasm')) {
  throw new Error('SDK JavaScript contains an inline WASM data URL');
}
const wasmUrlFallback = /new URL\(\s*(['"])n1paper-core\.wasm\1\s*,\s*import\.meta\.url\s*\)(?:\.toString\(\))?/;
if (wasmUrlFallback.test(javascript)) {
  throw new Error('SDK JavaScript contains the Emscripten import.meta.url WASM fallback');
}

// The bundle bakes the manifest version at build time, so ask the artifact what
// it reports instead of assuming it matches: a dist left over from an older
// manifest would otherwise ship under a new npm version, and the only surface
// that could notice is a page whose bundle never ran.
const { N1Paper } = await import(new URL('../dist/n1paper.js', import.meta.url));
const manifestVersion = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version;
if (N1Paper.version !== manifestVersion) {
  throw new Error(`Packaged SDK reports version ${N1Paper.version} but package.json declares ${manifestVersion}`);
}

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const builtWasm = await readFile(new URL(`../wasm/build/${mode}/n1paper-core.wasm`, import.meta.url));
const packagedWasm = await readFile(new URL('n1paper-core.wasm', dist));
if (digest(builtWasm) !== digest(packagedWasm)) {
  throw new Error('Packaged n1paper-core.wasm differs from the current Emscripten build');
}
