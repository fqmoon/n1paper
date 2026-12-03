// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test, vi } from 'vitest';
import { N1Paper } from 'n1paper';
import wasmUrl from 'n1paper/n1paper-core.wasm?url';
import { CanvasInput } from './input/canvas-input';
import { newPaperOptions } from './paper-background';
import { PAPER_HUD_SHADER_SOURCE } from './paper-hud';

// The pointer ring composites over the previous Layer. Use opaque, known bases so that
// untouched pixels identify the lower Layer exactly and ring pixels can be
// recognised as a translucent blend rather than a replacement.
const GRAY_BASE = `
@fragment
fn n1_fragment_main() -> @location(0) vec4f {
    return vec4f(0.25, 0.25, 0.25, 1.0);
}`;

// Two known base colours split far enough from the sampled ring pixels that
// each side of the ring keeps a different amount of the lower colour.
const SPLIT_BASE = `
@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    if (position.x < 120.0) { return vec4f(0.25, 0.25, 0.25, 1.0); }
    return vec4f(1.0, 0.0, 0.0, 1.0);
}`;

const WIDTH = 240;
const HEIGHT = 160;
const X = 120;
const Y = 80;
// 0.25 written as an unorm texel by the opaque base shaders.
const GRAY = [64, 64, 64, 255];
const EXTENT = 20;

function hoverState(x = X, y = Y, device = 1) {
    return { x, y, device, action: 1, toolType: 1, toolSize: 0.002 };
}

// The HUD only grows a touch window for a touch device in contact.
function touchState(x = X, y = Y) {
    return { x, y, device: 3, action: 2, toolType: 1, toolSize: 0.002 };
}

// The window crosshair is thinner than a CSS px, and both the window background
// and the base are flat grey, so read the neighbourhood rather than one pixel.
function brightestBlue(image, x, y, radius = 2) {
    let brightest = 0;
    for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
            brightest = Math.max(brightest, pixelAt(image, x + dx, y + dy)[2]);
        }
    }
    return brightest;
}

function readBitmap(bitmap) {
    const copy = document.createElement('canvas');
    copy.width = bitmap.width;
    copy.height = bitmap.height;
    const context = copy.getContext('2d');
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, copy.width, copy.height);
    return { width: copy.width, height: copy.height, data };
}

/** Capture the first successful frame caused by the action. */
function waitForImage(paper, action) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { cleanup(); reject(new Error('HUD render frame timed out')); }, 5000);
        const cleanup = () => {
            clearTimeout(timer);
            paper.removeEventListener('frame', frame);
            paper.removeEventListener('rendererror', error);
        };
        const frame = () => {
            cleanup();
            // captureImage submits the GPU copy before returning; await its bitmap.
            paper.captureImage().then((bitmap) => {
                try { resolve(readBitmap(bitmap)); }
                catch (error) { reject(error); }
                finally { bitmap.close(); }
            }, reject);
        };
        const error = (event) => { cleanup(); reject(event.error); };
        paper.addEventListener('frame', frame);
        paper.addEventListener('rendererror', error);
        try { action(); } catch (caught) { cleanup(); reject(caught); }
    });
}

function pixelAt(image, x, y) {
    const offset = (y * image.width + x) * 4;
    return Array.from(image.data.subarray(offset, offset + 4));
}

function expectPixel(image, x, y, expected, tolerance = 1) {
    const actual = pixelAt(image, x, y);
    expect(actual).toHaveLength(4);
    actual.forEach((value, index) => expect(Math.abs(value - expected[index])).toBeLessThanOrEqual(tolerance));
}

async function createPaper(layers, activeLayerIndex = layers.length - 1, scaleX = 1, scaleY = scaleX) {
    const canvas = document.createElement('canvas');
    canvas.style.width = `${WIDTH}px`;
    canvas.style.height = `${HEIGHT}px`;
    document.body.append(canvas);
    let paper;
    try {
        paper = await N1Paper.create({ canvas, wasmUrl, layers, activeLayerIndex });
        const material = paper.layers.items.at(-1).getBrushMaterial();
        expect(material.getShaderCompilationDiagnostics()).toEqual([]);
        expect(material.isUsingFallbackPipeline()).toBe(false);
        const initial = await waitForImage(paper, () => paper.resize(Math.round(WIDTH * scaleX), Math.round(HEIGHT * scaleY)));
        return { paper, canvas, initial };
    } catch (error) {
        paper?.destroy();
        canvas.remove();
        throw error;
    }
}

