// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

// The Cornell box is anchored to the paper, so its camera is derived from the
// paper view instead of a camera parameter. These cases pin that projection: the
// hole must sit exactly where the paper mapping puts it, the outside must stay a
// flat gray that never enters the path tracer, and the 4:3 preview composition
// must stay centred at seven tenths of the card height.

import { expect, test } from 'vitest';
import { N1Paper } from 'n1paper';
import wasmUrl from 'n1paper/n1paper-core.wasm?url';
import { PERSIST_CORNELL_BOX_SHADER_TEMPLATE_UUID } from './shader-template';
import { EXPERIMENTAL_SHADER_TEMPLATES } from './system-shader-templates';

/** `N1_OUTSIDE` written by the template: 0.22 in the layer's output encoding. */
const GRAY = 56;

const template = EXPERIMENTAL_SHADER_TEMPLATES.find(({ uuid }) => uuid === PERSIST_CORNELL_BOX_SHADER_TEMPLATE_UUID);
if (!template) throw new Error('The experimental Cornell box template is not registered');

function readBitmap(bitmap) {
    const copy = document.createElement('canvas');
    copy.width = bitmap.width;
    copy.height = bitmap.height;
    const context = copy.getContext('2d');
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, copy.width, copy.height);
    return { width: copy.width, height: copy.height, data };
}

function pixelAt(image, x, y) {
    const offset = (y * image.width + x) * 4;
    return Array.from(image.data.subarray(offset, offset + 4));
}

function nextFrame(paper, action) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { cleanup(); reject(new Error('Cornell box frame timed out')); }, 5000);
        const onFrame = () => { cleanup(); resolve(); };
        const onError = (event) => { cleanup(); reject(event.error); };
        const cleanup = () => {
            clearTimeout(timer);
            paper.removeEventListener('frame', onFrame);
            paper.removeEventListener('rendererror', onError);
        };
        paper.addEventListener('frame', onFrame);
        paper.addEventListener('rendererror', onError);
        action();
    });
}

/** Persistence advances once per redraw, so a settled image needs requested frames. */
async function render(paper, count) {
    for (let index = 0; index < count; index += 1) await nextFrame(paper, () => paper.requestRender());
}

async function capture(paper) {
    await render(paper, 20);
    const bitmap = await paper.captureImage();
    try {
        return readBitmap(bitmap);
    } finally {
        bitmap.close();
    }
}

/** Bounding box of pixels that differ from the flat outside gray. */
function contentBox(image) {
    let minX = Infinity; let minY = Infinity; let maxX = -1; let maxY = -1;
    for (let y = 0; y < image.height; y += 1) {
        for (let x = 0; x < image.width; x += 1) {
            const [r, g, b] = pixelAt(image, x, y);
            if (Math.abs(r - GRAY) + Math.abs(g - GRAY) + Math.abs(b - GRAY) > 12) {
                minX = Math.min(minX, x); maxX = Math.max(maxX, x);
                minY = Math.min(minY, y); maxY = Math.max(maxY, y);
            }
        }
    }
    return { minX, minY, maxX, maxY };
}

/** The one-pixel antialiasing band and the 1.5px inset shift an edge by a pixel or two. */
function expectBox(actual, expected) {
    for (const key of ['minX', 'minY', 'maxX', 'maxY']) {
        expect(Math.abs(actual[key] - expected[key]), `${key}: ${actual[key]} vs ${expected[key]}`).toBeLessThanOrEqual(1.5);
    }
}

async function createPaper(width, height) {
    const canvas = document.createElement('canvas');
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    document.body.append(canvas);
    const paper = await N1Paper.create({ canvas, wasmUrl, layers: [{ shaderSource: template.shaderSource }], activeLayerIndex: 0 });
    paper.animation.pause();
    paper.resize(width, height);
    return { paper, canvas };
}

async function withPaper(width, height, run) {
    const { paper, canvas } = await createPaper(width, height);
    try {
        const material = paper.layers.items[0].getBrushMaterial();
        expect(material.getShaderCompilationDiagnostics()).toEqual([]);
        expect(material.isUsingFallbackPipeline()).toBe(false);
        await run(paper);
    } finally {
        paper.destroy();
        canvas.remove();
    }
}

// 16:9 canvas. The hole spans page x 0.2375..0.7625, y -0.6375..-0.1125, while a
// 16:9 view only reaches y -0.5625, so the bottom is deliberately off-screen.
// Width-normalised mapping: screen x = page.x * 320, screen y = -page.y * 320.
test('Cornell box camera follows the paper view and cuts everything outside the hole', async () => {
    await withPaper(320, 180, async (paper) => {
        const first = await capture(paper);
        expect(pixelAt(first, 4, 4)).toEqual([GRAY, GRAY, GRAY, 255]);
        expect(pixelAt(first, 315, 175)).toEqual([GRAY, GRAY, GRAY, 255]);
        expectBox(contentBox(first), { minX: 77, minY: 37, maxX: 242, maxY: 179 });

        // zoom 0.5 anchored at the top-left keeps the view origin; the hole halves.
        paper.zoomAt(0.5, 0, 0);
        expectBox(contentBox(await capture(paper)), { minX: 39, minY: 19, maxX: 120, maxY: 100 });

        // zoom 4 centred on the hole: it is wider than the viewport, so no gray may
        // remain. pan() takes view units, hence the zoom factor.
        paper.zoomAt(1, 0, 0);
        paper.zoomAt(4, 0, 0);
        paper.pan(-0.375 * 4, 0.3047 * 4);
        const zoomedIn = await capture(paper);
        for (const [x, y] of [[2, 2], [317, 2], [2, 177], [317, 177]]) {
            const [r, g, b] = pixelAt(zoomedIn, x, y);
            expect(Math.abs(r - GRAY) + Math.abs(g - GRAY) + Math.abs(b - GRAY), `corner ${x},${y}`).toBeGreaterThan(12);
        }
    });
});

// The template library renders this aspect, and the template's default placement
// targets it: the hole must stay centred and cover seven tenths of the height.
test('Cornell box keeps the 4:3 preview composition centred at seven tenths', async () => {
    await withPaper(240, 180, async (paper) => {
        const box = contentBox(await capture(paper));
        // An even-width bounding box centres on a half pixel, hence the 1px tolerance.
        expect(Math.abs((box.minX + box.maxX) / 2 - 120)).toBeLessThanOrEqual(1);
        expect(Math.abs((box.minY + box.maxY) / 2 - 90)).toBeLessThanOrEqual(1);
        // 70% of 180 is 126; the 1.5px inset and the AA band trim about two pixels.
        expect(Math.abs((box.maxY - box.minY + 1) - 126)).toBeLessThanOrEqual(4);
        expect(Math.abs((box.maxX - box.minX + 1) - 126)).toBeLessThanOrEqual(4);
    });
});
