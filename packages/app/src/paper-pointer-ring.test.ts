// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import { scanShaderParameters } from 'n1paper';
import { PAPER_POINTER_RING_SHADER_SOURCE } from './paper-pointer-ring';

test('指针光圈默认开启独立 Pointer 开关，声明可调半径、颜色和按需重绘', () => {
  const scanned = scanShaderParameters(PAPER_POINTER_RING_SHADER_SOURCE);

  expect(scanned.diagnostics).toEqual([]);
  expect(scanned.parameters).toMatchObject({
    n1_animation_pointer: true,
    n1_animation_continuous: false,
  });
  expect(scanned.definitions).toHaveLength(3);
  expect(scanned.definitions[0]).toMatchObject({
    name: 'n1_param_pointer',
    type: 'bool',
    defaultValue: true,
    control: 'switch',
    label: '指针',
    description: expect.stringMatching(/\S/),
  });
  expect(scanned.definitions[1]).toMatchObject({
    name: 'n1_param_pointer_radius',
    type: 'f32',
    defaultValue: 20,
    min: 8,
    max: 100,
    label: '半径',
    description: expect.stringMatching(/\S/),
  });
  expect(scanned.definitions[2]).toMatchObject({
    name: 'n1_param_pointer_color',
    type: 'color',
    defaultValue: '#1AC7FFB3',
    control: 'color_picker',
    label: '颜色',
    description: expect.stringMatching(/\S/),
  });
});
