// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import { N1Paper } from 'n1paper';
import wasmUrl from 'n1paper/n1paper-core.wasm?url';
import { createHarness } from '../../../sdk/src/test-support/render-harness.mjs';
import { BREAKOUT_SHADER_TEMPLATE_UUID } from './shader-template';
import { EXPERIMENTAL_SHADER_TEMPLATES } from './system-shader-templates';

const template = EXPERIMENTAL_SHADER_TEMPLATES.find(({ uuid }) => uuid === BREAKOUT_SHADER_TEMPLATE_UUID);

test('打砖块 shader 在生产管线上编译通过', async () => {
    expect(template, '打砖块应登记在实验模板中').toBeTruthy();
    const harness = await createHarness();
    try {
        const pipeline = await harness.renderer.getStrokePipeline(template.shaderSource, template.shaderApiVersion);
        expect(pipeline).toBeTruthy();
    } finally {
        harness.destroy();
    }
});

const SIZE = 256;
const FIELD_W = 300;
const FIELD_H = 400;
const FIELD_MARGIN = 0.08;

function fieldScale() {
    return Math.min(
        SIZE * (1 - 2 * FIELD_MARGIN) / FIELD_W,
        SIZE * (1 - 2 * FIELD_MARGIN) / FIELD_H,
    );
}

/** 逻辑坐标 → 画布像素坐标；画布 CSS 尺寸与渲染尺寸都是 SIZE。 */
function logicalToPixel(x, y) {
    const scale = fieldScale();
    const originX = (SIZE - FIELD_W * scale) / 2;
    const originY = (SIZE - FIELD_H * scale) / 2;
    return { x: originX + x * scale, y: originY + y * scale };
}

function nextFrame(paper, action) {
    return new Promise((resolve, reject) => {
        const cleanup = () => {
            clearTimeout(timer);
            paper.removeEventListener('frame', frame);
            paper.removeEventListener('rendererror', error);
        };
        const timer = setTimeout(() => {
            cleanup();
            reject(new Error('Breakout frame timed out'));
        }, 5000);
        const frame = () => { cleanup(); resolve(); };
        const error = (event) => { cleanup(); reject(event.error); };
        paper.addEventListener('frame', frame);
        paper.addEventListener('rendererror', error);
        try { action(); } catch (caught) { cleanup(); reject(caught); }
    });
}

