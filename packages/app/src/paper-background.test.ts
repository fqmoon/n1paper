// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import { scanShaderParameters } from 'n1paper';
import {
  newPaperOptions,
  PAPER_BACKGROUND_SHADER_SOURCE,
} from './paper-background';

test('新 Paper 描述为网格背景层加默认笔刷层，并选中笔刷层', () => {
  const options = newPaperOptions();

  expect(options.layers).toHaveLength(2);
  expect(options.layers?.[0]).toEqual({
    shaderSource: PAPER_BACKGROUND_SHADER_SOURCE,
  });
  expect(options.layers?.[1]).toEqual({});
  expect(options.activeLayerIndex).toBe(1);
});

test('网格纸颜色默认值由 Shader 自身声明', () => {
  const scanned = scanShaderParameters(PAPER_BACKGROUND_SHADER_SOURCE);
  expect(scanned.diagnostics).toEqual([]);
  expect(scanned.definitions.find((definition) => definition.name === 'n1_param_color'))
    .toMatchObject({ type: 'color', defaultValue: '#6B859EFF' });
});

test('每次返回独立的描述，调用方修改不会影响下一次新建', () => {
  const first = newPaperOptions();
  first.layers = [{ shaderSource: 'caller-owned shader' }];

  expect(newPaperOptions().layers).toHaveLength(2);
});
