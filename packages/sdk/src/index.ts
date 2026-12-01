// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/// <reference types="@webgpu/types" preserve="true" />

export { N1Paper } from './n1paper.js';
export type { N1PointerState } from './pointer-state.js';
export type {
  N1PaperDeviceLostInfo,
  NewPaperOptions,
  PaperEvent,
  PaperEventListener,
  PaperEventType,
  PaperImportResult,
  PaperLayerOptions,
  PaperShaderVersionWarning,
  StrokeSample,
  ToolType,
} from './n1paper.js';
export type {
  ShaderParameterRecoveryWarning,
  PaperShaderParameterWarning,
} from './shader-parameter-recovery.js';
export { WebGPUUnavailableError } from './webgpu-unavailable-error.js';
export type { WebGPUUnavailableReason } from './webgpu-unavailable-error.js';
export { PaperLayer } from './paper-layer.js';
export { PaperLayers } from './paper-layers.js';
export { PaperAnimation } from './paper-animation.js';
export { Brush } from './brush.js';
export { hexToU32RGBA } from './color.js';
export {
  DEFAULT_WGSL_SOURCE,
} from './brush-material.js';
export type {
  BrushMaterial,
  BrushMaterialDefinitionUpdate,
} from './brush-material.js';
export {
  SHADER_API_VERSION,
  scanShaderParameters,
} from './shader-abi.js';
export type {
  ShaderCompilationDiagnostic,
  ShaderDiagnostic,
  ShaderMetadata,
  ShaderParameters,
  ShaderParameterScan,
  ShaderParamDefinition,
  ShaderParamValue,
} from './shader-abi.js';
