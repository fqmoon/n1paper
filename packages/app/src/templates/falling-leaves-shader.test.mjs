// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import { N1Paper } from 'n1paper';
import wasmUrl from 'n1paper/n1paper-core.wasm?url';
import { createHarness } from '../../../sdk/src/test-support/render-harness.mjs';
import { FALLING_LEAVES_SHADER_TEMPLATE_UUID } from './shader-template';
import { SYSTEM_SHADER_TEMPLATES } from './system-shader-templates';

const template = SYSTEM_SHADER_TEMPLATES.find(({ uuid }) => uuid === FALLING_LEAVES_SHADER_TEMPLATE_UUID);

test('falling leaves shader compiles on the production pipeline', async () => {
    expect(template, '落叶特效应登记在系统模板中').toBeTruthy();
    const harness = await createHarness();
    try {
        const pipeline = await harness.renderer.getStrokePipeline(template.shaderSource, template.shaderApiVersion);
        expect(pipeline).toBeTruthy();
    } finally {
        harness.destroy();
    }
});

const WIDTH = 256;
const HEIGHT = 256;

function captureFrame(paper, action, label) {
    return new Promise((resolve, reject) => {
        const cleanup = () => {
            clearTimeout(timer);
            paper.removeEventListener('frame', frame);
            paper.removeEventListener('rendererror', error);
        };
        const timer = setTimeout(() => {
            cleanup();
            reject(new Error(`Falling leaves frame timed out: ${label}`));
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

function visiblePixels(image) {
    let count = 0;
    for (let index = 3; index < image.length; index += 4) {
        if (image[index] !== 0) count += 1;
    }
    return count;
}

// The memory buffer shows the previous step. One positive timestamp records the
// clock, the next ages the leaf, and a repeat of that timestamp displays it.
test('落叶跟随屏幕，文稿平移和缩放不改变画面', async () => {
    const canvas = document.createElement('canvas');
    canvas.style.width = `${WIDTH}px`;
    canvas.style.height = `${HEIGHT}px`;
    document.body.append(canvas);
    const paper = await N1Paper.create({
        canvas, wasmUrl,
        layers: [{ shaderSource: template.shaderSource }],
    });
    paper.animation.pause();
    paper.animation.setTime(0);
    const material = paper.layers.active.getBrushMaterial();
    try {
        expect(material.getShaderCompilationDiagnostics()).toEqual([]);
        expect(material.isUsingFallbackPipeline()).toBe(false);
        await captureFrame(paper, () => paper.resize(WIDTH, HEIGHT), 'resize');
        await captureFrame(paper, () => {
            material.setParameter('n1_param_count', 1);
            material.setParameter('n1_param_speed', 0);
            material.setParameter('n1_param_roll', 0);
            material.setParameter('n1_param_size', 40);
            material.setParameter('n1_param_life', 8);
            paper.animation.setTime(100_000);
            paper.setPointerState({
                x: WIDTH / 2, y: HEIGHT / 2, device: 1, action: 2, toolType: 1, toolSize: 0.002,
            });
        }, 'spawn');
        await captureFrame(paper, () => paper.animation.setTime(400_000), 'age');
        // This layer does not declare pointer dependency, so releasing the pen
        // alone does not redraw. Repeating the timestamp does, without aging.
        const before = await captureFrame(paper, () => {
            paper.clearPointerState();
            paper.animation.setTime(400_000);
        }, 'settled');
        expect(visiblePixels(before), '落叶应在平移缩放前已经可见').toBeGreaterThan(8);

        const after = await captureFrame(paper, () => {
            paper.pan(0.45, -0.3);
            paper.zoomAt(3, 0.5, -0.5);
        }, 'pan and zoom');
        expect(paper.getView().zoom).toBeCloseTo(3);
        expect(after).toEqual(before);
    } finally {
        paper.destroy();
        canvas.remove();
    }
});

// The template promises leaves only while writing, so erasing must stay silent.
test('橡皮意图下的接触不生成落叶', async () => {
    const canvas = document.createElement('canvas');
    canvas.style.width = `${WIDTH}px`;
    canvas.style.height = `${HEIGHT}px`;
    document.body.append(canvas);
    const paper = await N1Paper.create({
        canvas, wasmUrl,
        layers: [{ shaderSource: template.shaderSource }],
    });
    paper.animation.pause();
    paper.animation.setTime(0);
    const material = paper.layers.active.getBrushMaterial();
    try {
        expect(material.getShaderCompilationDiagnostics()).toEqual([]);
        await captureFrame(paper, () => paper.resize(WIDTH, HEIGHT), 'resize');
        await captureFrame(paper, () => {
            material.setParameter('n1_param_count', 1);
            material.setParameter('n1_param_speed', 0);
            material.setParameter('n1_param_roll', 0);
            material.setParameter('n1_param_size', 40);
            material.setParameter('n1_param_life', 8);
            paper.animation.setTime(100_000);
            paper.setPointerState({
                x: WIDTH / 2, y: HEIGHT / 2, device: 1, action: 2, toolType: 2, toolSize: 0.003,
            });
        }, 'eraser contact');
        const aged = await captureFrame(paper, () => paper.animation.setTime(400_000), 'age');
        expect(visiblePixels(aged)).toBe(0);
    } finally {
        paper.destroy();
        canvas.remove();
    }
});
