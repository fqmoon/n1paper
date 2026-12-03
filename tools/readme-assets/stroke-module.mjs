// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

// Page-side module that writes "-1paper" on a Paper and captures the writing.
//
// Opaque page, unlike the Logo capture: this clip is about the grid, the ink and
// the leaves that fly off the pen, so the graph paper Layer stays.
//
// The writing is driven, not recorded: every frame advances the stroke by a
// fixed share of its length, moves the pointer to the newest sample with the
// button held, and sets the shader time explicitly. Leaves spawn from the
// pointer, so they appear exactly where the pen was on that frame.

import { N1Paper } from 'n1paper';
import wasmUrl from 'n1paper/n1paper-core.wasm?url';
import { PAPER_BACKGROUND_SHADER_SOURCE } from '../../packages/app/src/paper-background.ts';
import GHOST_PEN_SHADER_SOURCE from '../../packages/app/src/shaders/ghost-pen.wgsl?raw';
import FALLING_LEAVES_SHADER_SOURCE from '../../packages/app/src/shaders/falling-leaves.wgsl?raw';

const STAGE_WIDTH = 1600;
const STAGE_HEIGHT = 1000;
const BACKING_SCALE = 1;
const TARGET_WIDTH = 1600;
/** The App paints the Paper white behind the canvas; the captured frame carries that colour. */
const PAPER_COLOR = '#FFFFFF';
/** Transparent-free band around the ink, in stage pixels: room for the leaves to fly. */
const CROP_MARGIN_X = 60;
const CROP_MARGIN_Y = 90;

/** Frame pacing: 25fps, matching the README spec. */
const STEP_US = 40_000;

/** Text layout in view space: x across the width, y up from the top edge. */
const TEXT_LEFT = 0.12;
const TEXT_WIDTH = 0.76;
const BASELINE_Y = -0.36;
const GAP_BETWEEN_STROKES_S = 0.10;
/** Pen pressure stand-in: stroke radius in view units at the thin and thick end. */
const RADIUS_THIN = 0.0042;
const RADIUS_THICK = 0.0064;
/** Hand tremor: how far the pen wanders off the ideal path, as a fraction of viewport width. */
const JITTER = 0.0015;
/** Per-stroke baseline drift, so succeeding lines do not sit perfectly level. */
const DRIFT = 0.0016;

/**
 * Monoline glyphs in a local box: x advances to the right, y is measured from the
 * baseline with 1 as the cap height, negative below it. Each entry is a set of
 * polylines because a letter is not always one pen movement.
 */
const GLYPHS = {
    '-': { advance: 0.50, paths: [[[0.06, 0.52], [0.44, 0.52]]] },
    '1': { advance: 0.50, paths: [[[0.10, 0.80], [0.34, 1.00], [0.34, 0.00]]] },
    'p': {
        advance: 0.66,
        paths: [
            [[0.06, 0.80], [0.06, -0.38]],
            [[0.06, 0.58], [0.34, 0.64], [0.50, 0.44], [0.44, 0.16], [0.16, 0.06], [0.06, 0.14]],
        ],
    },
    'a': {
        advance: 0.66,
        paths: [
            [[0.44, 0.56], [0.18, 0.52], [0.08, 0.30], [0.18, 0.06], [0.42, 0.12], [0.46, 0.34]],
            [[0.46, 0.56], [0.46, 0.02], [0.58, 0.09]],
        ],
    },
    'e': {
        advance: 0.62,
        paths: [
            // An oval with the bar inside it, not a bar running across the top.
            [[0.48, 0.32], [0.30, 0.40], [0.10, 0.34], [0.05, 0.18], [0.22, 0.04], [0.42, 0.10], [0.47, 0.24]],
            [[0.12, 0.27], [0.42, 0.29]],
        ],
    },
    'r': { advance: 0.56, paths: [[[0.08, 0.58], [0.08, 0.02]], [[0.08, 0.42], [0.26, 0.58], [0.44, 0.48]]] },
};
const TEXT = '-1paper';
const LETTER_GAP = 0.20;
/** Seconds per unit of letter advance: the whole word takes about 3.4s of pen movement. */
const SECONDS_PER_UNIT = 0.62;

/** Uniform Catmull-Rom through the control points, so corners become curves. */
function smooth(points, samplesPerSegment = 12) {
    if (points.length < 3) return points;
    const result = [];
    for (let index = 0; index < points.length - 1; index++) {
        const p0 = points[Math.max(0, index - 1)];
        const p1 = points[index];
        const p2 = points[index + 1];
        const p3 = points[Math.min(points.length - 1, index + 2)];
        for (let step = 0; step < samplesPerSegment; step++) {
            const t = step / samplesPerSegment;
            const t2 = t * t;
            const t3 = t2 * t;
            result.push([
                0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
                0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
            ]);
        }
    }
    result.push(points[points.length - 1]);
    return result;
}

