// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

// The Logo reference document is the single source of the geometry and the ink
// widths. This module reads it, resolves the transform chain and the widths,
// samples the paths, and renders the committed data module. It runs only at
// build time: the App imports the rendered data, never this file's inputs.

import { readFile } from 'node:fs/promises';
import {
    composeAffine,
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

/** Elements the sampler is asked for, in the order the strokes are emitted. */
const EXPECTED_PATHS = ['path1', 'path27', 'path28'];

function fail(message) {
    return new Error(`docs/logo/logo.svg: ${message}`);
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

/**
 * Walks the document and returns every path with the transform and the ink
 * width that apply to it. Group nesting decides the transform chain, so a path
 * moving in or out of a group changes its geometry instead of silently keeping
 * the one this file used to assume.
 */
export function readPaths(source) {
    const document = source
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/<\?[\s\S]*?\?>/g, '')
        .replace(/<!DOCTYPE[^>]*>/gi, '');

    const stack = [{ transform: null, width: null }];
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

        if (name === 'path') {
            paths.push({
                id: attrs.id,
                data: attrs['inkscape:original-d'] ?? attrs.d,
                baked: attrs.d,
                usesOriginal: attrs['inkscape:original-d'] !== undefined,
                transform,
                width,
            });
        }
        if (!selfClosing && (name === 'g' || name === 'svg')) stack.push({ transform, width });
    }
    return paths;
}

/**
 * Samples the reference document into strokes: five runs, world-space points,
 * and a radius derived from each path's own ink width.
 */
export function sampleLogoStrokes(source) {
    const paths = readPaths(source);
    const byId = new Map(paths.map((path) => [path.id, path]));
    const strokes = [];
    for (const id of EXPECTED_PATHS) {
        const path = byId.get(id);
        if (!path) throw fail(`no path with id "${id}"`);
        if (path.data === undefined) throw fail(`path "${id}" has no d`);
        if (path.width === null) throw fail(`path "${id}" has no stroke-width to derive a radius from`);
        // A path that carries `inkscape:original-d` is read from it: the visible
        // `d` of such a path is the PowerStroke result, i.e. the baked outline.
        strokes.push(
            ...svgPathToStrokes(path.data, {
                tolerance: TOLERANCE,
                transform: composeAffine(PAGE_TO_WORLD, path.transform),
                width: path.width,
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
