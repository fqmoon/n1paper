// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

const source = (path) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
const pointHeader = source('../wasm/src/stroke_point.h');
const abiPrelude = source('../src/shader-abi-prelude.wgsl');
const layerCodec = source('../src/paper-file/layer-file.ts');
const shaderAbi = source('../src/shader-abi.ts');

test('StrokePoint C layout, PNTS v4 stride, and Shader API v18 fields agree', () => {
  expect(pointHeader).toContain('offsetof(StrokePoint, radius) == 8');
  expect(pointHeader).toContain('sizeof(StrokePoint) == 12');

  const exposedPoint = abiPrelude.slice(abiPrelude.indexOf('struct N1Point {'), abiPrelude.indexOf('\n}', abiPrelude.indexOf('struct N1Point {')) + 2);
  expect(exposedPoint).toContain('position: vec2f');
  expect(exposedPoint).toContain('radius: f32');
  expect([...exposedPoint.matchAll(/^\s*([A-Za-z_]\w*):/gm)].map((match) => match[1]))
    .toEqual(['position', 'radius']);

  const internalPointStart = abiPrelude.indexOf('struct N1InternalStrokePoint {');
  const internalPoint = abiPrelude.slice(internalPointStart, abiPrelude.indexOf('\n}', internalPointStart) + 2);
  expect([...internalPoint.matchAll(/^\s*([A-Za-z_]\w*):/gm)].map((match) => match[1]))
    .toEqual(['x', 'y', 'radius']);
  expect(abiPrelude).not.toContain('n1_layer_color');
  expect(abiPrelude).toContain('fn n1_real_time() -> vec2<u32>');
  expect(abiPrelude).toContain('fn n1_animation_time() -> vec2<u32>');
  expect(abiPrelude).not.toContain('fn n1_time()');
  expect(abiPrelude).toContain('fn n1_layer_is_active() -> bool');
  expect(abiPrelude).not.toContain('fn n1_active_layer_index()');
  expect(abiPrelude).not.toContain('active_layer_index:');

  expect(layerCodec).toContain('const POINTS_STRIDE = 12;');
  expect(layerCodec).toContain('const POINTS_VERSION = 4;');
  expect(shaderAbi).toContain('export const SHADER_API_VERSION = 20 as const;');
  expect(shaderAbi).toContain('export const COMPATIBLE_SHADER_API_VERSION = 20 as const;');
});
