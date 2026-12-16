// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import { N1Paper, scanShaderParameters } from 'n1paper';
import wasmUrl from 'n1paper/n1paper-core.wasm?url';
import { RAINBOW_SHADER_TEMPLATE_UUID } from './shader-template';
import { SYSTEM_SHADER_TEMPLATES } from './system-shader-templates';

const template = SYSTEM_SHADER_TEMPLATES.find(({ uuid }) => uuid === RAINBOW_SHADER_TEMPLATE_UUID);
const WIDTH = 256;
const HEIGHT = 256;
const CENTER = 128;
const PERIOD_US = 4194304;
// Band width at density 1 is a normalized view length: 1/64 of the canvas width.
const BAND_PX = WIDTH / 64;
// The band boundary crosses the canvas centre at 45°, so colour probes sit
// slightly below it, inside a solid band.
const PROBE_Y = CENTER + 8;
// pan() takes normalized view offsets, so this pans exactly one band width.
const PAN = 1 / 64;
const GRAY_BASE = `
@fragment
fn n1_fragment_main() -> @location(0) vec4f {
    return vec4f(0.25, 0.25, 0.25, 1.0);
}`;

const PALETTE = [
    [255, 31, 51],
    [255, 122, 20],
    [255, 224, 31],
    [38, 209, 77],
    [13, 209, 230],
    [46, 89, 255],
    [184, 46, 242],
];

function captureFrame(paper, action = () => paper.requestRender(), label = 'render') {
    return new Promise((resolve, reject) => {
        const cleanup = () => {
            clearTimeout(timer);
            paper.removeEventListener('frame', frame);
            paper.removeEventListener('rendererror', error);
        };
        const timer = setTimeout(() => {
            cleanup();
            reject(new Error(`Rainbow render frame timed out: ${label}`));
        }, 5000);
        const frame = () => {
            cleanup();
            paper.captureImage().then((bitmap) => {
                try {
                    const canvas = document.createElement('canvas');
                    canvas.width = bitmap.width;
                    canvas.height = bitmap.height;
                    const context = canvas.getContext('2d');
                    context.drawImage(bitmap, 0, 0);
                    resolve(context.getImageData(0, 0, bitmap.width, bitmap.height).data);
                } catch (caught) { reject(caught); }
                finally { bitmap.close(); }
            }, reject);
        };
        const error = (event) => { cleanup(); reject(event.error); };
        paper.addEventListener('frame', frame);
        paper.addEventListener('rendererror', error);
        try { action(); } catch (caught) { cleanup(); reject(caught); }
    });
}

function pixelAt(image, x, y = PROBE_Y) {
    return Array.from(image.subarray((y * WIDTH + x) * 4, (y * WIDTH + x) * 4 + 4));
}

function expectPaletteColor(color) {
    const distances = PALETTE.map((entry) => Math.max(...entry.map((value, index) => Math.abs(color[index] - value))));
    expect(Math.min(...distances)).toBeLessThanOrEqual(1);
}

async function createPaper() {
    const canvas = document.createElement('canvas');
    canvas.style.width = `${WIDTH}px`;
    canvas.style.height = `${HEIGHT}px`;
    document.body.append(canvas);
    const paper = await N1Paper.create({
        canvas, wasmUrl,
        layers: [{ shaderSource: GRAY_BASE }, { shaderSource: template.shaderSource }],
        activeLayerIndex: 1,
    });
    paper.animation.pause();
    paper.animation.setTime(0);
    const material = paper.layers.active.getBrushMaterial();
    expect(material.getShaderCompilationDiagnostics()).toEqual([]);
    expect(material.isUsingFallbackPipeline()).toBe(false);
    await captureFrame(paper, () => paper.resize(WIDTH, HEIGHT), 'resize');
    return { paper, canvas, material };
}

// A capsule wider than the canvas gives every band sample real ink coverage,
// so the pattern can be probed away from the stroke ends.
async function drawWideBand(paper) {
    const active = await captureFrame(paper, () => {
        paper.beginStroke({ x: 0.125, y: -0.5, radius: 0.35 });
        paper.addStrokePoint({ x: 0.875, y: -0.5, radius: 0.35 });
    }, 'active stroke');
    const committed = await captureFrame(paper, () => paper.endStroke(), 'committed stroke');
    return { active, committed };
}

