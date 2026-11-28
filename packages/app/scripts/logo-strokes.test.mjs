// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

// The committed Logo data is a second copy of geometry that also exists in
// docs/logo/logo.svg. These checks keep the copy honest without a GPU: they
// compare it with a fresh sampling and pin the shape of the result.

import { readFile } from 'node:fs/promises';

import { expect, test } from 'vitest';
import { parseSvgPath } from 'svg-stroke';

import { LOGO_STROKES } from '../src/logo/logo-strokes.ts';
import { checkLogoStrokes } from './generate-logo-strokes.mjs';
import { LOGO_SOURCE_PATH, readPaths, sampleLogoStrokes } from './logo-source.mjs';

// The page square the layout maps the document onto: 0.525 world units centred
// at (0.5, -0.375). Content is deliberately smaller than the page.
const SQUARE = { minX: 0.5 - 0.2625, maxX: 0.5 + 0.2625, minY: -0.375 - 0.2625, maxY: -0.375 + 0.2625 };

/** World units one page unit maps to; a radius is half the ink width times this. */
const WORLD_UNITS_PER_PAGE = 0.525 / 512;

/** The radius a stated ink width lands on in the committed data. */
function radiusFor(width) {
    return width / 2 * WORLD_UNITS_PER_PAGE;
}

/** How far along a run each point sits, 0 to 1 by arc length. */
function progressAlong(stroke) {
    const accumulated = [0];
    for (let index = 1; index < stroke.length; index += 1) {
        accumulated.push(accumulated[index - 1] + Math.hypot(
            stroke[index].x - stroke[index - 1].x,
            stroke[index].y - stroke[index - 1].y,
        ));
    }
    const total = accumulated.at(-1);
    return accumulated.map((value) => value / total);
}

/** The document's own runs, in the order the sampler emits them. */
const DOCUMENT = await readFile(LOGO_SOURCE_PATH, 'utf8');
const DOCUMENT_PATHS = readPaths(DOCUMENT);
const DOCUMENT_RUNS = DOCUMENT_PATHS
    .flatMap((path) => parseSvgPath(path.data).filter((subpath) => subpath.segments.length > 0));

/** Width in page units, from the radius the data carries. */
function pageWidth(radius) {
    return radius * 2 / WORLD_UNITS_PER_PAGE;
}

const points = LOGO_STROKES.flat();


test('the committed data matches a fresh sampling of the reference document', async () => {
    expect(await checkLogoStrokes()).toBeNull();
});

test('one stroke per connected run the document draws', () => {
    expect(LOGO_STROKES).toHaveLength(DOCUMENT_RUNS.length);
    expect(LOGO_STROKES[0].length).toBeGreaterThan(2);
});

test('every point is finite and inside the page square', () => {
    for (const point of points) {
        expect(Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.radius)).toBe(true);
        expect(point.x).toBeGreaterThanOrEqual(SQUARE.minX);
        expect(point.x).toBeLessThanOrEqual(SQUARE.maxX);
        expect(point.y).toBeGreaterThanOrEqual(SQUARE.minY);
        expect(point.y).toBeLessThanOrEqual(SQUARE.maxY);
    }
});

test('the centreline widens to the width the document declares, and ends at the width it declares', () => {
    // PowerStroke states each offset width as a half-width and scales all of
    // them; the fit has to land on those numbers, or it is fitting its own idea
    // of the mark rather than the drawing.
    const scale = Number(/scale_width="([0-9.]+)"/.exec(DOCUMENT)[1]);
    const offsets = /offset_points="([^"]+)"/.exec(DOCUMENT)[1]
        .split('|')
        .map((pair) => Number(pair.split(',')[1].trim()));
    const head = offsets[0] * 2 * scale;
    const tail = offsets[offsets.length - 1] * 2 * scale;

    const centreline = LOGO_STROKES[0];
    expect(pageWidth(centreline[0].radius)).toBeCloseTo(head, 1);
    expect(pageWidth(centreline.at(-1).radius)).toBeCloseTo(tail, 1);
});