function dispatchPointer(canvas, type, { pointerType = 'pen', buttons = 0, x = X, y = Y } = {}) {
    const rect = canvas.getBoundingClientRect();
    canvas.dispatchEvent(new PointerEvent(type, {
        pointerId: 99,
        pointerType,
        buttons,
        clientX: rect.left + x,
        clientY: rect.top + y,
    }));
}

function createInput(canvas, paper) {
    return new CanvasInput({
        canvas,
        paper,
        getActiveTool: () => 'draw',
        getEraserWidth: () => 0.01,
    });
}

// Measure visible widths in CSS px from actual GPU pixels, accounting for each
// texel centre. A grey base isolates the ring and the much fainter glow.
function cssProfile(image, cssWidth, cssHeight, axis) {
    const scaleX = image.width / cssWidth;
    const scaleY = image.height / cssHeight;
    const scale = axis === 'x' ? scaleX : scaleY;
    const centre = axis === 'x' ? X : Y;
    const samples = [];
    for (let pixel = Math.floor(centre * scale); (pixel + 0.5) / scale - centre < 60; pixel++) {
        const x = axis === 'x' ? pixel : Math.floor(X * scaleX);
        const y = axis === 'y' ? pixel : Math.floor(Y * scaleY);
        samples.push({ distance: (pixel + 0.5) / scale - centre, blue: pixelAt(image, x, y)[2] });
    }
    const ring = samples.filter(({ blue }) => blue >= 160);
    expect(ring.length).toBeGreaterThan(0);
    const inner = ring[0].distance - 0.5 / scale;
    const outer = ring.at(-1).distance + 0.5 / scale;
    const glow = samples.filter(({ blue }) => blue >= 70).at(-1).distance;
    return { radius: (inner + outer) / 2, thickness: outer - inner, glow };
}

function expectCssProfile(profile) {
    expect(Math.abs(profile.radius - EXTENT)).toBeLessThanOrEqual(0.75);
    expect(profile.thickness).toBeGreaterThanOrEqual(2);
    expect(profile.thickness).toBeLessThanOrEqual(4.5);
    expect(profile.glow).toBeGreaterThan(24);
    expect(profile.glow).toBeLessThan(28);
}

test.for([[1, 1], [1.5, 1.5], [2, 2], [2, 1.5]])('CSS 圆环的半径、线厚和柔光在 backing 倍率 %j 下保持稳定', async ([scaleX, scaleY]) => {
    const { paper, canvas } = await createPaper([
        { shaderSource: GRAY_BASE },
        { shaderSource: PAPER_HUD_SHADER_SOURCE },
    ], 1, scaleX, scaleY);
    let input;
    try {
        input = createInput(canvas, paper);
        const hovered = await waitForImage(paper, () => dispatchPointer(canvas, 'pointermove'));
        const horizontal = cssProfile(hovered, WIDTH, HEIGHT, 'x');
        const vertical = cssProfile(hovered, WIDTH, HEIGHT, 'y');
        expectCssProfile(horizontal);
        expectCssProfile(vertical);
        for (const key of ['radius', 'thickness', 'glow']) {
            expect(Math.abs(horizontal[key] - vertical[key])).toBeLessThanOrEqual(1);
        }
        // Changing the linked document views must leave all HUD pixels intact.
        const zoomed = await waitForImage(paper, () => paper.zoomAt(3, 0.5, -0.3));
        expect(zoomed.data).toEqual(hovered.data);
    } finally {
        input?.destroy();
        paper.destroy();
        canvas.remove();
    }
});