/** Even arc-length resampling, so no segment is drawn faster than another. */
function resample(points, spacing) {
    const lengths = [0];
    for (let index = 1; index < points.length; index++) {
        const dx = points[index][0] - points[index - 1][0];
        const dy = points[index][1] - points[index - 1][1];
        lengths.push(lengths[index - 1] + Math.hypot(dx, dy));
    }
    const total = lengths[lengths.length - 1];
    if (total === 0) return [points[0]];
    const count = Math.max(2, Math.round(total / spacing));
    const result = [];
    let cursor = 1;
    for (let step = 0; step <= count; step++) {
        const target = (total * step) / count;
        while (cursor < lengths.length - 1 && lengths[cursor] < target) cursor++;
        const span = lengths[cursor] - lengths[cursor - 1] || 1;
        const ratio = (target - lengths[cursor - 1]) / span;
        result.push([
            points[cursor - 1][0] + (points[cursor][0] - points[cursor - 1][0]) * ratio,
            points[cursor - 1][1] + (points[cursor][1] - points[cursor - 1][1]) * ratio,
        ]);
    }
    return result;
}

/** Deterministic phase source: the same seed reproduces the same hand tremor. */
function phases(seed) {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let value = state;
        value = Math.imul(value ^ (value >>> 15), value | 1);
        value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
        return ((((value ^ (value >>> 14)) >>> 0) / 0x1_0000_0000) * 2 - 1) * Math.PI;
    };
}

/**
 * Pushes a polyline sideways by a smooth tremor and lets it drift slightly off
 * level, both measured along the path. White noise would leave the stroke fuzzy;
 * three harmonics keep it reading as a hand.
 */
function addTremor(points, seed) {
    const next = phases(seed);
    const phase = [next(), next(), next()];
    const drift = (next() / Math.PI) * DRIFT;
    const lengths = [0];
    for (let index = 1; index < points.length; index++) {
        lengths.push(lengths[index - 1] + Math.hypot(
            points[index][0] - points[index - 1][0],
            points[index][1] - points[index - 1][1],
        ));
    }
    return points.map(([x, y], index) => {
        const before = points[Math.max(0, index - 1)];
        const after = points[Math.min(points.length - 1, index + 1)];
        const dx = after[0] - before[0];
        const dy = after[1] - before[1];
        const norm = Math.hypot(dx, dy) || 1;
        const distance = lengths[index];
        const tremor = JITTER * (
            0.60 * Math.sin(90 * distance + phase[0])
            + 0.28 * Math.sin(210 * distance + phase[1])
            + 0.12 * Math.sin(430 * distance + phase[2])
        );
        const offset = tremor + drift * distance;
        return [x - (dy / norm) * offset, y + (dx / norm) * offset];
    });
}

/** Pen width profile: quick to full width, thin again at the lift. */
function radiusAt(fraction) {
    const taper = Math.min(1, fraction / 0.12, (1 - fraction) / 0.12);
    const shaped = 0.35 + 0.65 * Math.sqrt(Math.max(0, taper));
    return RADIUS_THIN + (RADIUS_THICK - RADIUS_THIN) * shaped;
}

/** All pen movements of the word, in view space, with their own duration. */
function buildStrokes() {
    const totalAdvance = [...TEXT].reduce((sum, character) => sum + GLYPHS[character].advance + LETTER_GAP, 0) - LETTER_GAP;
    const unit = TEXT_WIDTH / totalAdvance;
    const strokes = [];
    let penX = TEXT_LEFT;
    let seed = 0x9e3779b9;
    for (const character of TEXT) {
        const glyph = GLYPHS[character];
        for (const path of glyph.paths) {
            const placed = path.map(([x, y]) => [penX + x * unit, BASELINE_Y + y * unit]);
            const points = resample(addTremor(smooth(placed), seed++), 0.0016 * unit / 0.16);
            const samples = points.map(([x, y], index) => ({
                x, y, radius: radiusAt(index / (points.length - 1)),
            }));
            strokes.push({ samples, seconds: (glyph.advance * unit) / SECONDS_PER_UNIT });
        }
        penX += (glyph.advance + LETTER_GAP) * unit;
    }
    return strokes;
}

const canvas = document.createElement('canvas');
canvas.style.cssText = `position:fixed;left:0;top:0;width:${STAGE_WIDTH}px;height:${STAGE_HEIGHT}px`;
const appRoot = document.getElementById('root') ?? document.body.firstElementChild;
if (appRoot) appRoot.setAttribute('style', 'display:none');
document.body.style.margin = '0';
document.body.appendChild(canvas);

const paper = await N1Paper.create({
    canvas, wasmUrl,
    layers: [
        { shaderSource: PAPER_BACKGROUND_SHADER_SOURCE },
        { shaderSource: GHOST_PEN_SHADER_SOURCE },
        { shaderSource: FALLING_LEAVES_SHADER_SOURCE },
    ],
    activeLayerIndex: 1,
});
paper.resize(STAGE_WIDTH * BACKING_SCALE, STAGE_HEIGHT * BACKING_SCALE);
paper.animation.pause();

