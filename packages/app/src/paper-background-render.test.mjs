// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import { DEFAULT_WGSL_SOURCE } from '../../sdk/src/brush-material.ts';
import {
  createHarness,
  expectNearByte,
  renderLayers,
  rgbaAt,
} from '../../sdk/src/test-support/render-harness.mjs';
import { PAPER_BACKGROUND_SHADER_SOURCE } from './paper-background';

const GRAY_STAGE = `
@fragment
fn n1_fragment_main() -> @location(0) vec4f {
    return vec4f(0.25, 0.25, 0.25, 1.0);
}`;

test('网格纸 Shader 区分主次网格，随视图移动缩放并在远景渐隐', async () => {
    const harness = await createHarness();
    const width = 1000;
    try {
        const initial = await renderLayers(harness, [PAPER_BACKGROUND_SHADER_SOURCE, DEFAULT_WGSL_SOURCE], width, 20);
        expect(initial.validationError).toBeNull();
        const major = rgbaAt(initial.images[0], width, 100, 5);
        const minor = rgbaAt(initial.images[0], width, 10, 5);
        expect(rgbaAt(initial.images[0], width, 55, 5)).toEqual([0, 0, 0, 0]);
        [17, 17, 17, 17].forEach((value, index) => expectNearByte(major[index], value, 1));
        [7, 7, 7, 7].forEach((value, index) => expectNearByte(minor[index], value, 1));
        expect(major[3]).toBeGreaterThan(minor[3]);
        expect(rgbaAt(initial.images[0], width, 55, 0)).toEqual(major);
        expect(rgbaAt(initial.images[0], width, 55, 10)).toEqual(minor);
        expect(initial.images[1]).toEqual(initial.images[0]); // Empty Stroke preserves the grid.

        harness.device.queue.writeBuffer(harness.viewBuffer, 0, new Float32Array([0.005, -0.005, 1, 0]));
        const panned = await renderLayers(harness, [PAPER_BACKGROUND_SHADER_SOURCE], width, 20);
        expect(panned.validationError).toBeNull();
        expect(rgbaAt(panned.images[0], width, 95, 0)).toEqual(major);
        expect(rgbaAt(panned.images[0], width, 100, 0)).toEqual([0, 0, 0, 0]);

        harness.device.queue.writeBuffer(harness.viewBuffer, 0, new Float32Array([0, 0, 2, 0]));
        const zoomed = await renderLayers(harness, [PAPER_BACKGROUND_SHADER_SOURCE], width, 20);
        expect(zoomed.validationError).toBeNull();
        expect(rgbaAt(zoomed.images[0], width, 200, 5)).toEqual(major);
        expect(rgbaAt(zoomed.images[0], width, 20, 5)).toEqual(minor);
        expect(rgbaAt(zoomed.images[0], width, 10, 5)).toEqual([0, 0, 0, 0]);

        harness.device.queue.writeBuffer(harness.viewBuffer, 0, new Float32Array([0, 0, 0.01, 0]));
        const distant = await renderLayers(harness, [PAPER_BACKGROUND_SHADER_SOURCE], width, 20);
        expect(distant.validationError).toBeNull();
        expect(distant.images[0].every((value) => value === 0)).toBe(true);
    } finally {
        harness.destroy();
    }
});

test('Layer color 控制网格颜色与透明度，并以预乘颜色合成前一层', async () => {
    const harness = await createHarness();
    const width = 1000;
    try {
        harness.device.queue.writeBuffer(harness.layerColorBuffer, 0, new Float32Array([0.8, 0.2, 0.1, 0.5]));
        const transparentBase = await renderLayers(harness, [PAPER_BACKGROUND_SHADER_SOURCE], width, 20);
        expect(transparentBase.validationError).toBeNull();
        [7, 2, 1, 8].forEach((value, index) =>
            expectNearByte(rgbaAt(transparentBase.images[0], width, 100, 5)[index], value, 1));
        expect(rgbaAt(transparentBase.images[0], width, 55, 5)).toEqual([0, 0, 0, 0]);

        const overGray = await renderLayers(harness, [GRAY_STAGE, PAPER_BACKGROUND_SHADER_SOURCE], width, 20);
        expect(overGray.validationError).toBeNull();
        [69, 64, 63, 255].forEach((value, index) =>
            expectNearByte(rgbaAt(overGray.images[1], width, 100, 5)[index], value, 1));
        expect(rgbaAt(overGray.images[1], width, 55, 5)).toEqual(rgbaAt(overGray.images[0], width, 55, 5));

        harness.device.queue.writeBuffer(harness.layerColorBuffer, 0, new Float32Array([0.8, 0.2, 0.1, 1]));
        const fullAlpha = await renderLayers(harness, [PAPER_BACKGROUND_SHADER_SOURCE], width, 20);
        expect(fullAlpha.validationError).toBeNull();
        [14, 3, 2, 17].forEach((value, index) =>
            expectNearByte(rgbaAt(fullAlpha.images[0], width, 100, 5)[index], value, 1));

        harness.device.queue.writeBuffer(harness.layerColorBuffer, 0, new Float32Array([0, 0, 1, 0.5]));
        const blue = await renderLayers(harness, [PAPER_BACKGROUND_SHADER_SOURCE], width, 20);
        expect(blue.validationError).toBeNull();
        const blueLine = rgbaAt(blue.images[0], width, 100, 5);
        expect(blueLine.slice(0, 2)).toEqual([0, 0]);
        expectNearByte(blueLine[2], 8, 1);
        expect(blueLine[3]).toBe(rgbaAt(transparentBase.images[0], width, 100, 5)[3]);

        harness.device.queue.writeBuffer(harness.layerColorBuffer, 0, new Float32Array([0.8, 0.2, 0.1, 0]));
        const invisible = await renderLayers(harness, [GRAY_STAGE, PAPER_BACKGROUND_SHADER_SOURCE], width, 20);
        expect(invisible.validationError).toBeNull();
        expect(invisible.images[1]).toEqual(invisible.images[0]);
    } finally {
        harness.destroy();
    }
});
