// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import { DEFAULT_WGSL_SOURCE, N1Paper } from 'n1paper';
import wasmUrl from 'n1paper/n1paper-core.wasm?url';
import {
  createHarness,
  expectNearByte,
  renderLayers,
  rgbaAt,
} from '../../sdk/src/test-support/render-harness.mjs';
import { newPaperOptions, PAPER_BACKGROUND_SHADER_SOURCE } from './paper-background';

const GRAY_STAGE = `
@fragment
fn n1_fragment_main() -> @location(0) vec4f {
    return vec4f(0.25, 0.25, 0.25, 1.0);
}`;

test('真实 Paper 新建与切回网格纸采用声明的蓝色，导入保留用户颜色', async () => {
    const canvas = document.createElement('canvas');
    canvas.style.width = '1000px';
    canvas.style.height = '20px';
    document.body.append(canvas);
    let paper;
    try {
        paper = await N1Paper.create({ canvas, wasmUrl, ...newPaperOptions() });
        paper.resize(1000, 20);
        const material = paper.layers.items[0].getBrushMaterial();
        expect(material.getParameterValues()).toEqual({ n1_param_color: '#6B859EFF' });

        const renderSample = async () => {
            const bitmap = await new Promise((resolve, reject) => {
                const cleanup = () => {
                    paper.removeEventListener('frame', frame);
                    paper.removeEventListener('rendererror', error);
                };
                const frame = () => {
                    cleanup();
                    try { resolve(paper.captureImage()); } catch (caught) { reject(caught); }
                };
                const error = (event) => { cleanup(); reject(event.error); };
                paper.addEventListener('frame', frame);
                paper.addEventListener('rendererror', error);
                paper.requestRender();
            });
            try {
                const image = document.createElement('canvas');
                image.width = bitmap.width;
                image.height = bitmap.height;
                const context = image.getContext('2d');
                context.drawImage(bitmap, 0, 0);
                const rgba = Array.from(context.getImageData(100, 5, 1, 1).data);
                // captureImage returns straight alpha; compare in GPU premultiplied space.
                return rgba.map((value, index) => index === 3 ? value : value * rgba[3] / 255);
            } finally { bitmap.close(); }
        };
        const initial = await renderSample();
        [7, 9, 11, 17].forEach((value, index) => expectNearByte(initial[index], value, 1));

        material.setParameter('n1_param_color', '#FF0000FF');
        await material.setShaderSource(DEFAULT_WGSL_SOURCE);
        expect(material.getParameterValues()).toEqual({ n1_param_color: '#000000FF' });
        await material.setShaderSource(PAPER_BACKGROUND_SHADER_SOURCE);
        expect(material.getParameterValues()).toEqual({ n1_param_color: '#6B859EFF' });
        expect(await renderSample()).toEqual(initial);

        material.setParameter('n1_param_color', '#FF0000FF');
        const saved = paper.exportPaperFile();
        await paper.newPaper(newPaperOptions());
        expect(paper.layers.items[0].getBrushMaterial().getParameterValues()).toEqual({ n1_param_color: '#6B859EFF' });
        await paper.importPaperFile(saved);
        expect(paper.layers.items[0].getBrushMaterial().getParameterValues()).toEqual({ n1_param_color: '#FF0000FF' });
        const restored = await renderSample();
        [17, 0, 0, 17].forEach((value, index) => expectNearByte(restored[index], value, 1));
    } finally {
        paper?.destroy();
        canvas.remove();
    }
});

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

test('颜色参数控制网格颜色与透明度，并以预乘颜色合成前一层', async () => {
    const harness = await createHarness();
    const width = 1000;
    try {
        harness.device.queue.writeBuffer(harness.parameterBuffer, 0, new Uint32Array([0xcc331980]));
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

        harness.device.queue.writeBuffer(harness.parameterBuffer, 0, new Uint32Array([0xcc3319ff]));
        const fullAlpha = await renderLayers(harness, [PAPER_BACKGROUND_SHADER_SOURCE], width, 20);
        expect(fullAlpha.validationError).toBeNull();
        [14, 3, 2, 17].forEach((value, index) =>
            expectNearByte(rgbaAt(fullAlpha.images[0], width, 100, 5)[index], value, 1));

        harness.device.queue.writeBuffer(harness.parameterBuffer, 0, new Uint32Array([0x0000ff80]));
        const blue = await renderLayers(harness, [PAPER_BACKGROUND_SHADER_SOURCE], width, 20);
        expect(blue.validationError).toBeNull();
        const blueLine = rgbaAt(blue.images[0], width, 100, 5);
        expect(blueLine.slice(0, 2)).toEqual([0, 0]);
        expectNearByte(blueLine[2], 8, 1);
        expect(blueLine[3]).toBe(rgbaAt(transparentBase.images[0], width, 100, 5)[3]);

        harness.device.queue.writeBuffer(harness.parameterBuffer, 0, new Uint32Array([0xcc331900]));
        const invisible = await renderLayers(harness, [GRAY_STAGE, PAPER_BACKGROUND_SHADER_SOURCE], width, 20);
        expect(invisible.validationError).toBeNull();
        expect(invisible.images[1]).toEqual(invisible.images[0]);
    } finally {
        harness.destroy();
    }
});