// Bigger, longer-lived leaves than the template default: at this stage size the
// default 20px reads as a speck rather than a leaf.
const leaves = paper.layers.items[2].getBrushMaterial();
leaves.setParameter('n1_param_count', 16);
leaves.setParameter('n1_param_size', 56);
leaves.setParameter('n1_param_speed', 88);
leaves.setParameter('n1_param_life', 2.4);
leaves.setParameter('n1_param_roll', 1.2);

const strokes = buildStrokes();
const resolution = { x: canvas.width, y: canvas.height };

// The band that will ship: the ink plus room for leaves, not the whole stage.
// View space has its y axis up, so the top-most ink is the smallest pixel row.
const inkBounds = (() => {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const { samples } of strokes) {
        for (const { x, y } of samples) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
        }
    }
    return { minX, maxX, minY, maxY };
})();

const crop = {
    left: Math.max(0, Math.round(inkBounds.minX * resolution.x - CROP_MARGIN_X)),
    top: Math.max(0, Math.round(-inkBounds.maxY * resolution.x - CROP_MARGIN_Y)),
    right: Math.min(resolution.x, Math.round(inkBounds.maxX * resolution.x + CROP_MARGIN_X)),
    bottom: Math.min(resolution.y, Math.round(-inkBounds.minY * resolution.x + CROP_MARGIN_Y)),
};
crop.width = crop.right - crop.left;
crop.height = crop.bottom - crop.top;

/** View space to the pointer's render-pixel space: y flips, both scale with width. */
function pointerAt(sample, down) {
    return {
        x: sample.x * resolution.x,
        y: -sample.y * resolution.x,
        device: 2,
        action: down ? 2 : 1,
        toolType: 1,
        toolSize: 0.002,
    };
}

/** Frame → how many samples of which stroke exist; -1 means the pen is lifted. */
function buildSchedule() {
    const frames = [];
    strokes.forEach((stroke, index) => {
        const count = Math.max(2, Math.round((stroke.seconds * 1_000_000) / STEP_US));
        for (let step = 0; step < count; step++) {
            const target = Math.ceil(((step + 1) / count) * stroke.samples.length);
            frames.push({ stroke: index, count: Math.min(stroke.samples.length, target) });
        }
        const gap = Math.round((GAP_BETWEEN_STROKES_S * 1_000_000) / STEP_US);
        if (index < strokes.length - 1) for (let step = 0; step < gap; step++) frames.push({ stroke: -1, count: 0 });
    });
    // Hold the finished page on screen while the leaves settle.
    for (let step = 0; step < 26; step++) frames.push({ stroke: -1, count: 0 });
    return frames;
}

const schedule = buildSchedule();

function toPngDataUrl(bitmap) {
    // Read the size first: close() resets an ImageBitmap's dimensions to zero.
    const width = bitmap.width;
    const height = bitmap.height;
    const surface = document.createElement('canvas');
    surface.width = width;
    surface.height = height;
    const context = surface.getContext('2d');
    context.fillStyle = PAPER_COLOR;
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    const out = document.createElement('canvas');
    out.width = TARGET_WIDTH;
    out.height = Math.round(crop.height * (TARGET_WIDTH / crop.width));
    const outContext = out.getContext('2d');
    outContext.imageSmoothingEnabled = true;
    outContext.imageSmoothingQuality = 'high';
    outContext.drawImage(surface, crop.left, crop.top, crop.width, crop.height, 0, 0, out.width, out.height);
    return out.toDataURL('image/png');
}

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

// Progressive writer state, advanced one frame at a time.
let openStroke = -1;
let written = 0;
let lastSample = null;

async function renderFrame(index) {
    const plan = schedule[Math.min(index, schedule.length - 1)];
    const timeUs = index * STEP_US;
    if (plan.stroke !== openStroke) {
        if (openStroke !== -1) paper.endStroke();
        openStroke = plan.stroke;
        written = 0;
        if (openStroke !== -1) paper.beginStroke(strokes[openStroke].samples[0]);
    }
    if (openStroke !== -1) {
        const { samples } = strokes[openStroke];
        for (; written < plan.count; written++) {
            paper.addStrokePoint(samples[written]);
            lastSample = samples[written];
        }
    }
    if (lastSample) paper.setPointerState(pointerAt(lastSample, openStroke !== -1));
    await waitForFrame(timeUs);
    return await toPngDataUrl(await paper.captureImage());
}

window.__capture = {
    frames: schedule.length,
    size: () => ({ width: TARGET_WIDTH, height: Math.round(crop.height * (TARGET_WIDTH / crop.width)), crop }),
    /** Commits the whole word at once: a fast way to check the letterforms. */
    async preview(timeUs = 0) {
        for (const stroke of strokes) {
            paper.beginStroke(stroke.samples[0]);
            for (const sample of stroke.samples.slice(1)) paper.addStrokePoint(sample);
            paper.endStroke();
        }
        paper.setPointerState(pointerAt(strokes[0].samples[0], false));
        await waitForFrame(timeUs);
        return await toPngDataUrl(await paper.captureImage());
    },
    frame: renderFrame,
};
