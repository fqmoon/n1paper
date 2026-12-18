// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/// <reference types="@webgpu/types" preserve="true" />

export { N1Paper } from './n1paper.js';
export type { N1PointerState } from './pointer-state.js';
export {
  POINTER_DEVICE_UNKNOWN,
  POINTER_DEVICE_MOUSE,
  POINTER_DEVICE_PEN,
  POINTER_DEVICE_TOUCH,
  POINTER_ACTION_NONE,
  POINTER_ACTION_HOVER,
  POINTER_ACTION_CONTACT,
  POINTER_ACTION_VIEW,
  TOOL_NONE,
  TOOL_BRUSH,
  TOOL_ERASER,
} from './pointer-state.js';
export type {
  N1PaperDeviceLostInfo,
  N1PaperOptions,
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
  COMPATIBLE_SHADER_API_VERSION,
  SHADER_API_VERSION,
  isCompatibleShaderApiVersion,
  scanShaderParameters,
  selectLocalizedText,
} from './shader-abi.js';
export type {
  LocalizedTextField,
  ShaderCompilationDiagnostic,
  ShaderDiagnostic,
  ShaderDiagnosticCode,
  ShaderMetadata,
  ShaderParameters,
  ShaderParameterScan,
  ShaderParamDefinition,
  ShaderParamValue,
} from './shader-abi.js';
