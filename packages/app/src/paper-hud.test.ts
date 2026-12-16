// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import { scanShaderParameters } from 'n1paper';
import { PAPER_HUD_SHADER_SOURCE } from './paper-hud';


test('HUD 默认开启独立 Pointer 开关，声明两支颜色、悬停半径、触摸视窗与跟随开关和按需重绘', () => {
  const scanned = scanShaderParameters(PAPER_HUD_SHADER_SOURCE);

  expect(scanned.diagnostics).toEqual([]);
  expect(scanned.parameters).toMatchObject({
    n1_animation_pointer: true,
    n1_animation_continuous: false,
  });
  expect(scanned.definitions).toHaveLength(8);
  expect(scanned.definitions[0]).toMatchObject({
    name: 'n1_param_draw_color',
    type: 'color',
    defaultValue: '#1AC7FFB3',
    control: 'color_picker',
    label: 'Drawing Color',
    label_zh_hans: '书写颜色',
    description: expect.stringMatching(/\S/),
    description_zh_hans: expect.stringMatching(/\S/),
  });
  expect(scanned.definitions[1]).toMatchObject({
    name: 'n1_param_erase_color',
    type: 'color',
    defaultValue: '#FF4D4DB3',
    control: 'color_picker',
    label: 'Erasing Color',
    label_zh_hans: '擦除颜色',
    description: expect.stringMatching(/\S/),
    description_zh_hans: expect.stringMatching(/\S/),
  });
  expect(scanned.definitions[2]).toMatchObject({
    name: 'n1_param_hover',
    type: 'bool',
    defaultValue: true,
    control: 'switch',
    label: 'Hover Ring',
    label_zh_hans: '悬停光圈',
    description: expect.stringMatching(/\S/),
    description_zh_hans: expect.stringMatching(/\S/),
  });
  expect(scanned.definitions[3]).toMatchObject({
    name: 'n1_param_hover_radius',
    type: 'f32',
    defaultValue: 20,
    min: 8,
    max: 100,
    label: 'Hover Radius',
    label_zh_hans: '悬停半径',
    description: expect.stringMatching(/\S/),
    description_zh_hans: expect.stringMatching(/\S/),
  });
  expect(scanned.definitions[4]).toMatchObject({
    name: 'n1_param_window',
    type: 'bool',
    defaultValue: true,
    control: 'switch',
    label: 'Touch Window',
    label_zh_hans: '触摸视窗',
    description: expect.stringMatching(/\S/),
    description_zh_hans: expect.stringMatching(/\S/),
  });
  expect(scanned.definitions[5]).toMatchObject({
    name: 'n1_param_window_follow',
    type: 'bool',
    defaultValue: false,
    control: 'switch',
    label: 'Follow Contact',
    label_zh_hans: '跟随触点',
    description: expect.stringMatching(/\S/),
    description_zh_hans: expect.stringMatching(/\S/),
  });
  expect(scanned.definitions[6]).toMatchObject({
    name: 'n1_param_window_size',
    type: 'f32',
    defaultValue: 150,
    min: 80,
    max: 280,
    label: 'Window Size',
    label_zh_hans: '视窗尺寸',
    description: expect.stringMatching(/\S/),
    description_zh_hans: expect.stringMatching(/\S/),
  });
  expect(scanned.definitions[7]).toMatchObject({
    name: 'n1_param_window_gap',
    type: 'f32',
    defaultValue: 8,
    min: 0,
    max: 40,
    label: 'Lift Gap',
    label_zh_hans: '离手间隙',
    description: expect.stringMatching(/\S/),
    description_zh_hans: expect.stringMatching(/\S/),
  });
});
