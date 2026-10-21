// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import { DEFAULT_WGSL_SOURCE, SHADER_API_VERSION, scanShaderParameters } from 'n1paper';

import { PAPER_BACKGROUND_SHADER_SOURCE } from '../paper-background';
import { PAPER_HUD_SHADER_SOURCE } from '../paper-hud';
import { DEFAULT_SHADER_TEMPLATE_UUID, GRID_PAPER_SHADER_TEMPLATE_UUID, HUD_SHADER_TEMPLATE_UUID } from './shader-template';
import { SYSTEM_SHADER_TEMPLATES } from './system-shader-templates';

test('registers the default brush, grid paper and HUD as immutable system templates', () => {
    expect(SYSTEM_SHADER_TEMPLATES.map(({ uuid, name, shaderApiVersion }) => ({ uuid, name, shaderApiVersion })))
        .toEqual([
            { uuid: DEFAULT_SHADER_TEMPLATE_UUID, name: '默认笔刷', shaderApiVersion: SHADER_API_VERSION },
            { uuid: GRID_PAPER_SHADER_TEMPLATE_UUID, name: '网格纸', shaderApiVersion: SHADER_API_VERSION },
            { uuid: HUD_SHADER_TEMPLATE_UUID, name: 'HUD', shaderApiVersion: SHADER_API_VERSION },
        ]);
    expect(SYSTEM_SHADER_TEMPLATES[0].shaderSource).toBe(DEFAULT_WGSL_SOURCE);
    // The catalogue shares the App-owned sources installed on fresh Papers.
    expect(SYSTEM_SHADER_TEMPLATES[1].shaderSource).toBe(PAPER_BACKGROUND_SHADER_SOURCE);
    expect(SYSTEM_SHADER_TEMPLATES[2].shaderSource).toBe(PAPER_HUD_SHADER_SOURCE);
    expect(Object.isFrozen(SYSTEM_SHADER_TEMPLATES)).toBe(true);
    expect(SYSTEM_SHADER_TEMPLATES.every(Object.isFrozen)).toBe(true);
});

// A Layer built from a system template must behave like one installed on a fresh
// Paper: only the default brush uses the Layer's own strokes.
test('system templates declare the same stroke usage as the fresh-Paper Layers', () => {
    expect(SYSTEM_SHADER_TEMPLATES.map((template) => scanShaderParameters(template.shaderSource).metadata.acceptStrokes))
        .toEqual([true, false, false]);
});
