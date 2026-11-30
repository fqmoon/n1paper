// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

// Page-side module that captures the Logo Paper on a transparent background.
//
// The driver loads this file through the dev server's /@fs/ endpoint, so the
// relative imports below resolve against the repository and the bare `n1paper`
// specifiers resolve through the workspace. It builds its own canvas and its own
// Paper, and leaves the graph-paper Layer out of the description instead of
// hiding it in the Layer rail: a Layer that does not accept strokes never
// appears there.
//
// Animation is paused and the shader time is set explicitly, so every captured
// frame sits at an exact, repeatable phase. Frames come from captureImage(),
// which reads back the submitted viewport including alpha.

import { N1Paper } from 'n1paper';
import wasmUrl from 'n1paper/n1paper-core.wasm?url';
import { LOGO_PAPER_INK_LAYER_INDICES, newLogoPaperOptions } from '../../packages/app/src/logo-paper.ts';
import { replayLogoAcrossLayers } from '../../packages/app/src/logo/index.ts';

/** CSS size of the capture stage; the backing store is this times BACKING_SCALE. */
const STAGE_WIDTH = 1600;
const STAGE_HEIGHT = 1000;
/** Render larger than the final image, then downscale: cheaper than antialiasing at output size. */
const BACKING_SCALE = 2;
/** Transparent padding kept around the ink, in output pixels. */
const MARGIN = 24;
/** Output width in pixels. */
const TARGET_WIDTH = 640;

const appRoot = document.getElementById('root') ?? document.body.firstElementChild;
if (appRoot) appRoot.setAttribute('style', 'display:none');
document.documentElement.style.background = 'transparent';
document.body.style.background = 'transparent';
document.body.style.margin = '0';

const canvas = document.createElement('canvas');
canvas.style.cssText = `position:fixed;left:0;top:0;width:${STAGE_WIDTH}px;height:${STAGE_HEIGHT}px`;
document.body.appendChild(canvas);

const description = newLogoPaperOptions();
// Drop the graph paper Layer: transparent paper, everything above it unchanged.
const layers = description.layers.slice(1);
const activeLayerIndex = (description.activeLayerIndex ?? 0) - 1;

const paper = await N1Paper.create({ canvas, wasmUrl, layers, activeLayerIndex });
replayLogoAcrossLayers(paper, LOGO_PAPER_INK_LAYER_INDICES.map((index) => index - 1));
paper.resize(STAGE_WIDTH * BACKING_SCALE, STAGE_HEIGHT * BACKING_SCALE);
paper.animation.pause();

/** Resolves once a frame whose shader time is exactly `timeUs` has been submitted. */
function waitForFrame(timeUs) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            paper.removeEventListener('frame', onFrame);
            reject(new Error(`no frame submitted for animation time ${timeUs}`));
        }, 20000);
        const onFrame = (event) => {
            if (event.type !== 'frame' || event.animationTimeUs !== timeUs) return;
            clearTimeout(timer);
            paper.removeEventListener('frame', onFrame);
            resolve();
        };
        paper.addEventListener('frame', onFrame);
        paper.animation.setTime(timeUs);
    });
}

/** Smallest rectangle covering every non-transparent pixel, or null when the frame is empty. */
function opaqueBounds(context, width, height) {
    const { data } = context.getImageData(0, 0, width, height);
    let left = width, top = height, right = -1, bottom = -1;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (data[(y * width + x) * 4 + 3] === 0) continue;
            if (x < left) left = x;
            if (x > right) right = x;
            if (y < top) top = y;
            if (y > bottom) bottom = y;
        }
    }
    return right < 0 ? null : { left, top, width: right - left + 1, height: bottom - top + 1 };
}

// The ink does not move, so one geometry serves every frame; the first frame fixes it.
let crop = null;

async function toPngDataUrl(bitmap) {
    // captureImage returns straight-alpha ImageData, so a normal 2D canvas keeps alpha intact.
    const surface = document.createElement('canvas');
    surface.width = bitmap.width;
    surface.height = bitmap.height;
    const context = surface.getContext('2d', { willReadFrequently: true });
    context.drawImage(bitmap, 0, 0);
    if (!crop) {
        const bounds = opaqueBounds(context, bitmap.width, bitmap.height);
        if (!bounds) throw new Error('the captured frame is fully transparent');
        const margin = Math.round(MARGIN * (bitmap.width / STAGE_WIDTH));
        const left = Math.max(0, bounds.left - margin);
        const top = Math.max(0, bounds.top - margin);
        const right = Math.min(bitmap.width, bounds.left + bounds.width + margin);
        const bottom = Math.min(bitmap.height, bounds.top + bounds.height + margin);
        crop = { left, top, width: right - left, height: bottom - top };
    }
    const scale = TARGET_WIDTH / crop.width;
    const out = document.createElement('canvas');
    out.width = TARGET_WIDTH;
    out.height = Math.round(crop.height * scale);
    const outContext = out.getContext('2d');
    outContext.imageSmoothingEnabled = true;
    outContext.imageSmoothingQuality = 'high';
    outContext.drawImage(surface, crop.left, crop.top, crop.width, crop.height, 0, 0, out.width, out.height);
    bitmap.close();
    const blob = await new Promise((resolve) => out.toBlob(resolve, 'image/png'));
    return await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
    });
}

window.__capture = {
    canvas,
    size: () => ({ ...crop }),
    /** Renders one frame at shader time `timeUs` and returns it as a PNG data URL. */
    async shot(timeUs) {
        await waitForFrame(timeUs);
        return await toPngDataUrl(await paper.captureImage());
    },
};
