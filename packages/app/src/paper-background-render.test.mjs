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
import { PAPER_HUD_SHADER_SOURCE } from './paper-hud';

const GRAY_STAGE = `
@fragment
fn n1_fragment_main() -> @location(0) vec4f {
    return vec4f(0.25, 0.25, 0.25, 1.0);
}`;

const GRID_DEFAULT_VALUES = {
    n1_param_color: '#6B859E18',
    n1_param_subdivisions: 10,
    n1_param_continuous: false,
};

// The grid shader's second parameter slot holds an integer subdivision count;
// the shared harness only writes the colour slot, so prime it explicitly.
function writeSubdivisions(harness, value) {
    harness.device.queue.writeBuffer(harness.parameterBuffer, 16, new Int32Array([value]));
}

function writeContinuous(harness, enabled) {
    harness.device.queue.writeBuffer(harness.parameterBuffer, 32, new Uint32Array([Number(enabled)]));
}

test('真实 Paper 新建三层并选中笔刷层，导入保留网格和HUD参数且不补层', async () => {
    const canvas = document.createElement('canvas');
    canvas.style.width = '1000px';
    canvas.style.height = '20px';
    document.body.append(canvas);
    let paper;
    try {
        paper = await N1Paper.create({ canvas, wasmUrl, ...newPaperOptions() });
        const expectFreshLayers = () => {
            expect(paper.layers.items).toHaveLength(3);
            expect(paper.layers.active).toBe(paper.layers.items[1]);
            expect(paper.layers.items.map((layer) => layer.getBrushMaterial().getShaderSource()))
                .toEqual([PAPER_BACKGROUND_SHADER_SOURCE, DEFAULT_WGSL_SOURCE, PAPER_HUD_SHADER_SOURCE]);
            const pointerRing = paper.layers.items[2].getBrushMaterial();
            expect(pointerRing.getShaderCompilationDiagnostics()).toEqual([]);
            expect(pointerRing.isUsingFallbackPipeline()).toBe(false);
            expect(pointerRing.getParameterValues()).toEqual({
                n1_param_draw_color: '#1AC7FFB3',
                n1_param_erase_color: '#FF4D4DB3',
                n1_param_hover: true,
                n1_param_hover_radius: 20,
                n1_param_window: true,
                n1_param_window_size: 150,
                n1_param_window_gap: 8,
            });
        };
        expectFreshLayers();
        paper.resize(1000, 20);
        const material = paper.layers.items[0].getBrushMaterial();
        // The grid default colour itself carries the old 0.095 look as its alpha.
        expect(material.getParameterValues()).toEqual(GRID_DEFAULT_VALUES);
        for (const value of [0, 21, 2.5]) {
            expect(() => material.setParameter('n1_param_subdivisions', value)).toThrow();
        }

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
        material.setParameter('n1_param_subdivisions', 5);
        material.setParameter('n1_param_continuous', true);
        await material.setShaderSource(DEFAULT_WGSL_SOURCE);
        expect(material.getParameterValues()).toEqual({ n1_param_color: '#000000FF', n1_param_inactive_opacity: Math.fround(0.4) });
        await material.setShaderSource(PAPER_BACKGROUND_SHADER_SOURCE);
        expect(material.getParameterValues()).toEqual(GRID_DEFAULT_VALUES);
        expect(await renderSample()).toEqual(initial);

        material.setParameter('n1_param_color', '#FF0000FF');
        material.setParameter('n1_param_subdivisions', 5);
        material.setParameter('n1_param_continuous', true);
        const savedSample = await renderSample();
        const pointerRing = paper.layers.items[2].getBrushMaterial();
        pointerRing.setParameter('n1_param_hover', false);
        pointerRing.setParameter('n1_param_hover_radius', 40);
        pointerRing.setParameter('n1_param_erase_color', '#FF800080');
        const saved = paper.exportPaperFile();
        await paper.newPaper(newPaperOptions());
        expectFreshLayers();
        expect(paper.layers.items[0].getBrushMaterial().getParameterValues())
            .toEqual(GRID_DEFAULT_VALUES);
        await paper.importPaperFile(saved);
        expect(paper.layers.items).toHaveLength(3);
        expect(paper.layers.active).toBe(paper.layers.items[1]);
        expect(paper.layers.items[2].getBrushMaterial().getShaderSource()).toBe(PAPER_HUD_SHADER_SOURCE);
        expect(paper.layers.items[2].getBrushMaterial().getParameterValues())
            .toEqual({
                n1_param_draw_color: '#1AC7FFB3',
                n1_param_erase_color: '#FF800080',
                n1_param_hover: false,
                n1_param_hover_radius: 40,
                n1_param_window: true,
                n1_param_window_size: 150,
                n1_param_window_gap: 8,
            });
        const restoredMaterial = paper.layers.items[0].getBrushMaterial();
        expect(restoredMaterial.getParameterValues())
            .toEqual({ n1_param_color: '#FF0000FF', n1_param_subdivisions: 5, n1_param_continuous: true });
        expect(await renderSample()).toEqual(savedSample);
        restoredMaterial.setParameter('n1_param_continuous', false);
        // Removing the major line's 0.095 fold makes a fully opaque colour much stronger.
        const restored = await renderSample();
        [178, 0, 0, 178].forEach((value, index) => expectNearByte(restored[index], value, 1));

        // Import is authoritative: an existing two-Layer Paper receives no pointer ring.
        await paper.newPaper({ layers: [{ shaderSource: PAPER_BACKGROUND_SHADER_SOURCE }, {}], activeLayerIndex: 1 });
        const oldPaper = paper.exportPaperFile();
        await paper.newPaper(newPaperOptions());
        expectFreshLayers();
        await paper.importPaperFile(oldPaper);
        expect(paper.layers.items).toHaveLength(2);
        expect(paper.layers.active).toBe(paper.layers.items[1]);
        expect(paper.layers.items.map((layer) => layer.getBrushMaterial().getShaderSource()))
            .toEqual([PAPER_BACKGROUND_SHADER_SOURCE, DEFAULT_WGSL_SOURCE]);
    } finally {
        paper?.destroy();
        canvas.remove();
    }
});

