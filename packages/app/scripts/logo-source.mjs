// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

// The Logo reference document is the single source of the geometry and the ink
// widths. This module reads it, resolves the transform chain and the widths,
// samples the paths, and renders the committed data module. It runs only at
// build time: the App imports the rendered data, never this file's inputs.

import { readFile } from 'node:fs/promises';
import {
    composeAffine,
    flattenSubpath,
    parseSvgPath,
    piecewiseWidth,
    svgPathToStrokes,
    translateAffine,
} from 'svg-stroke';

/** Where the reference document lives, relative to the repository root. */
export const LOGO_SOURCE_PATH = new URL('../../../docs/logo/logo.svg', import.meta.url);

/**
 * Output-space tolerance: the largest distance the polyline may stray from the
 * real curve. It is a world-unit value, so the mapping below is part of it.
 */
export const TOLERANCE = 3e-4;

/** The document's page size; the layout maps it to a square in world space. */
const PAGE_SIZE = 512;
/** Side of that square in world units (viewport-width normalized). */
const PAGE_WORLD_SIZE = 0.525;
/** Where the page centre lands in world space, with view Y pointing up. */
const PAGE_CENTRE = { x: 0.5, y: -0.375 };

const PAGE_TO_WORLD = {
    a: PAGE_WORLD_SIZE / PAGE_SIZE,
    b: 0,
    c: 0,
    d: -PAGE_WORLD_SIZE / PAGE_SIZE,
    e: PAGE_CENTRE.x - (PAGE_WORLD_SIZE / PAGE_SIZE) * (PAGE_SIZE / 2),
    f: PAGE_CENTRE.y + (PAGE_WORLD_SIZE / PAGE_SIZE) * (PAGE_SIZE / 2),
};

/** The continuous run that carries the mark; it is the one drawn with a profile. */
const CENTRELINE_ID = 'path1';

/**
 * The document is the reference for the ink, not a sketch of it: the mark is
 * drawn there as a filled outline, and this module reproduces it as a swept
 * circle whose width varies along the stroke. The width is not written down
 * here. It is fitted at build time by comparing coverage, so the archive
 * follows the drawing rather than someone's taste.
 */

/** Largest share of the reference ink area the fitted profile may miss. */
const FIT_DELTA = 0.005;

/** Grid step of the coverage comparison, in page units. */
const FIT_STEP = 0.8;

/** No stop may sit closer than this to its neighbour, in progress. */
const FIT_MIN_SPACING = 0.02;

/** Progress resolution of the profile lookup used while scoring a candidate. */
const FIT_LOOKUP = 2048;

/** How far past the ink a grid cell can still be covered by a stroke, in page units. */
const FIT_MARGIN = 32;

/** Flattening tolerance for the geometry the fit compares, in page units. */
const FIT_FLATTEN = 0.02;

function fail(message) {
    return new Error(`docs/logo/logo.svg: ${message}`);
}

/** Flattens every run of a path into one point list, in the path's own space. */
function flattenPath(data, tolerance) {
    const runs = parseSvgPath(data);
    if (runs.length === 0) throw fail('the path has no run to flatten');
    return runs.flatMap((run) => flattenSubpath(run, { tolerance }).points);
}

/** Marks the grid cells the filled outline covers, with the document's nonzero rule. */
function fillMask(outline, box, cols, rows) {
    const ink = new Uint8Array(cols * rows);
    for (let row = 0; row < rows; row += 1) {
        const y = box.minY + (row + 0.5) * FIT_STEP;
        const crossings = [];
        for (let index = 1; index < outline.length; index += 1) {
            const a = outline[index - 1];
            const b = outline[index];
            if (a.y <= y === b.y <= y) continue;
            crossings.push({ x: a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x), direction: b.y > a.y ? 1 : -1 });
        }
        crossings.sort((left, right) => left.x - right.x);
        let winding = 0;
        for (let index = 0; index < crossings.length - 1; index += 1) {
            winding += crossings[index].direction;
            if (winding === 0) continue;
            const from = Math.max(0, Math.ceil((crossings[index].x - box.minX) / FIT_STEP - 0.5));
            const to = Math.min(cols - 1, Math.floor((crossings[index + 1].x - box.minX) / FIT_STEP - 0.5));
            for (let col = from; col <= to; col += 1) ink[row * cols + col] = 1;
        }
    }
    return ink;
}

