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

test('StrokePoint C layout, PNTS stride/version, and Shader API fields remain unchanged', () => {
  expect(pointHeader).toContain('offsetof(StrokePoint, reference_radius) == 8');
  expect(pointHeader).toContain('offsetof(StrokePoint, color) == 12');
  expect(pointHeader).toContain('offsetof(StrokePoint, pressure) == 16');
  expect(pointHeader).toContain('offsetof(StrokePoint, tilt) == 20');
  expect(pointHeader).toContain('offsetof(StrokePoint, ori) == 24');
  expect(pointHeader).toContain('offsetof(StrokePoint, timestamp_us) == 32');
  expect(pointHeader).toContain('offsetof(StrokePoint, viewport_speed) == 40');
  expect(pointHeader).toContain('sizeof(StrokePoint) == 48');

  const exposedPoint = abiPrelude.slice(abiPrelude.indexOf('struct N1Point {'), abiPrelude.indexOf('\n}', abiPrelude.indexOf('struct N1Point {')) + 2);
  expect(exposedPoint).toContain('position: vec2f');
  expect(exposedPoint).toContain('referenceRadius: f32');
  expect(exposedPoint).toContain('pressure: f32');
  expect(exposedPoint).toContain('tilt: f32');
  expect(exposedPoint).toContain('orientation: f32');
  expect(exposedPoint).toContain('color: vec4f');
  expect(exposedPoint).toContain('time: vec2<u32>');
  expect(exposedPoint).toContain('viewportSpeed: f32');
  expect([...exposedPoint.matchAll(/^\s*([A-Za-z_]\w*):/gm)].map((match) => match[1]))
    .toEqual(['position', 'referenceRadius', 'pressure', 'tilt', 'orientation', 'color', 'time', 'viewportSpeed']);

  const internalPointStart = abiPrelude.indexOf('struct N1InternalStrokePoint {');
  const internalPoint = abiPrelude.slice(internalPointStart, abiPrelude.indexOf('\n}', internalPointStart) + 2);
  expect([...internalPoint.matchAll(/^\s*([A-Za-z_]\w*):/gm)].map((match) => match[1]))
    .toEqual(['x', 'y', 'referenceRadius', 'color', 'pressure', 'tilt', 'orientation', '_padding', 'time', 'viewport_speed', '_tail_padding']);

  expect(layerCodec).toContain('const POINTS_STRIDE = 48;');
  expect(layerCodec).toContain('const POINTS_VERSION = 3;');
  expect(shaderAbi).toContain('export const SHADER_API_VERSION = 4 as const;');
});
