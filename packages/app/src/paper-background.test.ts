// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import { DEFAULT_WGSL_SOURCE, scanShaderParameters } from 'n1paper';
import {
  newPaperOptions,
  PAPER_BACKGROUND_SHADER_SOURCE,
} from './paper-background';
import { PAPER_HUD_SHADER_SOURCE } from './paper-hud';


test('新 Paper 描述为网格背景、水性笔和顶层HUD，并选中笔刷层', () => {
  const options = newPaperOptions();

  expect(options.layers).toHaveLength(3);
  expect(options.layers?.[0]).toEqual({
    shaderSource: PAPER_BACKGROUND_SHADER_SOURCE,
  });
  expect(options.layers?.[1]).toEqual({});
  expect(options.layers?.[2]).toEqual({ shaderSource: PAPER_HUD_SHADER_SOURCE });
  expect(options.activeLayerIndex).toBe(1);
});

test('网格纸只声明颜色、细分数和默认关闭的无级开关', () => {
  const scanned = scanShaderParameters(PAPER_BACKGROUND_SHADER_SOURCE);
  expect(scanned.diagnostics).toEqual([]);
  // The stroke declaration is metadata, not a custom parameter definition.
  expect(scanned.metadata.acceptStrokes).toBe(false);
  expect(scanned.definitions).toHaveLength(3);
  expect(scanned.definitions[0]).toMatchObject({
    name: 'n1_param_color',
    type: 'color',
    defaultValue: '#6B859E18',
    control: 'color_picker',
    label: 'Color',
    label_zh_hans: '颜色',
    description: expect.stringMatching(/\S/),
    description_zh_hans: expect.stringMatching(/\S/),
  });
  expect(scanned.definitions[1]).toMatchObject({
    name: 'n1_param_subdivisions',
    type: 'i32',
    defaultValue: 10,
    control: 'number',
    min: 1,
    max: 20,
    label: 'Subdivisions',
    label_zh_hans: '细分数',
    description: expect.stringMatching(/\S/),
    description_zh_hans: expect.stringMatching(/\S/),
  });
  expect(scanned.definitions[2]).toMatchObject({
    name: 'n1_param_continuous',
    type: 'bool',
    defaultValue: false,
    control: 'switch',
    label: 'Continuous',
    label_zh_hans: '无级',
    description: expect.stringMatching(/\S/),
    description_zh_hans: expect.stringMatching(/\S/),
  });
});

test('新建 Paper 的 HUD 层同样不使用本层笔画，普通笔刷源码缺省为使用笔画', () => {
  const pointerRing = scanShaderParameters(PAPER_HUD_SHADER_SOURCE);
  expect(pointerRing.diagnostics).toEqual([]);
  expect(pointerRing.metadata.acceptStrokes).toBe(false);
  // The parameter inventory belongs to paper-hud.test.ts; a copy of the count
  // here only went stale whenever the HUD grew a control.
  // Existing user Shaders without the declaration keep the drawing Layer default.
  expect(scanShaderParameters(DEFAULT_WGSL_SOURCE).metadata.acceptStrokes).toBe(true);
});

test('每次返回独立的描述，调用方修改不会影响下一次新建', () => {
  const first = newPaperOptions();
  first.layers = [{ shaderSource: 'caller-owned shader' }];

  expect(newPaperOptions().layers).toHaveLength(3);
});
