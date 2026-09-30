// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test, vi } from 'vitest';
import {
  installPaperBackground,
  PAPER_BACKGROUND_COLOR,
  PAPER_BACKGROUND_SHADER_SOURCE,
} from './paper-background';

function makeFreshPaper() {
  const setShaderSource = vi.fn(async () => undefined);
  const setColor = vi.fn();
  const paper = {
    layers: {
      items: [{ setColor, getBrushMaterial: () => ({ setShaderSource }) }],
    },
  };
  return { paper, setColor, setShaderSource };
}

test('fresh Paper 的背景 Layer 获得网格颜色与网格 shader', async () => {
  const { paper, setColor, setShaderSource } = makeFreshPaper();

  await installPaperBackground(paper);

  expect(setColor).toHaveBeenCalledWith(PAPER_BACKGROUND_COLOR);
  expect(setShaderSource).toHaveBeenCalledWith(PAPER_BACKGROUND_SHADER_SOURCE);
  expect(PAPER_BACKGROUND_SHADER_SOURCE).toContain('n1_fragment_main');
});

test('缺少背景 Layer 的 Paper 拒绝安装', async () => {
  const { paper } = makeFreshPaper();
  paper.layers.items = [];

  await expect(installPaperBackground(paper)).rejects.toThrow('background Layer');
});
