// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/// <reference types="@webgpu/types" preserve="true" />

export { N1Paper } from './n1paper.js';
export type {
  N1PaperDeviceLostInfo,
  PaperEvent,
  PaperEventListener,
  PaperEventType,
  PaperImportResult,
  PaperShaderVersionWarning,
} from './n1paper.js';
export { PaperLayer } from './paper-layer.js';
export { PaperLayers } from './paper-layers.js';
export { Brush } from './brush.js';
export { hexToU32RGBA } from './color.js';
export {
  DEFAULT_BRUSH_WGSL_SOURCE,
  GRAPH_PAPER_WGSL_SOURCE,
} from './brush-material.js';
export type {
  BrushMaterial,
  BrushMaterialDefinitionUpdate,
} from './brush-material.js';
export { SHADER_API_VERSION } from './shader-abi.js';
export type { ShaderCompilationDiagnostic } from './shader-abi.js';