test('网格纸 Shader 区分主次网格，随视图移动缩放并在远景渐隐', async () => {
    const harness = await createHarness();
    const width = 1000;
    try {
        writeSubdivisions(harness, 10);
        const initial = await renderLayers(harness, [PAPER_BACKGROUND_SHADER_SOURCE, DEFAULT_WGSL_SOURCE], width, 20);
        expect(initial.validationError).toBeNull();
        // Opaque white: the pixel centre sits 0.0005 world units off a line, so
        // the 1.25px major line covers ~0.7 of it while the 0.7px minor line covers less.
        const major = rgbaAt(initial.images[0], width, 100, 5);
        const minor = rgbaAt(initial.images[0], width, 10, 5);
        expect(rgbaAt(initial.images[0], width, 55, 5)).toEqual([0, 0, 0, 0]);
        [178, 178, 178, 178].forEach((value, index) => expectNearByte(major[index], value, 1));
        [69, 69, 69, 69].forEach((value, index) => expectNearByte(minor[index], value, 1));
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
        // Shift the view so a major grid line sits exactly on the centre of pixel
        // 100; its coverage is then 1 and its output is the raw premultiplied colour.
        harness.device.queue.writeBuffer(harness.viewBuffer, 0, new Float32Array([-0.1005, 0, 1, 0]));
        writeSubdivisions(harness, 10);

        harness.device.queue.writeBuffer(harness.parameterBuffer, 0, new Uint32Array([0xffffffff]));
        const opaque = await renderLayers(harness, [PAPER_BACKGROUND_SHADER_SOURCE], width, 20);
        expect(opaque.validationError).toBeNull();
        // No hidden alpha fold on the major line: fully covered white stays white.
        expect(rgbaAt(opaque.images[0], width, 100, 5)).toEqual([255, 255, 255, 255]);
        // Pixel 90 is the minor line at world x = -0.01, also fully covered.
        const minor = rgbaAt(opaque.images[0], width, 90, 5);
        [121, 121, 121, 121].forEach((value, index) => expectNearByte(minor[index], value, 1));
        expectNearByte(minor[3] / 255, 0.045 / 0.095, 0.01);
        expect(rgbaAt(opaque.images[0], width, 55, 5)).toEqual([0, 0, 0, 0]);

        harness.device.queue.writeBuffer(harness.parameterBuffer, 0, new Uint32Array([0xcc331980]));
        const transparentBase = await renderLayers(harness, [PAPER_BACKGROUND_SHADER_SOURCE], width, 20);
        expect(transparentBase.validationError).toBeNull();
        [102, 26, 13, 128].forEach((value, index) =>
            expectNearByte(rgbaAt(transparentBase.images[0], width, 100, 5)[index], value, 1));

        const overGray = await renderLayers(harness, [GRAY_STAGE, PAPER_BACKGROUND_SHADER_SOURCE], width, 20);
        expect(overGray.validationError).toBeNull();
        [134, 57, 44, 255].forEach((value, index) =>
            expectNearByte(rgbaAt(overGray.images[1], width, 100, 5)[index], value, 1));
        expect(rgbaAt(overGray.images[1], width, 55, 5)).toEqual(rgbaAt(overGray.images[0], width, 55, 5));

        harness.device.queue.writeBuffer(harness.parameterBuffer, 0, new Uint32Array([0xcc3319ff]));
        const fullAlpha = await renderLayers(harness, [PAPER_BACKGROUND_SHADER_SOURCE], width, 20);
        expect(fullAlpha.validationError).toBeNull();
        [204, 51, 25, 255].forEach((value, index) =>
            expectNearByte(rgbaAt(fullAlpha.images[0], width, 100, 5)[index], value, 1));

        harness.device.queue.writeBuffer(harness.parameterBuffer, 0, new Uint32Array([0x0000ff80]));
        const blue = await renderLayers(harness, [PAPER_BACKGROUND_SHADER_SOURCE], width, 20);
        expect(blue.validationError).toBeNull();
        const blueLine = rgbaAt(blue.images[0], width, 100, 5);
        expect(blueLine.slice(0, 2)).toEqual([0, 0]);
        expectNearByte(blueLine[2], 128, 1);
        expect(blueLine[3]).toBe(rgbaAt(transparentBase.images[0], width, 100, 5)[3]);

        // Crossing major lines take the max coverage instead of stacking opacity.
        harness.device.queue.writeBuffer(harness.parameterBuffer, 0, new Uint32Array([0xcc331980]));
        harness.device.queue.writeBuffer(harness.viewBuffer, 0, new Float32Array([-0.1005, 0.0055, 1, 0]));
        const crossing = await renderLayers(harness, [PAPER_BACKGROUND_SHADER_SOURCE], width, 20);
        expect(crossing.validationError).toBeNull();
        [102, 26, 13, 128].forEach((value, index) =>
            expectNearByte(rgbaAt(crossing.images[0], width, 100, 5)[index], value, 1));
        // Pixel 100/8 is on the same vertical line but clear of the horizontal one.
        expect(rgbaAt(crossing.images[0], width, 100, 5))
            .toEqual(rgbaAt(crossing.images[0], width, 100, 8));

        harness.device.queue.writeBuffer(harness.parameterBuffer, 0, new Uint32Array([0xcc331900]));
        const invisible = await renderLayers(harness, [GRAY_STAGE, PAPER_BACKGROUND_SHADER_SOURCE], width, 20);
        expect(invisible.validationError).toBeNull();
        expect(invisible.images[1]).toEqual(invisible.images[0]);
    } finally {
        harness.destroy();
    }
});

