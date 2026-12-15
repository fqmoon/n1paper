// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { isCompatibleShaderApiVersion, type BrushMaterial } from 'n1paper';
import type { ShaderTemplate } from '../templates/shader-template';
import type { ShaderTemplateApplyResult } from '../template-library';
import type { ShaderTarget } from './contracts';

type ShaderTemplateMaterial = Pick<BrushMaterial, 'getShaderApiVersion' | 'getShaderSource' | 'setShaderSource' | 'isUsingFallbackPipeline'>;

export interface ActiveLayerShaderPaper {
  readonly layers: {
    readonly active: {
      getBrushMaterial(): ShaderTemplateMaterial;
    } | null;
  };
  requestRender(): void;
}

interface ShaderTemplateEditorSession {
  getSnapshot(): { target: ShaderTarget | null };
  isDirty(): boolean;
  reset(source: string): void;
}

export interface ShaderTemplateEditorCoordinator {
  session: ShaderTemplateEditorSession;
  target: ShaderTarget | null;
  confirmOverwrite(): boolean | Promise<boolean>;
  isCurrent?(): boolean;
  beforeApply?(): void;
}

export function hasSameShaderTarget(left: ShaderTarget | null, right: ShaderTarget | null): boolean {
  return left !== null && right !== null && left.paperId === right.paperId && left.layerId === right.layerId;
}

/** A captured Material and its owning Paper, with an identity/lifetime guard. */
export interface ShaderTemplateApplicationTarget {
  paper: Pick<ActiveLayerShaderPaper, 'requestRender'>;
  material: ShaderTemplateMaterial;
  isCurrent(): boolean;
}

function activeLayerTarget(paper: ActiveLayerShaderPaper): ShaderTemplateApplicationTarget {
  const layer = paper.layers.active;
  if (!layer) throw new Error('An active Layer is required to apply a shader template');
  const material = layer.getBrushMaterial();
  return { paper, material, isCurrent: () => paper.layers.active === layer && layer.getBrushMaterial() === material };
}

async function writeShaderTemplate(
  binding: ShaderTemplateApplicationTarget,
  template: Pick<ShaderTemplate, 'shaderSource' | 'shaderApiVersion'>,
) {
  if (!binding.isCurrent()) return false;
  const { material, paper } = binding;
  if (!isCompatibleShaderApiVersion(template.shaderApiVersion)) {
    console.warn(`Applying Shader template API v${template.shaderApiVersion} to Material API v${material.getShaderApiVersion()}; compatibility is not guaranteed.`);
  }
  await material.setShaderSource(template.shaderSource.slice());
  if (!binding.isCurrent()) return false;
  paper.requestRender();
  return true;
}

export async function applyShaderTemplateToActiveLayer(
  paper: ActiveLayerShaderPaper,
  template: Pick<ShaderTemplate, 'shaderSource' | 'shaderApiVersion'>,
): Promise<ShaderTemplateApplyResult> {
  const binding = activeLayerTarget(paper);
  const applied = await writeShaderTemplate(binding, template);
  return { usingFallbackPipeline: applied && binding.isCurrent() && binding.material.isUsingFallbackPipeline() };
}

/** Apply to a fixed target without overwriting a newer draft or reopened session. */
export async function applyShaderTemplateToTargetWithEditor(
  binding: ShaderTemplateApplicationTarget,
  template: Pick<ShaderTemplate, 'shaderSource' | 'shaderApiVersion'>,
  editor: ShaderTemplateEditorCoordinator,
): Promise<boolean> {
  const snapshot = editor.session.getSnapshot();
  const templateSnapshot = { shaderSource: template.shaderSource, shaderApiVersion: template.shaderApiVersion };
  const targetMatches = hasSameShaderTarget(snapshot.target, editor.target);
  const sessionUnchanged = () => editor.session.getSnapshot() === snapshot;
  const isCurrent = () => binding.isCurrent() && editor.isCurrent?.() !== false;
  if (!isCurrent()) return false;
  if (targetMatches && editor.session.isDirty()) {
    if (!await editor.confirmOverwrite()) return false;
    if (!sessionUnchanged()) return false;
  }
  if (!isCurrent()) return false;
  editor.beforeApply?.();
  if (!isCurrent()) return false;
  if (!await writeShaderTemplate({ ...binding, isCurrent }, templateSnapshot) || !isCurrent()) return false;
  const appliedSource = binding.material.getShaderSource();
  if (targetMatches && sessionUnchanged() && isCurrent()) editor.session.reset(appliedSource);
  return true;
}

/** Compatibility entry point for callers that operate on the active Layer. */
export function applyShaderTemplateWithEditor(
  paper: ActiveLayerShaderPaper,
  template: Pick<ShaderTemplate, 'shaderSource' | 'shaderApiVersion'>,
  editor: ShaderTemplateEditorCoordinator,
): Promise<boolean> {
  return applyShaderTemplateToTargetWithEditor(activeLayerTarget(paper), template, editor);
}