/**
 * For every grid cell: how far it sits from the centreline, and how far along
 * the stroke its closest point is. Cells beyond FIT_MARGIN are left at
 * Infinity, since no radius in the mark reaches them.
 */
function distanceField(centreline, progress, box, cols, rows) {
    const dist = new Float32Array(cols * rows).fill(Infinity);
    const at = new Float32Array(cols * rows);
    for (let index = 1; index < centreline.length; index += 1) {
        const from = centreline[index - 1];
        const to = centreline[index];
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const lengthSquared = dx * dx + dy * dy;
        const colFrom = Math.max(0, Math.floor((Math.min(from.x, to.x) - FIT_MARGIN - box.minX) / FIT_STEP));
        const colTo = Math.min(cols - 1, Math.ceil((Math.max(from.x, to.x) + FIT_MARGIN - box.minX) / FIT_STEP));
        const rowFrom = Math.max(0, Math.floor((Math.min(from.y, to.y) - FIT_MARGIN - box.minY) / FIT_STEP));
        const rowTo = Math.min(rows - 1, Math.ceil((Math.max(from.y, to.y) + FIT_MARGIN - box.minY) / FIT_STEP));
        for (let row = rowFrom; row <= rowTo; row += 1) {
            const y = box.minY + (row + 0.5) * FIT_STEP;
            for (let col = colFrom; col <= colTo; col += 1) {
                const x = box.minX + (col + 0.5) * FIT_STEP;
                const raw = lengthSquared === 0 ? 0 : ((x - from.x) * dx + (y - from.y) * dy) / lengthSquared;
                const u = raw < 0 ? 0 : raw > 1 ? 1 : raw;
                const distance = Math.hypot(x - (from.x + dx * u), y - (from.y + dy * u));
                const cell = row * cols + col;
                if (distance < dist[cell]) {
                    dist[cell] = distance;
                    at[cell] = progress[index - 1] + (progress[index] - progress[index - 1]) * u;
                }
            }
        }
    }
    return { dist, at };
}

/**
 * Width of the profile at one progress, linear between the stops and held flat
 * outside them.
 */
function widthAt(stops, progress) {
    if (progress <= stops[0][0]) return stops[0][1];
    for (let index = 1; index < stops.length; index += 1) {
        const [to, toWidth] = stops[index];
        if (progress <= to || index === stops.length - 1) {
            const [from, fromWidth] = stops[index - 1];
            const span = to - from;
            const ratio = span > 0 ? Math.min(1, Math.max(0, (progress - from) / span)) : 1;
            return fromWidth + (toWidth - fromWidth) * ratio;
        }
    }
    return stops[stops.length - 1][1];
}

/** Least squares widths for a fixed set of stop positions. */
function solveWidths(targets, positions) {
    const count = positions.length;
    const matrix = Array.from({ length: count }, () => new Float64Array(count));
    const vector = new Float64Array(count);
    for (const { progress, width, weight } of targets) {
        const basis = new Float64Array(count);
        if (progress <= positions[0]) basis[0] = 1;
        else if (progress >= positions[count - 1]) basis[count - 1] = 1;
        else {
            for (let index = 1; index < count; index += 1) {
                if (progress <= positions[index]) {
                    const span = positions[index] - positions[index - 1];
                    const ratio = span > 0 ? (progress - positions[index - 1]) / span : 1;
                    basis[index - 1] = 1 - ratio;
                    basis[index] = ratio;
                    break;
                }
            }
        }
        for (let row = 0; row < count; row += 1) {
            if (basis[row] === 0) continue;
            vector[row] += weight * basis[row] * width;
            for (let col = 0; col < count; col += 1) {
                if (basis[col] !== 0) matrix[row][col] += weight * basis[row] * basis[col];
            }
        }
    }
    for (let row = 1; row < count; row += 1) {
        const factor = matrix[row][row - 1] / matrix[row - 1][row - 1];
        if (!Number.isFinite(factor)) continue;
        for (let col = 0; col < count; col += 1) matrix[row][col] -= factor * matrix[row - 1][col];
        vector[row] -= factor * vector[row - 1];
    }
    const widths = new Float64Array(count);
    for (let row = count - 1; row >= 0; row -= 1) {
        let sum = vector[row];
        for (let col = row + 1; col < count; col += 1) sum -= matrix[row][col] * widths[col];
        widths[row] = matrix[row][row] === 0 ? 0 : sum / matrix[row][row];
    }
    return Array.from(widths, (value) => (Number.isFinite(value) && value > 0 ? value : 0));
}

