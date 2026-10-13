// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type { BrushMaterial } from 'n1paper';
import type { ShaderTemplate } from '../templates/shader-template';
import type { ShaderTemplateApplyResult } from '../template-library';
import type { ShaderTarget } from './shader-editor-window';

export interface ActiveLayerShaderPaper {
  readonly layers: {
    readonly active: {
      getBrushMaterial(): Pick<BrushMaterial, 'getShaderApiVersion' | 'getShaderSource' | 'setShaderSource' | 'isUsingFallbackPipeline' | 'getShaderCompilationDiagnostics' | 'getShaderParameterWarnings'>;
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

/** Apply to the Layer active at call time, retaining an immutable template value. */
async function writeShaderTemplateToActiveLayer(
  paper: ActiveLayerShaderPaper,
  template: Pick<ShaderTemplate, 'shaderSource' | 'shaderApiVersion'>,
) {
  const activeLayer = paper.layers.active;
  if (!activeLayer) throw new Error('An active Layer is required to apply a shader template');
  const material = activeLayer.getBrushMaterial();
  if (material.getShaderApiVersion() !== template.shaderApiVersion) {
    console.warn(`Applying Shader template API v${template.shaderApiVersion} to Material API v${material.getShaderApiVersion()}; compatibility is not guaranteed.`);
  }
  await material.setShaderSource(template.shaderSource.slice());
  paper.requestRender();
  return material;
}

export async function applyShaderTemplateToActiveLayer(
  paper: ActiveLayerShaderPaper,
  template: Pick<ShaderTemplate, 'shaderSource' | 'shaderApiVersion'>,
): Promise<ShaderTemplateApplyResult> {
  const material = await writeShaderTemplateToActiveLayer(paper, template);
  return { usingFallbackPipeline: material.isUsingFallbackPipeline() };
}

/** Do not overwrite a newer draft or a reopened session after an async operation. */
export async function applyShaderTemplateWithEditor(
  paper: ActiveLayerShaderPaper,
  template: Pick<ShaderTemplate, 'shaderSource' | 'shaderApiVersion'>,
  editor: ShaderTemplateEditorCoordinator,
): Promise<boolean> {
  const snapshot = editor.session.getSnapshot();
  const activeLayer = paper.layers.active;
  const templateSnapshot = { shaderSource: template.shaderSource, shaderApiVersion: template.shaderApiVersion };
  const targetMatches = hasSameShaderTarget(snapshot.target, editor.target);
  const sessionUnchanged = () => editor.session.getSnapshot() === snapshot;
  if (targetMatches && editor.session.isDirty()) {
    if (!await editor.confirmOverwrite()) return false;
    if (paper.layers.active !== activeLayer || !sessionUnchanged() || editor.isCurrent?.() === false) return false;
  }
  editor.beforeApply?.();
  const material = await writeShaderTemplateToActiveLayer(paper, templateSnapshot);
  const appliedSource = material.getShaderSource();
  if (targetMatches && sessionUnchanged() && editor.isCurrent?.() !== false) editor.session.reset(appliedSource);
  return true;
}