test('彩虹模板声明持续动画与三个影响画面的参数', () => {
    const scanned = scanShaderParameters(template.shaderSource);
    expect(scanned.diagnostics).toEqual([]);
    expect(scanned.metadata).toMatchObject({
        name: 'Rainbow',
        name_zh_hans: '彩虹',
        description: "Draws this layer's strokes with continuously flowing seven-color stripes; adjusts stripe direction, density, and whether stripes follow the screen or the paper.",
        description_zh_hans: '以持续流动的七色条纹绘制本层笔画，可调整条带方向、疏密，以及跟随屏幕还是跟随文稿。',
        acceptStrokes: true,
    });
    expect(scanned.parameters.n1_animation_continuous).toBe(true);
    expect(scanned.definitions).toMatchObject([
        { name: 'n1_param_stripe_angle', type: 'f32', defaultValue: 45, min: 0, max: 360, label: 'Stripe Angle', label_zh_hans: '条带角度' },
        { name: 'n1_param_stripe_density', type: 'f32', defaultValue: 1, min: 0.25, max: 8, label: 'Stripe Density', label_zh_hans: '条带密度' },
        { name: 'n1_param_follow_screen', type: 'bool', defaultValue: true, label: 'Follow Screen', label_zh_hans: '跟随屏幕' },
        { name: 'n1_param_flow_speed', type: 'f32', defaultValue: 1, min: Math.fround(0.1), max: 8, label: 'Flow Speed', label_zh_hans: '流动速度' },
    ]);
});

