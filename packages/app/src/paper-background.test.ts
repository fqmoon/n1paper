// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import {
  newPaperOptions,
  PAPER_BACKGROUND_COLOR,
  PAPER_BACKGROUND_SHADER_SOURCE,
} from './paper-background';

test('新 Paper 描述为网格背景层加默认笔刷层，并选中笔刷层', () => {
  const options = newPaperOptions();

  expect(options.layers).toHaveLength(2);
  expect(options.layers?.[0]).toEqual({
    shaderSource: PAPER_BACKGROUND_SHADER_SOURCE,
    parameterValues: { n1_param_color: PAPER_BACKGROUND_COLOR },
  });
  expect(options.layers?.[1]).toEqual({});
  expect(options.activeLayerIndex).toBe(1);
});

test('每次返回独立的描述，调用方修改不会影响下一次新建', () => {
  const first = newPaperOptions();
  first.layers = [{ parameterValues: { n1_param_color: '#000000FF' } }];

  expect(newPaperOptions().layers).toHaveLength(2);
});
