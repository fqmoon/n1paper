// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

// The experimental Cornell box carries a blue glowing ball that also lights the
// room. These cases pin what the template promises: the ball starts at the room
// centre, the last Point of the newest visible stroke moves it, undo returns it to
// the centre, the stroke can never drag its centre out of the room, and it lights
// the room from where it sits.

import { expect, test } from 'vitest';
import { N1Paper } from 'n1paper';
import wasmUrl from 'n1paper/n1paper-core.wasm?url';
import { PERSIST_CORNELL_BOX_SHADER_TEMPLATE_UUID } from './shader-template';
import { EXPERIMENTAL_SHADER_TEMPLATES } from './system-shader-templates';

const WIDTH = 320;
const HEIGHT = 180;
/** The room centre, which is the ball's default position, at the default view. */
const ROOM_CENTRE_PAGE = [0.5, -0.375];

const template = EXPERIMENTAL_SHADER_TEMPLATES.find(({ uuid }) => uuid === PERSIST_CORNELL_BOX_SHADER_TEMPLATE_UUID);
if (!template) throw new Error('The experimental Cornell box template is not registered');

/** Page coordinates to canvas pixels: one world unit is WIDTH pixels at zoom 1. */
function pageToScreen([x, y]) {
    return [Math.round(x * WIDTH), Math.round(-y * WIDTH)];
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

function pixelAt(image, [x, y]) {
    const offset = (y * image.width + x) * 4;
    return Array.from(image.data.subarray(offset, offset + 4));
}

/**
 * The ball's saturated core: the only pixel in the scene that is this blue while
 * still bright. The ceiling lamp is white and the walls it lights stay far less
 * saturated, so this signature identifies the ball's body rather than its glow.
 */
function isBallCore([r, g, b]) {
    return b >= 240 && r <= 120 && g >= 100 && g <= 200;
}

function isBlueLitWall([r, , b]) {
    return b - r >= 8;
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
async function capture(paper, frames = 24) {
    for (let index = 0; index < frames; index += 1) await nextFrame(paper, () => paper.requestRender());
    const bitmap = await paper.captureImage();
    try {
        return readBitmap(bitmap);
    } finally {
        bitmap.close();
    }
}

async function drawStroke(paper, points) {
    const [first, ...rest] = points;
    await nextFrame(paper, () => paper.beginStroke({ x: first[0], y: first[1], radius: 0.02 }));
    for (const point of rest) {
        await nextFrame(paper, () => paper.addStrokePoint({ x: point[0], y: point[1], radius: 0.02 }));
    }
    await nextFrame(paper, () => paper.endStroke());
}

async function withPaper(run) {
    const canvas = document.createElement('canvas');
    canvas.style.width = `${WIDTH}px`;
    canvas.style.height = `${HEIGHT}px`;
    document.body.append(canvas);
    const paper = await N1Paper.create({ canvas, wasmUrl, layers: [{ shaderSource: template.shaderSource }], activeLayerIndex: 0 });
    paper.animation.pause();
    paper.resize(WIDTH, HEIGHT);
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

/** A stroke end inside the room, clear of both boxes. */
const OPEN_PAGE_POINT = [0.62, -0.20];
/** Outside the room: page (0.95, -0.05) maps to room (1.71, 1.24), past the wall and ceiling. */
const OUTSIDE_PAGE_POINT = [0.95, -0.05];
/** Room (1, 1) — where that stroke's centre is clamped — at the ball's own depth. */
const CLAMPED_CORNER_PAGE = [0.706, -0.169];

test('Cornell box starts with a blue glowing ball at the room centre', async () => {
    await withPaper(async (paper) => {
        const centre = pageToScreen(ROOM_CENTRE_PAGE);
        const pixel = pixelAt(await capture(paper), centre);
        // Blue rather than blown out white: the red channel stays low.
        expect(isBallCore(pixel), `pixel at the room centre: ${pixel}`).toBe(true);
    });
});

test('Cornell box moves the ball to the last point of the newest stroke only', async () => {
    await withPaper(async (paper) => {
        const earlier = [0.40, -0.24];
        await drawStroke(paper, [earlier, OPEN_PAGE_POINT]);
        const image = await capture(paper);

        // The last Point of the stroke carries the ball.
        expect(isBallCore(pixelAt(image, pageToScreen(OPEN_PAGE_POINT)))).toBe(true);
        // Every earlier Point is ignored: the first one keeps a plain wall pixel.
        expect(isBallCore(pixelAt(image, pageToScreen(earlier)))).toBe(false);
        // Nothing is left at the default position either.
        expect(isBallCore(pixelAt(image, pageToScreen(ROOM_CENTRE_PAGE)))).toBe(false);
    });
});

test('Cornell box sends the ball back to the room centre when the stroke is undone', async () => {
    await withPaper(async (paper) => {
        await drawStroke(paper, [OPEN_PAGE_POINT]);
        await nextFrame(paper, () => paper.undo());
        const image = await capture(paper);
        expect(isBallCore(pixelAt(image, pageToScreen(ROOM_CENTRE_PAGE)))).toBe(true);
        expect(isBallCore(pixelAt(image, pageToScreen(OPEN_PAGE_POINT)))).toBe(false);
    });
});

test('Cornell box takes the ball colour from the ball colour parameter', async () => {
    await withPaper(async (paper) => {
        const material = paper.layers.items[0].getBrushMaterial();
        material.setParameter('n1_param_ball_color', '#FF0000FF');
        const [r, , b] = pixelAt(await capture(paper), pageToScreen(ROOM_CENTRE_PAGE));
        // The red setting must replace the default blue rather than add to it.
        expect(b).toBeLessThan(80);
        expect(r).toBeGreaterThan(200);
    });
});

test('Cornell box keeps a desaturated ball colour instead of washing it to white', async () => {
    await withPaper(async (paper) => {
        const material = paper.layers.items[0].getBrushMaterial();
        // A pale blue whose channels all exceed the tone curve's knee once the light
        // strength is applied: only a hue-preserving display keeps it pale blue.
        material.setParameter('n1_param_ball_color', '#6080C0FF');
        const [r, g, b] = pixelAt(await capture(paper), pageToScreen(ROOM_CENTRE_PAGE));
        expect(b, `pale blue ball: ${[r, g, b]}`).toBeGreaterThanOrEqual(230);
        expect(b - r).toBeGreaterThanOrEqual(40);
        expect(r).toBeGreaterThan(60);
    });
});

test('Cornell box lights the room from the ball', async () => {
    // The plain back wall just right of the ball, outside its core.
    await withPaper(async (paper) => {
        const pixel = pixelAt(await capture(paper), [176, 120]);
        expect(isBlueLitWall(pixel), `ball light reaches the neighbouring wall: ${pixel}`).toBe(true);
    });
});

test('Cornell box keeps the ball centre inside the room when the stroke leaves the hole', async () => {
    await withPaper(async (paper) => {
        await drawStroke(paper, [OUTSIDE_PAGE_POINT]);
        const image = await capture(paper);
        // The centre stops at the wall and ceiling, so the ball sits half buried in
        // the corner instead of leaving the room.
        const corner = pageToScreen(CLAMPED_CORNER_PAGE);
        expect(isBallCore(pixelAt(image, corner)), `clamped ball at ${corner}`).toBe(true);
    });
});