test('the centreline never leaves the range the document draws in', () => {
    const scale = Number(/scale_width="([0-9.]+)"/.exec(DOCUMENT)[1]);
    const offsets = /offset_points="([^"]+)"/.exec(DOCUMENT)[1]
        .split('|')
        .map((pair) => Number(pair.split(',')[1].trim()));
    const narrowest = Math.min(...offsets) * 2 * scale;
    const widest = Math.max(...offsets) * 2 * scale;

    for (const point of LOGO_STROKES[0]) {
        const width = pageWidth(point.radius);
        expect(width).toBeGreaterThanOrEqual(narrowest * 0.98);
        expect(width).toBeLessThanOrEqual(widest * 1.02);
    }
});

test('every mark is drawn at the width its own stroke-width implies', () => {
    // The marks keep the width from the document, scaled by the group they sit
    // in, so a change there flows into the data instead of into a constant here.
    for (const path of DOCUMENT_PATHS.filter((entry) => entry.id !== 'path1')) {
        const scale = Math.sqrt(Math.abs(
            path.transform.a * path.transform.d - path.transform.b * path.transform.c,
        )) * WORLD_UNITS_PER_PAGE;
        const expected = path.width * scale / 2;
        // The data is written with six decimals, so let the rounding through.
        const drawn = LOGO_STROKES
            .flat()
            .filter((point) => Math.abs(point.radius - expected) <= 1e-6);
        expect(drawn.length).toBeGreaterThan(0);
    }
});

test('a closed run in the document closes in the data, an open one does not', () => {
    DOCUMENT_RUNS.forEach((subpath, index) => {
        const stroke = LOGO_STROKES[index];
        if (subpath.closed) expect(stroke.at(-1)).toEqual(stroke[0]);
        else expect(stroke.at(-1)).not.toEqual(stroke[0]);
    });
});

test('a document without the digit samples the rest, with no code change', () => {
    // Removing geometry from the source is the user's edit to make: the sampler
    // follows whatever paths the document still has.
    const strokes = sampleLogoStrokes(`
        <svg>
          <path id="path1" d="M0,0 L10,0" style="stroke-width:10" />
          <path id="path27" d="M0,5 L10,5" style="stroke-width:0.16" />
        </svg>
    `);
    expect(strokes).toHaveLength(2);
});

test('a hidden path is left out, whether it hides itself or a group hides it', () => {
    const document = `
        <svg>
          <path id="path1" d="M0,0 L10,0" style="stroke-width:10" />
          <path id="off" d="M0,5 L10,5" style="display:none;stroke-width:0.16" />
          <g style="display:none">
            <path id="gone" d="M0,5 L10,5" style="stroke-width:0.16" />
          </g>
          <g style="visibility:hidden">
            <path id="invisible" d="M0,6 L10,6" style="stroke-width:0.16" />
            <path id="back-on" d="M0,7 L10,7" style="stroke-width:0.16;visibility:visible" />
          </g>
        </svg>
    `;
    expect(readPaths(document).map((path) => path.id)).toEqual(['path1', 'back-on']);
    expect(sampleLogoStrokes(document)).toHaveLength(2);
});

test('a document whose centreline lost its id is rejected instead of silently drawn flat', () => {
    expect(() => sampleLogoStrokes('\n        <svg><path id="path27" d="M0,0 L10,0" style="stroke-width:0.16" /></svg>\n    '))
        .toThrow(/path1/);
});

test('a path inherits its transform from the groups it sits in, not from every group in the document', () => {
    const paths = readPaths(`
        <svg>
          <path id="a" d="M0,0 L10,0" />
          <g transform="translate(100,0)">
            <g transform="scale(2)">
              <path id="b" d="M0,0 L10,0" />
            </g>
          </g>
        </svg>
    `);
    expect(paths.map((path) => path.id)).toEqual(['a', 'b']);
    expect(paths[0].transform).toEqual({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
    expect(paths[1].transform).toEqual({ a: 2, b: 0, c: 0, d: 2, e: 100, f: 0 });
});

test('a path with an original-d is sampled from it, since its d is the baked outline', () => {
    const [centreline] = readPaths(`
        <svg><path id="c" d="M0,0 L1,0 Z" inkscape:original-d="M0,0 L1,0" /></svg>
    `);
    expect(centreline.usesOriginal).toBe(true);
    expect(centreline.data).toBe('M0,0 L1,0');
    expect(centreline.baked).toBe('M0,0 L1,0 Z');
});