/**
 * Fits the centreline width by coverage: the swept circle is compared with the
 * filled outline on a grid, and stops are added until the miss reaches
 * FIT_DELTA. No point is ever asked "how wide is it here", so the tight turns
 * where the ink folds over itself need no special case — they are simply thick.
 */
function fitCentrelineWidth(path) {
    const shift = { x: path.transform.e, y: path.transform.f };
    const centreline = flattenPath(path.data, FIT_FLATTEN).map((point) => ({ x: point.x + shift.x, y: point.y + shift.y }));
    const outline = flattenPath(path.baked, FIT_FLATTEN).map((point) => ({ x: point.x + shift.x, y: point.y + shift.y }));

    // Arc length, then progress along the stroke.
    const progress = [0];
    for (let index = 1; index < centreline.length; index += 1) {
        progress.push(progress[index - 1] + Math.hypot(
            centreline[index].x - centreline[index - 1].x,
            centreline[index].y - centreline[index - 1].y,
        ));
    }
    const total = progress[progress.length - 1];
    if (!(total > 0)) throw fail('the centreline has no length to taper over');
    for (let index = 0; index < progress.length; index += 1) progress[index] /= total;

    const box = outline.reduce((accumulated, point) => ({
        minX: Math.min(accumulated.minX, point.x),
        minY: Math.min(accumulated.minY, point.y),
        maxX: Math.max(accumulated.maxX, point.x),
        maxY: Math.max(accumulated.maxY, point.y),
    }), { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });
    box.minX -= FIT_MARGIN;
    box.minY -= FIT_MARGIN;
    box.maxX += FIT_MARGIN;
    box.maxY += FIT_MARGIN;

    const cols = Math.ceil((box.maxX - box.minX) / FIT_STEP);
    const rows = Math.ceil((box.maxY - box.minY) / FIT_STEP);
    const ink = fillMask(outline, box, cols, rows);
    const inkCount = ink.reduce((sum, value) => sum + value, 0);
    if (inkCount === 0) throw fail('the centreline outline covers no area to fit against');
    const { dist, at } = distanceField(centreline, progress, box, cols, rows);

    // What the ink allows at each progress: how wide it must be at least for the
    // cells it covers, and how far it may reach for the cells it does not.
    const bins = 200;
    const low = new Float64Array(bins).fill(-Infinity);
    const high = new Float64Array(bins).fill(Infinity);
    const seen = new Float64Array(bins);
    for (let cell = 0; cell < dist.length; cell += 1) {
        if (!(dist[cell] <= FIT_MARGIN)) continue;
        const bin = Math.min(bins - 1, Math.floor(at[cell] * bins));
        if (ink[cell]) low[bin] = Math.max(low[bin], dist[cell]);
        else high[bin] = Math.min(high[bin], dist[cell]);
        seen[bin] += 1;
    }
    const targets = [];
    for (let bin = 0; bin < bins; bin += 1) {
        if (seen[bin] === 0) continue;
        const from = Number.isFinite(low[bin]) ? low[bin] : 0;
        const to = Number.isFinite(high[bin]) ? high[bin] : from + 10;
        if (to < from) continue;
        targets.push({ progress: (bin + 0.5) / bins, width: (from + to) / 2, weight: 1 / Math.max(1, to - from) });
    }
    if (targets.length < 2) throw fail('the ink leaves too little to fit a width against');

    const stops = (positions, widths) => positions.map((position, index) => [position, widths[index]]);
    const profile = (candidate) => {
        const table = new Float32Array(FIT_LOOKUP + 1);
        for (let index = 0; index <= FIT_LOOKUP; index += 1) table[index] = widthAt(candidate, index / FIT_LOOKUP);
        return table;
    };
    // Symmetric difference as a share of the reference ink area.
    const mismatch = (candidate) => {
        const table = profile(candidate);
        let wrong = 0;
        for (let cell = 0; cell < dist.length; cell += 1) {
            const covered = dist[cell] <= table[(at[cell] * FIT_LOOKUP) | 0];
            if (covered !== (ink[cell] === 1)) wrong += 1;
        }
        return wrong / inkCount;
    };

    let positions = [0, 1];
    let widths = solveWidths(targets, positions);
    let score = mismatch(stops(positions, widths));
    while (score > FIT_DELTA && positions.length < 24) {
        let best = null;
        for (let step = 1; step < 100; step += 1) {
            const position = step / 100;
            if (positions.some((existing) => Math.abs(existing - position) < FIT_MIN_SPACING)) continue;
            const trial = [...positions, position].sort((left, right) => left - right);
            const trialWidths = solveWidths(targets, trial);
            const trialScore = mismatch(stops(trial, trialWidths));
            if (best === null || trialScore < best.score) best = { positions: trial, widths: trialWidths, score: trialScore };
        }
        if (best === null || best.score >= score - 1e-5) break;
        ({ positions, widths, score } = best);
        // Let the neighbours settle once the new stop is in.
        for (let round = 0; round < 2; round += 1) {
            for (let index = 1; index < positions.length - 1; index += 1) {
                for (const step of [-0.02, -0.01, 0.01, 0.02]) {
                    const moved = [...positions];
                    moved[index] = Math.min(
                        moved[index + 1] - FIT_MIN_SPACING / 4,
                        Math.max(moved[index - 1] + FIT_MIN_SPACING / 4, positions[index] + step),
                    );
                    const movedWidths = solveWidths(targets, moved);
                    const movedScore = mismatch(stops(moved, movedWidths));
                    if (movedScore < score - 1e-5) {
                        positions = moved;
                        widths = movedWidths;
                        score = movedScore;
                    }
                }
            }
        }
    }

    if (score > FIT_DELTA) {
        throw fail(`the width fit misses ${(score * 100).toFixed(2)}% of the ink, above the ${(FIT_DELTA * 100).toFixed(1)}% allowed`);
    }
    return { stops: stops(positions, widths.map((width) => width * 2)), mismatch: score };
}

