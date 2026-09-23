// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test, vi } from 'vitest';

import { applyShaderTemplateToActiveLayer, applyShaderTemplateWithEditor } from './app';

function makePaper() {
  const firstMaterial = {
    getShaderApiVersion: vi.fn(() => 5 as const),
    getShaderSource: vi.fn(() => 'material shader'),
    setShaderSource: vi.fn(async () => undefined),
    isUsingFallbackPipeline: vi.fn(() => false),
    getShaderCompilationDiagnostics: vi.fn(() => []),
  };
  const paper = {
    layers: {
      active: { getBrushMaterial: () => firstMaterial },
    },
    requestRender: vi.fn(),
  };
  return { firstMaterial, paper };
}

function makeEditor(target: { paperId: string; layerId: string }, dirty = false) {
  const session = {
    getSnapshot: vi.fn(() => ({ target })),
    isDirty: vi.fn(() => dirty),
    reset: vi.fn(),
  };
  return {
    session,
    target,
    confirmOverwrite: vi.fn(() => true),
  };
}

test('applies a template to the active Layer material and requests a render', async () => {
  const { firstMaterial, paper } = makePaper();
  const template = { shaderSource: 'template shader', shaderApiVersion: 5 };

  await applyShaderTemplateToActiveLayer(paper, template);

  expect(firstMaterial.setShaderSource).toHaveBeenCalledWith('template shader');
  expect(paper.requestRender).toHaveBeenCalledOnce();
});

test('reports a fallback result when a template source is applied through the default pipeline', async () => {
  const { firstMaterial, paper } = makePaper();
  firstMaterial.isUsingFallbackPipeline.mockReturnValue(true);

  await expect(applyShaderTemplateToActiveLayer(paper, { shaderSource: 'invalid', shaderApiVersion: 5 }))
    .resolves.toEqual({ usingFallbackPipeline: true });
  expect(paper.requestRender).toHaveBeenCalledOnce();
});

test('does not request a render when template application fails', async () => {
  const { firstMaterial, paper } = makePaper();
  firstMaterial.setShaderSource.mockRejectedValueOnce(new Error('compile failed'));

  await expect(applyShaderTemplateToActiveLayer(paper, { shaderSource: 'invalid', shaderApiVersion: 5 }))
    .rejects.toThrow('compile failed');
  expect(paper.requestRender).not.toHaveBeenCalled();
});

test('applies a template with a different Shader API version and warns', async () => {
  const { firstMaterial, paper } = makePaper();
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const template = { shaderSource: 'legacy', shaderApiVersion: 2 };

  await applyShaderTemplateToActiveLayer(paper, template);

  expect(warning).toHaveBeenCalledWith(expect.stringContaining('API v2'));
  expect(firstMaterial.setShaderSource).toHaveBeenCalledWith('legacy');
  expect(firstMaterial.getShaderApiVersion()).toBe(5);
  expect(template.shaderApiVersion).toBe(2);
  expect(paper.requestRender).toHaveBeenCalledOnce();
});

test('asks before overwriting a dirty Editor session and cancels without a write', async () => {
  const { firstMaterial, paper } = makePaper();
  const editor = makeEditor({ paperId: 'paper-1', layerId: 'layer-1' }, true);
  editor.confirmOverwrite.mockReturnValue(false);

  await expect(applyShaderTemplateWithEditor(paper, { shaderSource: 'template', shaderApiVersion: 5 }, editor))
    .resolves.toBe(false);

  expect(editor.confirmOverwrite).toHaveBeenCalledOnce();
  expect(firstMaterial.setShaderSource).not.toHaveBeenCalled();
  expect(firstMaterial.getShaderSource).not.toHaveBeenCalled();
  expect(editor.session.reset).not.toHaveBeenCalled();
  expect(paper.requestRender).not.toHaveBeenCalled();
});

test('resets a matching Editor from the written Material source while retaining the current Material version', async () => {
  const { firstMaterial, paper } = makePaper();
  firstMaterial.getShaderSource.mockReturnValue('material source after write');
  const editor = makeEditor({ paperId: 'paper-1', layerId: 'layer-1' });

  await expect(applyShaderTemplateWithEditor(paper, { shaderSource: 'template', shaderApiVersion: 2 }, editor))
    .resolves.toBe(true);

  expect(firstMaterial.setShaderSource).toHaveBeenCalledWith('template');
  expect(firstMaterial.getShaderApiVersion()).toBe(5);
  expect(firstMaterial.getShaderSource).toHaveBeenCalledOnce();
  expect(editor.session.reset).toHaveBeenCalledWith('material source after write');
});

test('preserves Editor state when template writing fails', async () => {
  const { firstMaterial, paper } = makePaper();
  firstMaterial.setShaderSource.mockRejectedValueOnce(new Error('compile failed'));
  const editor = makeEditor({ paperId: 'paper-1', layerId: 'layer-1' });

  await expect(applyShaderTemplateWithEditor(paper, { shaderSource: 'invalid', shaderApiVersion: 5 }, editor))
    .rejects.toThrow('compile failed');

  expect(firstMaterial.getShaderSource).not.toHaveBeenCalled();
  expect(editor.session.reset).not.toHaveBeenCalled();
});

test('does not confirm or reset when the Editor targets a different Layer', async () => {
  const { firstMaterial, paper } = makePaper();
  const editor = makeEditor({ paperId: 'paper-1', layerId: 'editor-layer' }, true);
  editor.target = { paperId: 'paper-1', layerId: 'active-layer' };

  await applyShaderTemplateWithEditor(paper, { shaderSource: 'template', shaderApiVersion: 5 }, editor);

  expect(editor.confirmOverwrite).not.toHaveBeenCalled();
  expect(firstMaterial.setShaderSource).toHaveBeenCalledWith('template');
  expect(firstMaterial.getShaderSource).toHaveBeenCalledOnce();
  expect(editor.session.reset).not.toHaveBeenCalled();
});

test('does not reset if the Editor target changes during application', async () => {
  const { firstMaterial, paper } = makePaper();
  const editor = makeEditor({ paperId: 'paper-1', layerId: 'layer-1' });
  editor.session.getSnapshot
    .mockReturnValueOnce({ target: { paperId: 'paper-1', layerId: 'layer-1' } })
    .mockReturnValueOnce({ target: { paperId: 'paper-1', layerId: 'layer-2' } });

  await applyShaderTemplateWithEditor(paper, { shaderSource: 'template', shaderApiVersion: 5 }, editor);

  expect(firstMaterial.getShaderSource).toHaveBeenCalledOnce();
  expect(editor.session.reset).not.toHaveBeenCalled();
});