test('静止 Pointer 在 backing resize 和仅 CSS resize 后保持落点、尺寸并清除缓存', async () => {
    const { paper, canvas } = await createPaper([
        { shaderSource: GRAY_BASE },
        { shaderSource: PAPER_HUD_SHADER_SOURCE },
    ]);
    let input;
    try {
        input = createInput(canvas, paper);
        paper.animation.pause();
        const initial = await waitForImage(paper, () => dispatchPointer(canvas, 'pointermove'));
        const doubled = await waitForImage(paper, () => {
            paper.resize(WIDTH * 2, HEIGHT * 2);
            input.refreshPointer();
        });
        const originalProfile = cssProfile(initial, WIDTH, HEIGHT, 'x');
        const doubledProfile = cssProfile(doubled, WIDTH, HEIGHT, 'x');
        expectCssProfile(doubledProfile);
        for (const key of ['radius', 'thickness', 'glow']) {
            expect(Math.abs(originalProfile[key] - doubledProfile[key])).toBeLessThanOrEqual(1);
        }
        expectPixel(doubled, Math.floor((X + 60) * 2), Y * 2, GRAY);

        // Keep backing and stored client pointer fixed. There is no pointermove,
        // animation or shader change to refresh the cached pointer ring for this frame.
        const cssOnly = await waitForImage(paper, () => {
            canvas.style.width = `${WIDTH * 1.5}px`;
            canvas.style.height = `${HEIGHT * 1.5}px`;
            paper.resize(WIDTH * 2, HEIGHT * 2);
            input.refreshPointer();
        });
        expect(cssOnly.width).toBe(doubled.width);
        expect(cssOnly.height).toBe(doubled.height);
        expectCssProfile(cssProfile(cssOnly, WIDTH * 1.5, HEIGHT * 1.5, 'x'));
        expectCssProfile(cssProfile(cssOnly, WIDTH * 1.5, HEIGHT * 1.5, 'y'));
        // The old rendered position now lies far outside the glow.
        expectPixel(cssOnly, (X + EXTENT) * 2, Y * 2, GRAY);
        expect(paper.animation.getTime()).toBe(0);
    } finally {
        input?.destroy();
        paper.destroy();
        canvas.remove();
    }
});

test('Hover 时绘制发光空心圆环，未覆盖像素保留已知下层画面', async () => {
    const { paper, canvas, initial } = await createPaper([
        { shaderSource: GRAY_BASE },
        { shaderSource: PAPER_HUD_SHADER_SOURCE },
    ]);
    try {
        expectPixel(initial, X, Y, GRAY);
        expectPixel(initial, X + EXTENT, Y, GRAY);

        const hovered = await waitForImage(paper, () => paper.setPointerState(hoverState()));
        // Outside the effect the pointer ring returns the previous Layer unchanged.
        expectPixel(hovered, 20, 20, GRAY);
        expectPixel(hovered, 220, 140, GRAY);

        // The default cyan ring retains the lower Layer through its 0.7 alpha.
        const ring = pixelAt(hovered, X + EXTENT, Y);
        expect(ring[3]).toBe(255);
        expect(ring[2]).toBeGreaterThan(180);
        expect(ring[2]).toBeLessThan(210);
        expect(ring[2]).toBeGreaterThan(ring[1]);
        expect(ring[1]).toBeGreaterThan(ring[0]);
        // Same radius, four directions: circular geometry without device colours.
        expectPixel(hovered, X - EXTENT, Y, ring, 1);
        expectPixel(hovered, X, Y - EXTENT, ring, 1);
        expectPixel(hovered, X, Y + EXTENT, ring, 1);

        // Hollow: the centre keeps the soft glow, well below the ring's coverage.
        const centre = pixelAt(hovered, X, Y);
        expect(centre[3]).toBe(255);
        expect(centre[2]).toBeGreaterThan(GRAY[2] + 30);
        expect(ring[2] - centre[2]).toBeGreaterThan(80);
        // No filled dot, centre point or crosshair inside the glow.
        expectPixel(hovered, X + 3, Y, centre, 2);
        expectPixel(hovered, X, Y - 3, centre, 2);
        expectPixel(hovered, X + 2, Y - 2, centre, 2);

        // Soft glow: fades with distance and ends before the canvas edge.
        const near = pixelAt(hovered, X + 10, Y);
        const glow = pixelAt(hovered, X + 30, Y);
        expect(centre[2]).toBeGreaterThan(near[2]);
        expect(near[2]).toBeGreaterThan(glow[2]);
        expect(glow[2]).toBeGreaterThan(GRAY[2]);
        expectPixel(hovered, X + 90, Y, GRAY);
    } finally {
        paper.destroy();
        canvas.remove();
    }
});

