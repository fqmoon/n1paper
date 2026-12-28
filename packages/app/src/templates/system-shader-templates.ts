// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { DEFAULT_WGSL_SOURCE, SHADER_API_VERSION } from 'n1paper';
import { PAPER_BACKGROUND_SHADER_SOURCE } from '../paper-background';
import { PAPER_HUD_SHADER_SOURCE } from '../paper-hud';
import GHOST_PEN_SHADER_SOURCE from '../shaders/ghost-pen.wgsl?raw';
import OUTLINE_PEN_SHADER_SOURCE from '../shaders/outline-pen.wgsl?raw';
import FALLING_LEAVES_SHADER_SOURCE from '../shaders/falling-leaves.wgsl?raw';
import PERSIST_CORNELL_BOX_SHADER_SOURCE from '../shaders/persist-cornell-box.wgsl?raw';
import BREAKOUT_SHADER_SOURCE from '../shaders/breakout.wgsl?raw';
import RAINBOW_SHADER_SOURCE from '../shaders/rainbow.wgsl?raw';
import { BREAKOUT_SHADER_TEMPLATE_UUID, FALLING_LEAVES_SHADER_TEMPLATE_UUID, GHOST_PEN_SHADER_TEMPLATE_UUID, GRID_PAPER_SHADER_TEMPLATE_UUID, HUD_SHADER_TEMPLATE_UUID, OUTLINE_PEN_SHADER_TEMPLATE_UUID, PERSIST_CORNELL_BOX_SHADER_TEMPLATE_UUID, RAINBOW_SHADER_TEMPLATE_UUID, SYSTEM_SHADER_TEMPLATE_UUID, type ShaderTemplate } from './shader-template';

/**
 * App-shipped, read-only templates. Keep their UUIDs stable: user data is
 * checked against this catalogue before it becomes part of the runtime view.
 *
 * This is the stable catalogue, not the set of Layers a fresh Paper installs:
 * `newPaperOptions()` describes those separately. Membership here says the
 * template is no longer being evaluated, nothing about being preinstalled.
 */
export const SYSTEM_SHADER_TEMPLATES: readonly ShaderTemplate[] = Object.freeze([
  Object.freeze({
    uuid: SYSTEM_SHADER_TEMPLATE_UUID,
    name: '水性笔',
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
  Object.freeze({
    uuid: FALLING_LEAVES_SHADER_TEMPLATE_UUID,
    name: '落叶特效',
    shaderSource: FALLING_LEAVES_SHADER_SOURCE,
    shaderApiVersion: SHADER_API_VERSION,
  }),
  Object.freeze({
    uuid: RAINBOW_SHADER_TEMPLATE_UUID,
    name: '彩虹',
    shaderSource: RAINBOW_SHADER_SOURCE,
    shaderApiVersion: SHADER_API_VERSION,
  }),
  Object.freeze({
    uuid: GHOST_PEN_SHADER_TEMPLATE_UUID,
    name: '重影笔',
    shaderSource: GHOST_PEN_SHADER_SOURCE,
    shaderApiVersion: SHADER_API_VERSION,
  }),
  Object.freeze({
    uuid: OUTLINE_PEN_SHADER_TEMPLATE_UUID,
    name: '描边笔',
    shaderSource: OUTLINE_PEN_SHADER_SOURCE,
    shaderApiVersion: SHADER_API_VERSION,
  }),
]);

/**
 * App-shipped, read-only templates that are still being evaluated. They are
 * deliberately separate from the stable catalogue so the library can present
 * them apart and collapse them by default.
 */
export const EXPERIMENTAL_SHADER_TEMPLATES: readonly ShaderTemplate[] = Object.freeze([
  Object.freeze({
    uuid: PERSIST_CORNELL_BOX_SHADER_TEMPLATE_UUID,
    name: 'Cornell Box Path Tracer',
    shaderSource: PERSIST_CORNELL_BOX_SHADER_SOURCE,
    shaderApiVersion: SHADER_API_VERSION,
  }),
  Object.freeze({
    uuid: BREAKOUT_SHADER_TEMPLATE_UUID,
    name: '打砖块',
    shaderSource: BREAKOUT_SHADER_SOURCE,
    shaderApiVersion: SHADER_API_VERSION,
  }),
]);