test('彩虹条带的方向、疏密与空间归属按参数改变，动画和撤销重做保持一致', async () => {
    const { paper, canvas, material } = await createPaper();
    try {
        const { active, committed } = await drawWideBand(paper);
        // Active strokes use the linear tail; committed strokes can use the BVH.
        expect(committed).toEqual(active);
        expect(pixelAt(committed, 8, 8)).toEqual([64, 64, 64, 255]);
        const band = pixelAt(committed, CENTER);
        expectPaletteColor(band);
        // Constant offsets along the default 45° band direction keep the colour.
        expect(pixelAt(committed, CENTER + 40, PROBE_Y - 40)).toEqual(band);
        expect(pixelAt(committed, CENTER - 40, PROBE_Y + 40)).toEqual(band);

        const animated = await captureFrame(paper, () => paper.animation.setTime(PERIOD_US / 2), 'half phase');
        expect(pixelAt(animated, CENTER)).not.toEqual(band);
        const cycled = await captureFrame(paper, () => paper.animation.setTime(PERIOD_US), 'full phase');
        expect(cycled).toEqual(committed);
        const wrapped = await captureFrame(paper, () => paper.animation.setTime(2 ** 32), 'wrapped phase');
        expect(wrapped).toEqual(committed);

        // Twice the speed completes the same cycle in half the time, and the
        // 2^32 µs wrap still lands on a whole cycle.
        await captureFrame(paper, () => material.setParameter('n1_param_flow_speed', 2), 'speed 2');
        const fastCycled = await captureFrame(paper, () => paper.animation.setTime(PERIOD_US / 2), 'fast cycle');
        expect(fastCycled).toEqual(committed);
        await captureFrame(paper, () => material.setParameter('n1_param_flow_speed', 1), 'speed 1');

        // 0° is horizontal: the band is invariant along X and varies along Y.
        const horizontal = await captureFrame(paper, () => material.setParameter('n1_param_stripe_angle', 0), 'angle 0');
        const row = pixelAt(horizontal, CENTER);
        expect(pixelAt(horizontal, CENTER + 50)).toEqual(row);
        expect(pixelAt(horizontal, CENTER, CENTER + 40)).not.toEqual(row);

        // 90° is vertical: the invariance and variation axes swap.
        const vertical = await captureFrame(paper, () => material.setParameter('n1_param_stripe_angle', 90), 'angle 90');
        const column = pixelAt(vertical, CENTER);
        expect(pixelAt(vertical, CENTER, CENTER - 40)).toEqual(column);
        expect(pixelAt(vertical, CENTER + 40)).not.toEqual(column);

        // Density 2 halves every band, so seven bands span 7 * 8 CSS px again.
        // Bands stay vertical here, so the probe moves along X.
        const dense = await captureFrame(paper, () => material.setParameter('n1_param_stripe_density', 2), 'density 2');
        expect(pixelAt(dense, CENTER + 7 * BAND_PX / 2)).toEqual(pixelAt(dense, CENTER));
        expect(pixelAt(dense, CENTER + BAND_PX / 2)).not.toEqual(pixelAt(dense, CENTER));
        // Follow screen: panning moves the ink but leaves the pattern fixed.
        const screenBefore = await captureFrame(paper, () => material.setParameter('n1_param_stripe_density', 1), 'density 1');
        const screenPanned = await captureFrame(paper, () => paper.pan(PAN, 0), 'screen pan');
        expect(pixelAt(screenPanned, CENTER)).toEqual(pixelAt(screenBefore, CENTER));
        await captureFrame(paper, () => paper.pan(-PAN, 0), 'screen pan back');

        // World space on the original view matches the screen pattern at zoom 1,
        // then travels with the document: one stripe width of pan moves the band
        // by exactly one stripe.
        const worldBefore = await captureFrame(paper, () => material.setParameter('n1_param_follow_screen', false), 'world space');
        expect(pixelAt(worldBefore, CENTER)).toEqual(pixelAt(screenBefore, CENTER));
        const worldPanned = await captureFrame(paper, () => paper.pan(PAN, 0), 'world pan');
        expect(pixelAt(worldPanned, CENTER)).not.toEqual(pixelAt(worldBefore, CENTER));
        const worldRestored = await captureFrame(paper, () => paper.pan(-PAN, 0), 'world pan back');
        expect(worldRestored).toEqual(worldBefore);

        const undone = await captureFrame(paper, () => paper.undo(), 'undo');
        expect(pixelAt(undone, CENTER)).toEqual([64, 64, 64, 255]);
        const redone = await captureFrame(paper, () => paper.redo(), 'redo');
        expect(redone).toEqual(worldRestored);
    } finally {
        paper.destroy();
        canvas.remove();
    }
});

test('单点笔画同样绘制彩虹条带', async () => {
    const { paper, canvas } = await createPaper();
    try {
        await captureFrame(paper, () => {
            paper.beginStroke({ x: 0.5, y: -0.5, radius: 0.25 });
        });
        const committed = await captureFrame(paper, () => paper.endStroke(), 'dot committed');
        expectPaletteColor(pixelAt(committed, CENTER));
        expect(pixelAt(committed, 8, 8)).toEqual([64, 64, 64, 255]);
    } finally {
        paper.destroy();
        canvas.remove();
    }
});

test('亚像素半径的笔画按最小宽度绘制，不淡成半透明细线', async () => {
    const { paper, canvas } = await createPaper();
    try {
        // A hairline far below half a pixel still renders one solid pixel row:
        // the shared block floors the radius, so coverage reaches 1 instead of
        // blending the palette with the grey Layer underneath.
        // Keep the centreline on the pixel-row centre at y = 128.5 so a single
        // row carries the floored radius.
        await captureFrame(paper, () => {
            paper.beginStroke({ x: 0.1, y: -0.501953125, radius: 1e-4 });
            paper.addStrokePoint({ x: 0.9, y: -0.501953125, radius: 1e-4 });
        });
        const committed = await captureFrame(paper, () => paper.endStroke(), 'hairline');
        expectPaletteColor(pixelAt(committed, CENTER, CENTER));
        expect(pixelAt(committed, CENTER, CENTER - 3)).toEqual([64, 64, 64, 255]);
        expect(pixelAt(committed, CENTER, CENTER + 3)).toEqual([64, 64, 64, 255]);
    } finally {
        paper.destroy();
        canvas.remove();
    }
});