test('圆环在两种已知下层底色上以半透明方式合成，未覆盖区域原样保留', async () => {
    const { paper, canvas } = await createPaper([
        { shaderSource: SPLIT_BASE },
        { shaderSource: PAPER_HUD_SHADER_SOURCE },
    ]);
    try {
        const hovered = await waitForImage(paper, () => paper.setPointerState(hoverState()));
        // Both base colours survive untouched away from the ring and glow.
        expectPixel(hovered, 20, 20, GRAY);
        expectPixel(hovered, 200, 20, [255, 0, 0, 255]);

        // (100, 80) sits on the grey side, (140, 80) on the red side, both on the ring.
        const overGray = pixelAt(hovered, X - EXTENT, Y);
        const overRed = pixelAt(hovered, X + EXTENT, Y);
        for (const ring of [overGray, overRed]) {
            expect(ring[3]).toBe(255);
            expect(ring[2]).toBeGreaterThan(160);
        }
        // The lower colour participates: red raises red, grey raises blue.
        expect(overRed[0] - overGray[0]).toBeGreaterThan(5);
        expect(overGray[2]).toBeGreaterThan(overRed[2]);
    } finally {
        paper.destroy();
        canvas.remove();
    }
});

test('真实 CanvasInput：鼠标与笔 Hover 颜色几何一致，笔侧键与 Hover 共存', async () => {
    const { paper, canvas } = await createPaper([
        { shaderSource: GRAY_BASE },
        { shaderSource: PAPER_HUD_SHADER_SOURCE },
    ]);
    let input;
    try {
        input = createInput(canvas, paper);
        const mouse = await waitForImage(paper, () => dispatchPointer(canvas, 'pointermove', { pointerType: 'mouse' }));
        // Prove the pointer path is live before comparing whole images.
        expect(pixelAt(mouse, X + EXTENT, Y)[2]).toBeGreaterThan(180);

        const pen = await waitForImage(paper, () => dispatchPointer(canvas, 'pointermove', { pointerType: 'pen' }));
        expect(pen.data).toEqual(mouse.data);

        // The side button leaves the published hover untouched, so the snapshot is
        // unchanged and nothing needs repainting.
        const requests = vi.spyOn(paper, 'requestRender');
        try {
            dispatchPointer(canvas, 'pointermove', { pointerType: 'pen', buttons: 2 });
            expect(requests).not.toHaveBeenCalled();
        } finally { requests.mockRestore(); }
    } finally {
        input?.destroy();
        paper.destroy();
        canvas.remove();
    }
});

