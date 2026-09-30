// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { DEFAULT_BRUSH_WGSL_SOURCE, GRAPH_PAPER_WGSL_SOURCE, SHADER_API_VERSION } from 'n1paper';
import { GRID_PAPER_SHADER_TEMPLATE_UUID, SYSTEM_SHADER_TEMPLATE_UUID, type ShaderTemplate } from './shader-template';

/**
 * App-shipped, read-only templates. Keep their UUIDs stable: user data is
 * checked against this catalogue before it becomes part of the runtime view.
 */
export const SYSTEM_SHADER_TEMPLATES: readonly ShaderTemplate[] = Object.freeze([
  Object.freeze({
    uuid: GRID_PAPER_SHADER_TEMPLATE_UUID,
    name: '网格纸',
    shaderSource: GRAPH_PAPER_WGSL_SOURCE,
    shaderApiVersion: SHADER_API_VERSION,
  }),
  Object.freeze({
    uuid: SYSTEM_SHADER_TEMPLATE_UUID,
    name: '默认笔刷',
    shaderSource: DEFAULT_BRUSH_WGSL_SOURCE,
    shaderApiVersion: SHADER_API_VERSION,
  }),
]);
