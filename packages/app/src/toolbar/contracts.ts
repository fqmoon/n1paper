// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type { ShaderParamDefinition, ShaderParamValue } from 'n1paper';

/**
 * The read-only Shader metadata the Layer entry points need. The declaration
 * lives in the Shader source, so it is never a user-editable Layer setting.
 */
export interface LayerShaderMetadata {
  readonly acceptStrokes: boolean;
  /** Display name declared by the Shader source; absent when it declares none. */
  readonly name?: string;
  /** Single-line description declared by the Shader source; absent when it declares none. */
  readonly description?: string;
}

/** Material capabilities shared by drawing tools; no view owns the target. */
export interface LayerBrushMaterial {
  getShaderMetadata(): LayerShaderMetadata;
  getParameterDefinitions(): readonly ShaderParamDefinition[];
  getParameterValues(): Readonly<Record<string, ShaderParamValue>>;
  setParameter(name: string, value: ShaderParamValue): void;
}

export interface LayerStripLayer {
  readonly id: string;
  readonly enabled: boolean;
  setEnabled(enabled: boolean): void;
  clear(): boolean;
  getBrushMaterial(): LayerBrushMaterial;
}

export interface LayerStripPaper {
  readonly viewLinked: boolean;
  setViewLinked(linked: boolean): void;
  readonly layers: {
    readonly items: readonly LayerStripLayer[];
    readonly active: LayerStripLayer;
    add(index?: number): LayerStripLayer;
    duplicate(layer: LayerStripLayer, index?: number): Promise<LayerStripLayer>;
    remove(layer: LayerStripLayer): void;
    move(layer: LayerStripLayer, index: number): boolean;
    activate(layer: LayerStripLayer): void;
  };
  addEventListener(type: 'contentchange' | 'viewchange', listener: () => void): void;
  removeEventListener(type: 'contentchange' | 'viewchange', listener: () => void): void;
}
