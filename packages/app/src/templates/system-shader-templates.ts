// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { DEFAULT_WGSL_SOURCE, SHADER_API_VERSION } from 'n1paper';
import { PAPER_BACKGROUND_SHADER_SOURCE } from '../paper-background';
import { PAPER_HUD_SHADER_SOURCE } from '../paper-hud';
import { GRID_PAPER_SHADER_TEMPLATE_UUID, HUD_SHADER_TEMPLATE_UUID, SYSTEM_SHADER_TEMPLATE_UUID, type ShaderTemplate } from './shader-template';

/**
 * App-shipped, read-only templates. Keep their UUIDs stable: user data is
 * checked against this catalogue before it becomes part of the runtime view.
 */
export const SYSTEM_SHADER_TEMPLATES: readonly ShaderTemplate[] = Object.freeze([
  Object.freeze({
    uuid: SYSTEM_SHADER_TEMPLATE_UUID,
    name: '默认笔刷',
    shaderSource: DEFAULT_WGSL_SOURCE,
    shaderApiVersion: SHADER_API_VERSION,
  }),
  Object.freeze({
    uuid: GRID_PAPER_SHADER_TEMPLATE_UUID,
    name: '网格纸',
    shaderSource: PAPER_BACKGROUND_SHADER_SOURCE,
    shaderApiVersion: SHADER_API_VERSION,
  }),
  Object.freeze({
    uuid: HUD_SHADER_TEMPLATE_UUID,
    name: 'HUD',
    shaderSource: PAPER_HUD_SHADER_SOURCE,
    shaderApiVersion: SHADER_API_VERSION,
  }),
]);