test('细分数只改变大格内部的小格，主线位置固定，1 表示不细分', async () => {
    const harness = await createHarness();
    const width = 1000;
    try {
        // Align world x = 0 with pixel 100; major lines remain 100px apart.
        harness.device.queue.writeBuffer(harness.viewBuffer, 0, new Float32Array([-0.1005, 0, 1, 0]));

        writeSubdivisions(harness, 10);
        const standard = await renderLayers(harness, [PAPER_BACKGROUND_SHADER_SOURCE], width, 20);
        expect(standard.validationError).toBeNull();
        [121, 121, 121, 121].forEach((value, index) =>
            expectNearByte(rgbaAt(standard.images[0], width, 110, 5)[index], value, 1));

        writeSubdivisions(harness, 5);
        const fewer = await renderLayers(harness, [PAPER_BACKGROUND_SHADER_SOURCE], width, 20);
        expect(fewer.validationError).toBeNull();
        // Five cells per side: internal lines every 20px, not every 10px.
        expect(rgbaAt(fewer.images[0], width, 110, 5)).toEqual([0, 0, 0, 0]);
        [121, 121, 121, 121].forEach((value, index) =>
            expectNearByte(rgbaAt(fewer.images[0], width, 120, 5)[index], value, 1));

        writeSubdivisions(harness, 20);
        const more = await renderLayers(harness, [PAPER_BACKGROUND_SHADER_SOURCE], width, 20);
        expect(more.validationError).toBeNull();
        // Twenty cells per side: 5px spacing enters the preserved 4–8px LOD band.
        // smoothstep(4, 8, 5) = 0.15625; full minor alpha rounds to 19/255.
        [19, 19, 19, 19].forEach((value, index) =>
            expectNearByte(rgbaAt(more.images[0], width, 105, 5)[index], value, 1));

        writeSubdivisions(harness, 1);
        const undivided = await renderLayers(harness, [PAPER_BACKGROUND_SHADER_SOURCE], width, 20);
        expect(undivided.validationError).toBeNull();
        for (const x of [105, 110, 120, 150]) {
            expect(rgbaAt(undivided.images[0], width, x, 5)).toEqual([0, 0, 0, 0]);
        }
        // All subdivision counts keep the same major lines and major opacity.
        for (const rendered of [standard, fewer, more, undivided]) {
            for (const x of [100, 200, 300]) {
                expect(rgbaAt(rendered.images[0], width, x, 5)).toEqual([255, 255, 255, 255]);
            }
            expect(rgbaAt(rendered.images[0], width, 150, 5)[3]).toBeLessThan(255);
        }
    } finally {
        harness.destroy();
    }
});