function attributes(text) {
    const result = {};
    for (const match of text.matchAll(/([\w:.-]+)="([^"]*)"/g)) result[match[1]] = match[2];
    return result;
}

function numberPair(text) {
    return text.split(',').map((part) => Number(part.trim()));
}

/** Parses the SVG transform list subset the document uses. */
function parseTransform(value) {
    if (!value) return null;
    let result = null;
    for (const match of value.matchAll(/(matrix|translate|scale)\s*\(([^)]*)\)/g)) {
        const [, name, body] = match;
        const numbers = numberPair(body);
        let next;
        if (name === 'matrix') {
            if (numbers.length !== 6) throw fail(`matrix() needs 6 numbers, got "${body}"`);
            const [a, b, c, d, e, f] = numbers;
            next = { a, b, c, d, e, f };
        } else if (name === 'translate') {
            next = translateAffine(numbers[0], numbers[1] ?? 0);
        } else {
            const [x, y = x] = numbers;
            next = { a: x, b: 0, c: 0, d: y, e: 0, f: 0 };
        }
        result = result === null ? next : composeAffine(result, next);
    }
    if (result === null) throw fail(`unsupported transform "${value}"`);
    return result;
}

/** Reads `stroke-width` out of an inline style attribute. */
function styleWidth(style) {
    const match = /(?:^|;)\s*stroke-width\s*:\s*([0-9.]+)/.exec(style ?? '');
    return match ? Number(match[1]) : null;
}