test.for([1, 1.5, 2])('真实三层默认 Paper 与 CanvasInput：%s 倍 Hover → 接触隐藏 → 恢复 → 离开清除，暂停与零帧率仍刷新', async (scale) => {
    const options = newPaperOptions();
    const { paper, canvas, initial } = await createPaper(options.layers, options.activeLayerIndex, scale);
    let input;
    try {
        expect(paper.layers.items).toHaveLength(3);
        expect(paper.layers.active).toBe(paper.layers.items[1]);
        input = createInput(canvas, paper);
        const hovering = await waitForImage(paper, () => {
            paper.animation.pause();
            dispatchPointer(canvas, 'pointermove', { pointerType: 'pen', buttons: 0 });
        });
        expect(pixelAt(hovering, Math.floor((X + EXTENT) * scale), Math.floor(Y * scale))[2]).toBeGreaterThan(180);
        expect(paper.animation.getTime()).toBe(0);

        // Pen tip contact ends Hover; no pointerdown is dispatched, so no stroke or
        // capture changes are involved.
        const contacting = await waitForImage(paper, () => dispatchPointer(canvas, 'pointermove', {
            pointerType: 'pen', buttons: 1,
        }));
        expect(contacting.data).toEqual(initial.data);

        const restored = await waitForImage(paper, () => dispatchPointer(canvas, 'pointermove', {
            pointerType: 'pen', buttons: 0,
        }));
        expect(restored.data).toEqual(hovering.data);

        const departed = await waitForImage(paper, () => dispatchPointer(canvas, 'pointerleave'));
        expect(departed.data).toEqual(initial.data);
        expect(paper.animation.getTime()).toBe(0);
        expect(paper.isStrokeActive).toBe(false);

        // Zero frame rate still allows ordinary input-driven frames.
        const moved = await waitForImage(paper, () => {
            paper.animation.setFrameRate(0);
            paper.animation.resume();
            dispatchPointer(canvas, 'pointermove', { pointerType: 'pen', x: 60, y: 40 });
        });
        expect(pixelAt(moved, Math.floor((60 + EXTENT) * scale), Math.floor(40 * scale))[2]).toBeGreaterThan(180);
        // The previous ring position is cleared instead of keeping a stale glow.
        expectPixel(moved, Math.floor((X + EXTENT) * scale), Math.floor(Y * scale),
            pixelAt(initial, Math.floor((X + EXTENT) * scale), Math.floor(Y * scale)));
        expect(paper.animation.getTime()).toBe(0);
    } finally {
        input?.destroy();
        paper.destroy();
        canvas.remove();
    }
});

test('Pointer 开关关闭时 Hover 不显示，重新开启与调整半径后恢复', async () => {
    const { paper, canvas, initial } = await createPaper([
        { shaderSource: GRAY_BASE },
        { shaderSource: PAPER_HUD_SHADER_SOURCE },
    ]);
    try {
        const material = paper.layers.items[1].getBrushMaterial();
        expect(material.getParameterValues()).toEqual({
            n1_param_draw_color: '#1AC7FFB3',
            n1_param_erase_color: '#FF4D4DB3',
            n1_param_hover: true,
            n1_param_hover_radius: 20,
            n1_param_window: true,
            n1_param_window_follow: false,
            n1_param_window_size: 150,
            n1_param_window_gap: 8,
        });

        const hovered = await waitForImage(paper, () => paper.setPointerState(hoverState()));
        expect(pixelAt(hovered, X + EXTENT, Y)[2]).toBeGreaterThan(180);

        // Hover is retained, only the hover feature switch changes.
        const disabled = await waitForImage(paper, () => material.setParameter('n1_param_hover', false));
        expect(disabled.data).toEqual(initial.data);

        const enabled = await waitForImage(paper, () => material.setParameter('n1_param_hover', true));
        expect(enabled.data).toEqual(hovered.data);

        // The product radius parameter moves the ring without changing the base.
        const wider = await waitForImage(paper, () => material.setParameter('n1_param_hover_radius', 60));
        expect(pixelAt(wider, X + 60, Y)[2]).toBeGreaterThan(180);
        expect(pixelAt(wider, X + EXTENT, Y)[2]).toBeLessThan(150);
        expectPixel(wider, 20, 20, GRAY);
    } finally {
        paper.destroy();
        canvas.remove();
    }
});

