// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import { createHarness } from '../../../sdk/src/test-support/render-harness.mjs';
import { FALLING_LEAVES_SHADER_TEMPLATE_UUID } from './shader-template';
import { EXPERIMENTAL_SHADER_TEMPLATES } from './system-shader-templates';

const template = EXPERIMENTAL_SHADER_TEMPLATES.find(({ uuid }) => uuid === FALLING_LEAVES_SHADER_TEMPLATE_UUID);

test('falling leaves shader compiles on the production pipeline', async () => {
    expect(template, '落叶笔应登记在实验模板中').toBeTruthy();
    const harness = await createHarness();
    try {
        const pipeline = await harness.renderer.getStrokePipeline(template.shaderSource, template.shaderApiVersion);
        expect(pipeline).toBeTruthy();
    } finally {
        harness.destroy();
    }
});
