// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import { DEFAULT_BRUSH_WGSL_SOURCE, GRAPH_PAPER_WGSL_SOURCE, SHADER_API_VERSION } from 'n1paper';

import { DEFAULT_SHADER_TEMPLATE_UUID, GRID_PAPER_SHADER_TEMPLATE_UUID } from './shader-template';
import { SYSTEM_SHADER_TEMPLATES } from './system-shader-templates';

test('registers grid paper before the default brush as immutable system templates', () => {
    expect(SYSTEM_SHADER_TEMPLATES.map(({ uuid, name, shaderApiVersion }) => ({ uuid, name, shaderApiVersion })))
        .toEqual([
            { uuid: GRID_PAPER_SHADER_TEMPLATE_UUID, name: '网格纸', shaderApiVersion: SHADER_API_VERSION },
            { uuid: DEFAULT_SHADER_TEMPLATE_UUID, name: '默认笔刷', shaderApiVersion: SHADER_API_VERSION },
        ]);
    expect(SYSTEM_SHADER_TEMPLATES[0].shaderSource).toBe(GRAPH_PAPER_WGSL_SOURCE);
    expect(SYSTEM_SHADER_TEMPLATES[1].shaderSource).toBe(DEFAULT_BRUSH_WGSL_SOURCE);
    expect(Object.isFrozen(SYSTEM_SHADER_TEMPLATES)).toBe(true);
    expect(SYSTEM_SHADER_TEMPLATES.every(Object.isFrozen)).toBe(true);
});