function captureFrame(paper, action, label) {
    return new Promise((resolve, reject) => {
        const cleanup = () => {
            clearTimeout(timer);
            paper.removeEventListener('frame', frame);
            paper.removeEventListener('rendererror', error);
        };
        const timer = setTimeout(() => {
            cleanup();
            reject(new Error(`Breakout frame timed out: ${label}`));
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
                    resolve({ width: bitmap.width, data: context.getImageData(0, 0, bitmap.width, bitmap.height).data });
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

function pixelAt(image, logicalX, logicalY) {
    const pixel = logicalToPixel(logicalX, logicalY);
    const x = Math.min(image.width - 1, Math.max(0, Math.round(pixel.x)));
    const y = Math.min(image.width - 1, Math.max(0, Math.round(pixel.y)));
    const offset = (y * image.width + x) * 4;
    return { r: image.data[offset], g: image.data[offset + 1], b: image.data[offset + 2], a: image.data[offset + 3] };
}

function isBright(pixel) {
    return pixel.r > 180 && pixel.g > 180 && pixel.b > 180;
}

function isDark(pixel) {
    return pixel.r < 80 && pixel.g < 80 && pixel.b < 90;
}

function isWarmBrick(pixel) {
    return pixel.r > 170 && pixel.g < 140;
}

// 逻辑坐标附近的亮度峰值，用来容忍取整、抗锯齿与子步落点误差。
function brightestNear(image, logicalX, logicalY, radiusPx = 2) {
    let best = 0;
    for (let dy = -radiusPx; dy <= radiusPx; dy++) {
        for (let dx = -radiusPx; dx <= radiusPx; dx++) {
            const pixel = pixelAt(image, logicalX + dx / fieldScale(), logicalY + dy / fieldScale());
            best = Math.max(best, pixel.r + pixel.g + pixel.b);
        }
    }
    return best;
}

async function createPaper() {
    const canvas = document.createElement('canvas');
    canvas.style.width = `${SIZE}px`;
    canvas.style.height = `${SIZE}px`;
    document.body.append(canvas);
    const paper = await N1Paper.create({
        canvas, wasmUrl,
        layers: [{ shaderSource: template.shaderSource }],
    });
    paper.animation.pause();
    paper.animation.setTime(0);
    return { canvas, paper };
}

const PADDLE_Y = 372;
const BALL_REST_Y = 363;
const PADDLE_MAX_X = FIELD_W - 26;

test('初始画面是球停在球拍上的完整场地', async () => {
    const { canvas, paper } = await createPaper();
    const material = paper.layers.active.getBrushMaterial();
    try {
        expect(material.getShaderCompilationDiagnostics()).toEqual([]);
        expect(material.isUsingFallbackPipeline()).toBe(false);
        const image = await captureFrame(paper, () => paper.resize(SIZE, SIZE), 'initial');
        // 砖块、球拍、球都画出来了，场外保持透明。
        expect(isWarmBrick(pixelAt(image, 29.25, 51))).toBe(true);
        expect(isBright(pixelAt(image, 150, PADDLE_Y))).toBe(true);
        expect(isBright(pixelAt(image, 150, BALL_REST_Y))).toBe(true);
        expect(isDark(pixelAt(image, 150, 300))).toBe(true);
        expect(pixelAt(image, -20, 200).a, '场外保持透明').toBe(0);
    } finally {
        paper.destroy();
        canvas.remove();
    }
});

test('拖动时球拍追随接触点，抬手发球后球离开球拍', async () => {
    const { canvas, paper } = await createPaper();
    const material = paper.layers.active.getBrushMaterial();
    try {
        expect(material.getShaderCompilationDiagnostics()).toEqual([]);
        await captureFrame(paper, () => paper.resize(SIZE, SIZE), 'initial');

        // 落笔在最右侧：球拍开始追随接触点，但一帧内不瞬移。
        const pointer = logicalToPixel(295, 300);
        let time = 20_000;
        await nextFrame(paper, () => {
            paper.setPointerState({ x: pointer.x, y: pointer.y, device: 3, action: 2, toolType: 1, toolSize: 0.002 });
            paper.animation.setTime(time);
        });
        const first = await captureFrame(paper, () => paper.animation.setTime(time), 'first');
        // 20ms 只够把速度加到 120、走到 152.4，离夹边后的 274 还远。
        expect(isDark(pixelAt(first, PADDLE_MAX_X, PADDLE_Y)), '球拍不应瞬移到接触点').toBe(true);
        expect(isBright(pixelAt(first, 152, PADDLE_Y)), '球拍已开始向接触点移动').toBe(true);
        expect(isDark(pixelAt(first, 181, PADDLE_Y)), '球拍只走了一小段').toBe(true);

        // 持续按住 800ms：球拍追到最右并被夹在场内，球一直贴在球拍上。
        for (let step = 0; step < 40; step++) {
            time += 20_000;
            await nextFrame(paper, () => paper.animation.setTime(time));
        }
        const dragged = await captureFrame(paper, () => paper.animation.setTime(time), 'dragged');
        expect(isBright(pixelAt(dragged, PADDLE_MAX_X, PADDLE_Y)), '球拍应夹在场内最右').toBe(true);
        expect(isBright(pixelAt(dragged, PADDLE_MAX_X, BALL_REST_Y)), '球在球拍上').toBe(true);
        expect(isDark(pixelAt(dragged, 150, PADDLE_Y)), '球拍离开原位').toBe(true);

        // 抬手：球沿固定斜角发出，几帧后离开球拍。
        time += 20_000;
        await nextFrame(paper, () => {
            paper.clearPointerState();
            paper.animation.setTime(time);
        });
        for (let step = 0; step < 6; step++) {
            time += 50_000;
            await nextFrame(paper, () => paper.animation.setTime(time));
        }
        // 渲染永远比模拟晚一帧，同一时刻再取一帧才是这一步的最终画面。
        const moved = await captureFrame(paper, () => paper.animation.setTime(time), 'settled');
        // 6 * 50ms + 20ms，共 0.32s：球已飞到场地中段，球拍留在原地。
        const speed = 260 * Math.SQRT1_2;
        expect(brightestNear(moved, PADDLE_MAX_X - 0.32 * speed, BALL_REST_Y - 0.32 * speed)).toBeGreaterThan(450);
        expect(isDark(pixelAt(moved, PADDLE_MAX_X, BALL_REST_Y)), '球已离开球拍').toBe(true);
        expect(isBright(pixelAt(moved, PADDLE_MAX_X, PADDLE_Y)), '球拍停在原处').toBe(true);
    } finally {
        paper.destroy();
        canvas.remove();
    }
});

test('球撞上砖块后消去该砖且不丢命', async () => {
    const { canvas, paper } = await createPaper();
    const material = paper.layers.active.getBrushMaterial();
    try {
        expect(material.getShaderCompilationDiagnostics()).toEqual([]);
        const initial = await captureFrame(paper, () => paper.resize(SIZE, SIZE), 'initial');
        // 第四行第二列的砖块（蓝色）。
        expect(pixelAt(initial, 98.25, 123).b, '目标砖块初始在场').toBeGreaterThan(150);

        // 在球拍中央落笔再抬起，球朝左上 45° 发出；途中先碰左墙、再碰这块砖。
        const pointer = logicalToPixel(150, 300);
        let time = 20_000;
        await nextFrame(paper, () => {
            paper.setPointerState({ x: pointer.x, y: pointer.y, device: 3, action: 2, toolType: 1, toolSize: 0.002 });
            paper.animation.setTime(time);
        });
        time += 20_000;
        await nextFrame(paper, () => {
            paper.clearPointerState();
            paper.animation.setTime(time);
        });
        // 到撞砖约 1.24s，多推进 0.08s 让球在砖块下方继续飞行。
        for (let step = 0; step < 66; step++) {
            time += 20_000;
            await nextFrame(paper, () => paper.animation.setTime(time));
        }
        const cleared = await captureFrame(paper, () => paper.animation.setTime(time), 'cleared');
        expect(pixelAt(cleared, 98.25, 123).b, '目标砖块应被消去').toBeLessThan(100);
        expect(isBright(pixelAt(cleared, 21, 22)), '第一条命还在').toBe(true);
        expect(isBright(pixelAt(cleared, 49, 22)), '第三条命还在（没丢命）').toBe(true);
        // 反弹后沿右下 45° 飞行约 0.08s，落到砖块下方。
        expect(brightestNear(cleared, 103, 150, 4), '球在砖块下方继续飞行').toBeGreaterThan(450);
    } finally {
        paper.destroy();
        canvas.remove();
    }
});

test('15 fps 帧间隔下球速仍与真实时间一致', async () => {
    const { canvas, paper } = await createPaper();
    const material = paper.layers.active.getBrushMaterial();
    try {
        expect(material.getShaderCompilationDiagnostics()).toEqual([]);
        await captureFrame(paper, () => paper.resize(SIZE, SIZE), 'initial');

        // 球拍中央落笔再抬起，球朝左上 45° 发出；之后按 15 fps（约 67ms）出帧。
        const pointer = logicalToPixel(150, 300);
        let time = 67_000;
        await nextFrame(paper, () => {
            paper.setPointerState({ x: pointer.x, y: pointer.y, device: 3, action: 2, toolType: 1, toolSize: 0.002 });
            paper.animation.setTime(time);
        });
        time += 67_000;
        await nextFrame(paper, () => {
            paper.clearPointerState();
            paper.animation.setTime(time);
        });
        // 抬手那一帧已推进 67ms，再走 3 帧共 0.268s。
        for (let step = 0; step < 3; step++) {
            time += 67_000;
            await nextFrame(paper, () => paper.animation.setTime(time));
        }
        const moved = await captureFrame(paper, () => paper.animation.setTime(time), 'settled');
        const speed = 260 * Math.SQRT1_2;
        expect(brightestNear(moved, 150 - 0.268 * speed, BALL_REST_Y - 0.268 * speed)).toBeGreaterThan(450);
        expect(isDark(pixelAt(moved, 150, BALL_REST_Y)), '球已离开球拍').toBe(true);
    } finally {
        paper.destroy();
        canvas.remove();
    }
});

test('超过上限的长停顿整帧丢弃，球不瞬移', async () => {
    const { canvas, paper } = await createPaper();
    const material = paper.layers.active.getBrushMaterial();
    try {
        expect(material.getShaderCompilationDiagnostics()).toEqual([]);
        await captureFrame(paper, () => paper.resize(SIZE, SIZE), 'initial');

        const pointer = logicalToPixel(150, 300);
        let time = 20_000;
        await nextFrame(paper, () => {
            paper.setPointerState({ x: pointer.x, y: pointer.y, device: 3, action: 2, toolType: 1, toolSize: 0.002 });
            paper.animation.setTime(time);
        });
        time += 20_000;
        await nextFrame(paper, () => {
            paper.clearPointerState();
            paper.animation.setTime(time);
        });
        // 抬手那一帧推进 20ms 后，下一帧直接间隔 250ms（超过上限），应整帧丢弃。
        time += 250_000;
        await nextFrame(paper, () => paper.animation.setTime(time));
        const paused = await captureFrame(paper, () => paper.animation.setTime(time), 'paused');
        const speed = 260 * Math.SQRT1_2;
        expect(brightestNear(paused, 150 - 0.02 * speed, BALL_REST_Y - 0.02 * speed), '球停在停顿前的位置').toBeGreaterThan(450);
        expect(isDark(pixelAt(paused, 150 - 0.27 * speed, BALL_REST_Y - 0.27 * speed)), '长停顿没有补推进').toBe(true);
    } finally {
        paper.destroy();
        canvas.remove();
    }
});
