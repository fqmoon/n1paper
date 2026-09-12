// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test, vi } from 'vitest';

import { applyShaderTemplateToActiveLayer } from './app';

function makePaper() {
  const firstMaterial = {
    getShaderApiVersion: vi.fn(() => 2),
    setShaderSource: vi.fn(async () => undefined),
  };
  const paper = {
    layers: {
      active: { getBrushMaterial: () => firstMaterial },
    },
    requestRender: vi.fn(),
  };
  return { firstMaterial, paper };
}

test('applies a template to the active Layer material and requests a render', async () => {
  const { firstMaterial, paper } = makePaper();
  const template = { shaderSource: 'template shader', shaderApiVersion: 2 };

  await applyShaderTemplateToActiveLayer(paper, template);

  expect(firstMaterial.setShaderSource).toHaveBeenCalledWith('template shader');
  expect(paper.requestRender).toHaveBeenCalledOnce();
});

test('does not request a render when template application fails', async () => {
  const { firstMaterial, paper } = makePaper();
  firstMaterial.setShaderSource.mockRejectedValueOnce(new Error('compile failed'));

  await expect(applyShaderTemplateToActiveLayer(paper, { shaderSource: 'invalid', shaderApiVersion: 2 }))
    .rejects.toThrow('compile failed');
  expect(paper.requestRender).not.toHaveBeenCalled();
});

test('rejects a template with a different Shader API version before mutation', async () => {
  const { firstMaterial, paper } = makePaper();

  await expect(applyShaderTemplateToActiveLayer(paper, { shaderSource: 'shader', shaderApiVersion: 1 }))
    .rejects.toThrow('Unsupported Shader API version: 1');
  expect(firstMaterial.setShaderSource).not.toHaveBeenCalled();
  expect(paper.requestRender).not.toHaveBeenCalled();
});