test('无级网格随缩放保持屏幕密度，平移跟随世界坐标，关闭后恢复二级效果', async () => {
    const harness = await createHarness();
    const width = 1000;
    try {
        writeSubdivisions(harness, 10);
        const fixed = await renderLayers(harness, [PAPER_BACKGROUND_SHADER_SOURCE], width, 20);
        writeContinuous(harness, true);
        const adaptive = await renderLayers(harness, [PAPER_BACKGROUND_SHADER_SOURCE], width, 20);
        expect(adaptive.validationError).toBeNull();
        expect(adaptive.images[0]).not.toEqual(fixed.images[0]);
        expect(rgbaAt(adaptive.images[0], width, 100, 7)[3])
            .toBeGreaterThan(rgbaAt(adaptive.images[0], width, 10, 7)[3]);
        expect(rgbaAt(adaptive.images[0], width, 10, 7)[3]).toBeGreaterThan(0);
        expect(rgbaAt(adaptive.images[0], width, 55, 7)).toEqual([0, 0, 0, 0]);

        // Scaling by powers of the subdivision count preserves screen geometry.
        for (const zoom of [10 ** -3, 10 ** 3]) {
            harness.device.queue.writeBuffer(harness.viewBuffer, 0, new Float32Array([0, 0, zoom, 0]));
            const scaled = await renderLayers(harness, [PAPER_BACKGROUND_SHADER_SOURCE], width, 20);
            expect(scaled.validationError).toBeNull();
            const maxDifference = scaled.images[0].reduce((maximum, value, index) =>
                Math.max(maximum, Math.abs(value - adaptive.images[0][index])), 0);
            expect(maxDifference).toBeLessThanOrEqual(1);
        }

        // Cross the point at which the adaptive algorithm selects another level.
        const boundaryImages = [];
        for (const zoom of [1.6 * (1 - 1e-6), 1.6 * (1 + 1e-6)]) {
            harness.device.queue.writeBuffer(harness.viewBuffer, 0, new Float32Array([0, 0, zoom, 0]));
            const rendered = await renderLayers(harness, [PAPER_BACKGROUND_SHADER_SOURCE], width, 20);
            expect(rendered.validationError).toBeNull();
            boundaryImages.push(rendered.images[0]);
        }
        const boundaryDifference = boundaryImages[0].reduce((maximum, value, index) =>
            Math.max(maximum, Math.abs(value - boundaryImages[1][index])), 0);
        expect(boundaryDifference).toBeLessThanOrEqual(1);

        harness.device.queue.writeBuffer(harness.viewBuffer, 0, new Float32Array([0.01, 0, 1, 0]));
        const panned = await renderLayers(harness, [PAPER_BACKGROUND_SHADER_SOURCE], width, 20);
        expect(panned.validationError).toBeNull();
        expect(rgbaAt(panned.images[0], width, 0, 7)).toEqual(rgbaAt(adaptive.images[0], width, 10, 7));

        harness.device.queue.writeBuffer(harness.viewBuffer, 0, new Float32Array([0, 0, 1, 0]));
        writeContinuous(harness, false);
        const restored = await renderLayers(harness, [PAPER_BACKGROUND_SHADER_SOURCE], width, 20);
        expect(restored.validationError).toBeNull();
        expect(restored.images[0]).toEqual(fixed.images[0]);
    } finally {
        harness.destroy();
    }
});

