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

test('网格纸只声明主线颜色和大格细分数两个用户参数', () => {
  const scanned = scanShaderParameters(PAPER_BACKGROUND_SHADER_SOURCE);
  expect(scanned.diagnostics).toEqual([]);
  expect(scanned.definitions).toHaveLength(2);
  expect(scanned.definitions[0]).toMatchObject({
    name: 'n1_param_color',
    type: 'color',
    defaultValue: '#6B859E18',
    control: 'color_picker',
  });
  expect(scanned.definitions[1]).toMatchObject({
    name: 'n1_param_subdivisions',
    type: 'i32',
    defaultValue: 10,
    control: 'slider',
    min: 1,
    max: 20,
  });
});

test('每次返回独立的描述，调用方修改不会影响下一次新建', () => {
  const first = newPaperOptions();
  first.layers = [{ shaderSource: 'caller-owned shader' }];

  expect(newPaperOptions().layers).toHaveLength(2);
});
