// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

// The committed Logo data is a second copy of geometry that also exists in
// docs/logo/logo.svg. These checks keep the copy honest without a GPU: they
// compare it with a fresh sampling and pin the shape of the result.

import { expect, test } from 'vitest';

import { LOGO_STROKES } from '../src/logo/logo-strokes.ts';
import { checkLogoStrokes } from './generate-logo-strokes.mjs';
import { readPaths } from './logo-source.mjs';

// The page square the layout maps the document onto: 0.525 world units centred
// at (0.5, -0.375). Content is deliberately smaller than the page.
const SQUARE = { minX: 0.5 - 0.2625, maxX: 0.5 + 0.2625, minY: -0.375 - 0.2625, maxY: -0.375 + 0.2625 };

const points = LOGO_STROKES.flat();


test('the committed data matches a fresh sampling of the reference document', async () => {
    expect(await checkLogoStrokes()).toBeNull();
});

test('five strokes, one per disconnected run', () => {
    expect(LOGO_STROKES).toHaveLength(5);
    // Centreline, then the axis' three runs, then the exact ellipse of the 0.
    expect(LOGO_STROKES.map((stroke) => stroke.length)).toEqual([45, 3, 2, 2, 33]);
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

test('the radius follows each path\'s own ink width, halved and mapped into world space', () => {
    // stroke-width 10 in page units and 0.163492 inside the 30.55 group both
    // land at half the width times one world unit per 975.2 page units.
    const centreline = new Set(LOGO_STROKES[0].map((point) => point.radius));
    const marks = new Set(LOGO_STROKES.slice(1).flatMap((stroke) => stroke.map((point) => point.radius)));
    expect([...centreline]).toHaveLength(1);
    expect([...marks]).toHaveLength(1);
    expect([...centreline][0]).toBeCloseTo(0.005127, 6);
    expect([...marks][0]).toBeCloseTo(0.002563, 6);
});

test('the 0 stays a closed ellipse and the centreline stays open', () => {
    const zero = LOGO_STROKES.at(-1);
    expect(zero.at(-1)).toEqual(zero[0]);
    expect(LOGO_STROKES[0].at(-1)).not.toEqual(LOGO_STROKES[0][0]);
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