/** Reads a declaration from the inline style, falling back to the attribute of the same name. */
function declaration(attrs, property) {
    const match = new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*([^;]*)`).exec(attrs.style ?? '');
    return (match ? match[1] : attrs[property])?.trim() ?? null;
}

/**
 * Walks the document and returns every drawn path with the transform and the
 * ink width that apply to it. Group nesting decides the transform chain, so a
 * path moving in or out of a group changes its geometry instead of silently
 * keeping the one this file used to assume.
 *
 * Hidden paths are left out: geometry kept in the document as a spare, or a
 * mark switched off for now, is not part of the drawing. `display:none` takes
 * the whole subtree with it, while an inherited `visibility:hidden` can still
 * be turned back on by a child, so the two are carried down separately.
 */
export function readPaths(source) {
    const document = source
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/<\?[\s\S]*?\?>/g, '')
        .replace(/<!DOCTYPE[^>]*>/gi, '');

    const stack = [{ transform: null, width: null, displayNone: false, visibility: null }];
    const paths = [];
    for (const match of document.matchAll(/<(\/?)([a-zA-Z][\w:.-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g)) {
        const [, closing, name, raw, selfClosing] = match;
        if (closing) {
            if (name === 'g' || name === 'svg') stack.pop();
            continue;
        }
        const attrs = attributes(raw);
        const current = stack[stack.length - 1];
        const transform = composeAffine(
            current.transform ?? { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 },
            parseTransform(attrs.transform) ?? { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 },
        );
        const width = styleWidth(attrs.style) ?? current.width;
        const displayNone = current.displayNone || declaration(attrs, 'display') === 'none';
        const visibility = declaration(attrs, 'visibility') ?? current.visibility;
        const hidden = displayNone || visibility === 'hidden';

        if (name === 'path' && !hidden) {
            paths.push({
                id: attrs.id,
                data: attrs['inkscape:original-d'] ?? attrs.d,
                baked: attrs.d,
                usesOriginal: attrs['inkscape:original-d'] !== undefined,
                transform,
                width,
            });
        }
        if (!selfClosing && (name === 'g' || name === 'svg')) {
            stack.push({ transform, width, displayNone, visibility });
        }
    }
    return paths;
}

/**
 * Samples the reference document into strokes: one run per connected subpath,
 * world-space points, and a radius derived from each path's own ink width. Every
 * drawn path is sampled, in document order, so removing or adding geometry in
 * the source flows through without touching this file.
 */
export function sampleLogoStrokes(source) {
    const paths = readPaths(source);
    if (!paths.some((path) => path.id === CENTRELINE_ID)) {
        throw fail(`no path with id "${CENTRELINE_ID}" to draw the tapered run with`);
    }
    const strokes = [];
    for (const path of paths) {
        if (path.data === undefined) throw fail(`path "${path.id}" has no d`);
        // A path that carries `inkscape:original-d` is read from it: the visible
        // `d` of such a path is the PowerStroke result, i.e. the baked outline,
        // so the width is fitted against that outline. Without one the visible
        // path is the stroke itself, and its own stroke-width is the width.
        const fitted = path.id === CENTRELINE_ID && path.usesOriginal;
        const width = fitted ? piecewiseWidth(fitCentrelineWidth(path).stops) : path.width;
        if (width === null) {
            throw fail(`path "${path.id}" has no stroke-width to derive a radius from`);
        }
        strokes.push(
            ...svgPathToStrokes(path.data, {
                tolerance: TOLERANCE,
                transform: composeAffine(PAGE_TO_WORLD, path.transform),
                width,
            }),
        );
    }
    return strokes;
}

function format(value) {
    return value.toFixed(6);
}

/** Renders the committed data module; the output is deterministic for one document. */
export function renderLogoStrokesModule(strokes) {
    const header = [
        '// SPDX-License-Identifier: MIT',
        '// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)',
        '',
        '// Generated from docs/logo/logo.svg by scripts/generate-logo-strokes.mjs.',
        '// Do not edit by hand: change the reference document, then rebuild.',
        '',
        '/** One sampled point: world-space position plus the radius its ink width implies. */',
        'export interface LogoStrokePoint {',
        '    readonly x: number;',
        '    readonly y: number;',
        '    readonly radius: number;',
        '}',
        '',
        `/** ${strokes.length} strokes, ${strokes.reduce((total, stroke) => total + stroke.points.length, 0)} points. */`,
        'export const LOGO_STROKES: readonly (readonly LogoStrokePoint[])[] = [',
    ];
    const body = strokes.map((stroke) => [
        '    [',
        ...stroke.points.map((point) => (
            `        { x: ${format(point.x)}, y: ${format(point.y)}, radius: ${format(point.radius)} },`
        )),
        '    ],',
    ].join('\n'));
    return `${[...header, ...body, '];', ''].join('\n')}`;
}

/** Reads and samples the reference document. */
export async function readLogoStrokes(path = LOGO_SOURCE_PATH) {
    return sampleLogoStrokes(await readFile(path, 'utf8'));
}
