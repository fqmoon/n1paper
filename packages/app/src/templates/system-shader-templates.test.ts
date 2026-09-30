// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import { DEFAULT_WGSL_SOURCE, SHADER_API_VERSION } from 'n1paper';

import { DEFAULT_SHADER_TEMPLATE_UUID } from './shader-template';
import { SYSTEM_SHADER_TEMPLATES } from './system-shader-templates';

test('registers only the default system template', () => {
    expect(SYSTEM_SHADER_TEMPLATES.map(({ uuid, name, shaderApiVersion }) => ({ uuid, name, shaderApiVersion })))
        .toEqual([
            { uuid: DEFAULT_SHADER_TEMPLATE_UUID, name: '默认笔刷', shaderApiVersion: SHADER_API_VERSION },
        ]);
    expect(SYSTEM_SHADER_TEMPLATES[0].shaderSource).toBe(DEFAULT_WGSL_SOURCE);
});