test('无级网格每隔 subdivisions 条细线形成一条主线，按相同倍率缩放后几何不变', async () => {
    const harness = await createHarness();
    const width = 1000;
    try {
        writeContinuous(harness, true);
        for (const subdivisions of [2, 5, 10, 20]) {
            writeSubdivisions(harness, subdivisions);
            // At a completed handoff, minor lines are 16px apart and the
            // base world grid supplies one major line every subdivisions cells.
            const zoom = 0.16 * subdivisions;
            const renderAtZoom = async (currentZoom) => {
                const pixelWorldSize = 1 / (width * currentZoom);
                // Align vertical lines with pixel centres; row 7 bisects a cell.
                harness.device.queue.writeBuffer(harness.viewBuffer, 0, new Float32Array([
                    -0.5 * pixelWorldSize, 15.5 * pixelWorldSize, currentZoom, 0,
                ]));
                const rendered = await renderLayers(harness, [PAPER_BACKGROUND_SHADER_SOURCE], width, 20);
                expect(rendered.validationError).toBeNull();
                return rendered.images[0];
            };
            const image = await renderAtZoom(zoom);
            for (let cell = 0; cell <= subdivisions * 2; cell += 1) {
                const alpha = rgbaAt(image, width, cell * 16, 7)[3];
                expectNearByte(alpha, cell % subdivisions === 0 ? 255 : 121, 1);
                expect(rgbaAt(image, width, cell * 16 + 8, 7)).toEqual([0, 0, 0, 0]);
            }
            for (const scaledZoom of [zoom / subdivisions, zoom * subdivisions]) {
                const scaled = await renderAtZoom(scaledZoom);
                const maxDifference = scaled.reduce((maximum, value, index) =>
                    Math.max(maximum, Math.abs(value - image[index])), 0);
                expect(maxDifference).toBeLessThanOrEqual(1);
            }
        }
    } finally {
        harness.destroy();
    }
});

