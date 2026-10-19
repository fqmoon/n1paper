// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { SHADER_API_VERSION } from 'n1paper';

import { expect, test, vi } from 'vitest';

import { applyShaderTemplateToActiveLayer, applyShaderTemplateWithEditor } from './app';
import { applyShaderTemplateToTargetWithEditor } from './shader-editor/apply-shader-template';

function makePaper() {
  const firstMaterial = {
    getShaderApiVersion: vi.fn(() => SHADER_API_VERSION),
    getShaderSource: vi.fn(() => 'material shader'),
    setShaderSource: vi.fn(async (): Promise<void> => undefined),
    isUsingFallbackPipeline: vi.fn(() => false),
    getShaderCompilationDiagnostics: vi.fn(() => []),
    getShaderParameterWarnings: () => [],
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
  const snapshot = { target };
  const session = {
    getSnapshot: vi.fn(() => snapshot),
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
  const template = { shaderSource: 'template shader', shaderApiVersion: 8 };

  await applyShaderTemplateToActiveLayer(paper, template);

  expect(firstMaterial.setShaderSource).toHaveBeenCalledWith('template shader');
  expect(paper.requestRender).toHaveBeenCalledOnce();
});

test('reports a fallback result when a template source is applied through the default pipeline', async () => {
  const { firstMaterial, paper } = makePaper();
  firstMaterial.isUsingFallbackPipeline.mockReturnValue(true);

  await expect(applyShaderTemplateToActiveLayer(paper, { shaderSource: 'invalid', shaderApiVersion: 8 }))
    .resolves.toEqual({ usingFallbackPipeline: true });
  expect(paper.requestRender).toHaveBeenCalledOnce();
});

test('does not request a render when template application fails', async () => {
  const { firstMaterial, paper } = makePaper();
  firstMaterial.setShaderSource.mockRejectedValueOnce(new Error('compile failed'));

  await expect(applyShaderTemplateToActiveLayer(paper, { shaderSource: 'invalid', shaderApiVersion: 8 }))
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
  expect(firstMaterial.getShaderApiVersion()).toBe(SHADER_API_VERSION);
  expect(template.shaderApiVersion).toBe(2);
  expect(paper.requestRender).toHaveBeenCalledOnce();
});

test('asks before overwriting a dirty Editor session and cancels without a write', async () => {
  const { firstMaterial, paper } = makePaper();
  const editor = makeEditor({ paperId: 'paper-1', layerId: 'layer-1' }, true);
  editor.confirmOverwrite.mockReturnValue(false);

  await expect(applyShaderTemplateWithEditor(paper, { shaderSource: 'template', shaderApiVersion: 8 }, editor))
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
  expect(firstMaterial.getShaderApiVersion()).toBe(SHADER_API_VERSION);
  expect(firstMaterial.getShaderSource).toHaveBeenCalledOnce();
  expect(editor.session.reset).toHaveBeenCalledWith('material source after write');
});

test('preserves Editor state when template writing fails', async () => {
  const { firstMaterial, paper } = makePaper();
  firstMaterial.setShaderSource.mockRejectedValueOnce(new Error('compile failed'));
  const editor = makeEditor({ paperId: 'paper-1', layerId: 'layer-1' });

  await expect(applyShaderTemplateWithEditor(paper, { shaderSource: 'invalid', shaderApiVersion: 8 }, editor))
    .rejects.toThrow('compile failed');

  expect(firstMaterial.getShaderSource).not.toHaveBeenCalled();
  expect(editor.session.reset).not.toHaveBeenCalled();
});

test('does not confirm or reset when the Editor targets a different Layer', async () => {
  const { firstMaterial, paper } = makePaper();
  const editor = makeEditor({ paperId: 'paper-1', layerId: 'editor-layer' }, true);
  editor.target = { paperId: 'paper-1', layerId: 'active-layer' };

  await applyShaderTemplateWithEditor(paper, { shaderSource: 'template', shaderApiVersion: 8 }, editor);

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

  await applyShaderTemplateWithEditor(paper, { shaderSource: 'template', shaderApiVersion: 8 }, editor);

  expect(firstMaterial.getShaderSource).toHaveBeenCalledOnce();
  expect(editor.session.reset).not.toHaveBeenCalled();
});


test.each(['layer', 'session', 'draft', 'paper'])('cancels an overwrite if %s changes while confirmation is pending', async (change) => {
  const { firstMaterial, paper } = makePaper();
  const target = { paperId: 'paper-1', layerId: 'layer-1' };
  let snapshot = { target, draft: 'draft', committedSource: 'source' };
  let resolve!: (confirmed: boolean) => void;
  let current = true;
  const editor = {
    session: { getSnapshot: () => snapshot, isDirty: () => true, reset: vi.fn() }, target,
    confirmOverwrite: () => new Promise<boolean>((done) => { resolve = done; }),
    isCurrent: () => current,
  };
  const applying = applyShaderTemplateWithEditor(paper, { shaderSource: 'template', shaderApiVersion: 8 }, editor);
  expect(firstMaterial.setShaderSource).not.toHaveBeenCalled();
  if (change === 'paper') current = false;
  if (change === 'layer') paper.layers.active = { getBrushMaterial: () => firstMaterial };
  if (change === 'session') snapshot = { ...snapshot, target: { ...target } };
  if (change === 'draft') snapshot = { ...snapshot, draft: 'new draft' };
  resolve(true);
  await expect(applying).resolves.toBe(false);
  expect(firstMaterial.setShaderSource).not.toHaveBeenCalled();
  expect(editor.session.reset).not.toHaveBeenCalled();
});

test('awaits confirmation and applies the selected template snapshot', async () => {
  const { firstMaterial, paper } = makePaper();
  const editor = makeEditor({ paperId: 'paper-1', layerId: 'layer-1' }, true);
  let resolve!: (confirmed: boolean) => void;
  const template = { shaderSource: 'selected', shaderApiVersion: 8 };
  const applying = applyShaderTemplateWithEditor(paper, template, {
    ...editor, confirmOverwrite: () => new Promise<boolean>((done) => { resolve = done; }),
  });
  expect(firstMaterial.setShaderSource).not.toHaveBeenCalled();
  template.shaderSource = 'changed';
  resolve(true);
  await expect(applying).resolves.toBe(true);
  expect(firstMaterial.setShaderSource).toHaveBeenCalledWith('selected');
  expect(editor.session.reset).toHaveBeenCalledOnce();
});

test('does not synchronize an Editor reopened on the same target during writing', async () => {
  const { firstMaterial, paper } = makePaper();
  let finish!: () => void;
  firstMaterial.setShaderSource.mockImplementation(() => new Promise<void>((resolve) => { finish = resolve; }));
  const editor = makeEditor({ paperId: 'paper-1', layerId: 'layer-1' });
  const applying = applyShaderTemplateWithEditor(paper, { shaderSource: 'template', shaderApiVersion: 8 }, editor);
  editor.session.getSnapshot.mockReturnValue({ target: { ...editor.target } });
  finish();
  await expect(applying).resolves.toBe(true);
  expect(firstMaterial.setShaderSource).toHaveBeenCalledOnce();
  expect(editor.session.reset).not.toHaveBeenCalled();
});

test('explicit template target writes only the nonactive Material and ignores Active Layer changes during confirmation', async () => {
  const { paper, firstMaterial } = makePaper();
  const material = { ...firstMaterial, setShaderSource: vi.fn(async (_source: string) => {}), getShaderSource: vi.fn(() => 'layer 3 applied') };
  const target = { paperId: 'paper-1', layerId: 'layer-3' };
  const editor = makeEditor(target, true);
  let confirm!: (accepted: boolean) => void;
  const applying = applyShaderTemplateToTargetWithEditor({ paper, material, isCurrent: () => true }, { shaderSource: 'layer 3 template', shaderApiVersion: 3 }, {
    ...editor, confirmOverwrite: () => new Promise<boolean>((resolve) => { confirm = resolve; }),
  });
  paper.layers.active = { getBrushMaterial: () => firstMaterial };
  confirm(true);
  await expect(applying).resolves.toBe(true);
  expect(material.setShaderSource).toHaveBeenCalledExactlyOnceWith('layer 3 template');
  expect(firstMaterial.setShaderSource).not.toHaveBeenCalled();
  expect(editor.session.reset).toHaveBeenCalledWith('layer 3 applied');
});

test.each(['before', 'confirmation', 'stroke', 'compilation'] as const)('invalid explicit target stops before further work: %s', async (stage) => {
  const { paper, firstMaterial: material } = makePaper();
  let current = stage !== 'before';
  const target = { paperId: 'paper-1', layerId: 'layer-3' };
  const editor = makeEditor(target, stage === 'confirmation');
  let confirm!: (accepted: boolean) => void;
  let finish!: () => void;
  if (stage === 'compilation') material.setShaderSource.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
  const applying = applyShaderTemplateToTargetWithEditor({ paper, material, isCurrent: () => current }, { shaderSource: 'template', shaderApiVersion: 3 }, {
    ...editor,
    confirmOverwrite: () => new Promise<boolean>((resolve) => { confirm = resolve; }),
    beforeApply: () => { if (stage === 'stroke') current = false; },
  });
  if (stage === 'confirmation') { current = false; confirm(true); }
  if (stage === 'compilation') { current = false; finish(); }
  await expect(applying).resolves.toBe(false);
  expect(material.setShaderSource).toHaveBeenCalledTimes(stage === 'compilation' ? 1 : 0);
  expect(material.getShaderSource).not.toHaveBeenCalled();
  expect(editor.session.reset).not.toHaveBeenCalled();
  expect(paper.requestRender).not.toHaveBeenCalled();
});