test('书写颜色参数同时控制圆环和柔光，并支持透明度', async () => {
    const { paper, canvas, initial } = await createPaper([
        { shaderSource: GRAY_BASE },
        { shaderSource: PAPER_HUD_SHADER_SOURCE },
    ]);
    try {
        const material = paper.layers.items[1].getBrushMaterial();
        const red = await waitForImage(paper, () => {
            paper.setPointerState(hoverState());
            material.setParameter('n1_param_draw_color', '#FF0000FF');
        });
        const ring = pixelAt(red, X + EXTENT, Y);
        const glow = pixelAt(red, X + 30, Y);
        expect(ring[0]).toBeGreaterThan(230);
        expect(ring[1]).toBeLessThan(10);
        expect(ring[2]).toBeLessThan(10);
        expect(glow[0]).toBeGreaterThan(GRAY[0]);
        expect(glow[1]).toBeLessThan(GRAY[1]);
        expect(glow[2]).toBeLessThan(GRAY[2]);

        const translucent = await waitForImage(paper, () => material.setParameter('n1_param_draw_color', '#FF000080'));
        const translucentRing = pixelAt(translucent, X + EXTENT, Y);
        expect(translucentRing[0]).toBeLessThan(ring[0]);
        expect(translucentRing[1]).toBeGreaterThan(ring[1]);
        expect(translucentRing[3]).toBe(255);

        const transparent = await waitForImage(paper, () => material.setParameter('n1_param_draw_color', '#FF000000'));
        expect(transparent.data).toEqual(initial.data);
    } finally {
        paper.destroy();
        canvas.remove();
    }
});

// Window size 150 CSS px on a 240x160 canvas, inset 6 CSS px: the corner anchor
// lands at (159, 81), and following clamps the contact above the finger down to
// y = 81 while x keeps tracking the contact between 81 and 159.
const CORNER_WINDOW = [159, 81];

test('触摸视窗默认固定在右上角，跟随开关打开后改停在触点上方的位置', async () => {
    const { paper, canvas, initial } = await createPaper([
        { shaderSource: GRAY_BASE },
        { shaderSource: PAPER_HUD_SHADER_SOURCE },
    ]);
    try {
        const material = paper.layers.items[1].getBrushMaterial();
        expect(material.getParameterValues().n1_param_window_follow).toBe(false);

        // Default: the corner, whatever the contact is.
        const cornered = await waitForImage(paper, () => paper.setPointerState(touchState(100, Y)));
        expect(brightestBlue(cornered, ...CORNER_WINDOW)).toBeGreaterThan(120);
        expect(brightestBlue(cornered, 100, 81)).toBeLessThan(100);

        // Following puts the same window above the contact instead.
        const following = await waitForImage(paper, () => material.setParameter('n1_param_window_follow', true));
        expect(brightestBlue(following, 100, 81)).toBeGreaterThan(120);
        expect(brightestBlue(following, ...CORNER_WINDOW)).toBeLessThan(100);

        // It keeps tracking the contact while staying clamped on this short canvas.
        const tracked = await waitForImage(paper, () => paper.setPointerState(touchState(140, Y)));
        expect(brightestBlue(tracked, 140, 81)).toBeGreaterThan(120);
        expect(brightestBlue(tracked, 100, 81)).toBeLessThan(100);

        // Lifting the finger clears whatever was drawn.
        const lifted = await waitForImage(paper, () => paper.setPointerState({ x: 140, y: Y, device: 3, action: 0, toolType: 1, toolSize: 0.002 }));
        expect(lifted.data).toEqual(initial.data);
    } finally {
        paper.destroy();
        canvas.remove();
    }
});

test('真实 CanvasInput：Touch 不产生 Hover，Pointer 开关开启也不显示', async () => {
    const { paper, canvas, initial } = await createPaper([
        { shaderSource: GRAY_BASE },
        { shaderSource: PAPER_HUD_SHADER_SOURCE },
    ]);
    let input;
    try {
        input = createInput(canvas, paper);
        const pressed = await waitForImage(paper, () => dispatchPointer(canvas, 'pointermove', {
            pointerType: 'touch', buttons: 2,
        }));
        expect(pressed.data).toEqual(initial.data);

        // The same input path still renders a pen Hover afterwards.
        const pen = await waitForImage(paper, () => dispatchPointer(canvas, 'pointermove', {
            pointerType: 'pen', buttons: 0,
        }));
        expect(pixelAt(pen, X + EXTENT, Y)[2]).toBeGreaterThan(180);
    } finally {
        input?.destroy();
        paper.destroy();
        canvas.remove();
    }
});