test('无级网格过渡中疏层保持主线强调，当前层与新细层有明显强度差', async () => {
    const harness = await createHarness();
    const width = 1000;
    try {
        writeContinuous(harness, true);
        writeSubdivisions(harness, 10);
        // Halfway through a tenfold zoom, the base grid is the middle level.
        const zoom = 0.16 * Math.sqrt(10);
        const pixelWorldSize = 1 / (width * zoom);
        harness.device.queue.writeBuffer(harness.viewBuffer, 0, new Float32Array([
            -100.5 * pixelWorldSize, 0.005 + 7.5 * pixelWorldSize, zoom, 0,
        ]));
        const rendered = await renderLayers(harness, [PAPER_BACKGROUND_SHADER_SOURCE], width, 20);
        expect(rendered.validationError).toBeNull();
        const alphaAtWorldX = (worldX) => rgbaAt(
            rendered.images[0], width, Math.round(100 + worldX / pixelWorldSize), 7,
        )[3];
        const coarse = alphaAtWorldX(0);
        const middle = alphaAtWorldX(0.1);
        const fine = alphaAtWorldX(0.01);
        expect(coarse).toBe(255);
        expect(coarse - middle).toBeGreaterThan(32);
        expect(middle - fine).toBeGreaterThan(32);
        expect(fine).toBeGreaterThan(0);
    } finally {
        harness.destroy();
    }
});

test('细分数为 1 时无级模式退化为原有单层网格', async () => {
    const harness = await createHarness();
    const width = 1000;
    try {
        writeSubdivisions(harness, 1);
        for (const zoom of [0.001, 1, 1000]) {
            harness.device.queue.writeBuffer(harness.viewBuffer, 0, new Float32Array([0, 0, zoom, 0]));
            writeContinuous(harness, false);
            const fixed = await renderLayers(harness, [PAPER_BACKGROUND_SHADER_SOURCE], width, 20);
            writeContinuous(harness, true);
            const adaptive = await renderLayers(harness, [PAPER_BACKGROUND_SHADER_SOURCE], width, 20);
            expect(fixed.validationError).toBeNull();
            expect(adaptive.validationError).toBeNull();
            expect(adaptive.images[0]).toEqual(fixed.images[0]);
        }
    } finally {
        harness.destroy();
    }
});

test('无级模式复用颜色与透明度，并保留网格间隙中的前一层', async () => {
    const harness = await createHarness();
    const width = 1000;
    try {
        writeContinuous(harness, true);
        writeSubdivisions(harness, 10);
        harness.device.queue.writeBuffer(harness.parameterBuffer, 0, new Uint32Array([0xff000080]));
        const grid = await renderLayers(harness, [PAPER_BACKGROUND_SHADER_SOURCE], width, 20);
        const overGray = await renderLayers(harness, [GRAY_STAGE, PAPER_BACKGROUND_SHADER_SOURCE], width, 20);
        expect(grid.validationError).toBeNull();
        expect(overGray.validationError).toBeNull();
        const line = rgbaAt(grid.images[0], width, 100, 7);
        expect(line[0]).toBe(line[3]);
        expect(line[1]).toBe(0);
        expect(line[2]).toBe(0);
        expect(line[3]).toBeGreaterThan(0);
        expect(line[3]).toBeLessThanOrEqual(128);
        const composited = rgbaAt(overGray.images[1], width, 100, 7);
        const background = 64 * (1 - line[3] / 255);
        [line[0] + background, background, background, 255].forEach((value, index) =>
            expectNearByte(composited[index], value, 1));
        expect(rgbaAt(overGray.images[1], width, 55, 7)).toEqual(rgbaAt(overGray.images[0], width, 55, 7));

        harness.device.queue.writeBuffer(harness.parameterBuffer, 0, new Uint32Array([0xff000000]));
        const invisible = await renderLayers(harness, [GRAY_STAGE, PAPER_BACKGROUND_SHADER_SOURCE], width, 20);
        expect(invisible.validationError).toBeNull();
        expect(invisible.images[1]).toEqual(invisible.images[0]);
    } finally {
        harness.destroy();
    }
});
