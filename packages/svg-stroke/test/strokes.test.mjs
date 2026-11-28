// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import { scaleAffine, translateAffine } from '../src/affine.ts';
import { piecewiseWidth, svgPathToStrokes, widthScale } from '../src/strokes.ts';

const TOLERANCE = 0.01;

test('each connected subpath becomes its own stroke', () => {
    const strokes = svgPathToStrokes('M0,0 L1,0 M2,0 L3,0 M4,0 A0.5,0.5 0 0 1 5,0', {
        tolerance: TOLERANCE,
        width: 0.1,
    });
    expect(strokes).toHaveLength(3);
    expect(strokes.every((stroke) => stroke.points.length >= 2)).toBe(true);
});

test('a run with no drawing segment produces no stroke', () => {
    expect(svgPathToStrokes('M5,5', { tolerance: TOLERANCE, width: 0.2 })).toEqual([]);
    expect(svgPathToStrokes('', { tolerance: TOLERANCE, width: 0.2 })).toEqual([]);
});

test('a numeric width is used for every point and becomes half its radius', () => {
    const [stroke] = svgPathToStrokes('M0,0 C0,1 1,1 1,0', { tolerance: TOLERANCE, width: 0.5 });
    expect(stroke.points.every((point) => point.radius === 0.25)).toBe(true);
});

test('a width function sees arc length, point index and stroke index', () => {
    const calls = [];
    const strokes = svgPathToStrokes('M0,0 L10,0 M0,5 L3,5', {
        tolerance: TOLERANCE,
        width(context) {
            calls.push(context);
            // Twice the arc length: the radius reported below is the arc length itself.
            return context.arcLength * 2;
        },
    });

    // Arc length accumulates inside a stroke and restarts for the next one.
    expect(strokes[0].points[0].radius).toBe(0);
    expect(strokes[0].points[1].radius).toBeCloseTo(10, 12);
    expect(strokes[1].points[0].radius).toBe(0);
    expect(strokes[1].points[1].radius).toBeCloseTo(3, 12);

    // Indices are per stroke, and strokeIndex distinguishes the runs.
    expect(calls.slice(0, 2).map(({ index, strokeIndex }) => [index, strokeIndex])).toEqual([[0, 0], [1, 0]]);
    expect(calls.slice(2).map(({ index, strokeIndex }) => [index, strokeIndex])).toEqual([[0, 1], [1, 1]]);
});

test('coincident points collapse so no zero-length chord survives', () => {
    const [stroke] = svgPathToStrokes('M0,0 C0,0 0,0 0,0 L1,0', { tolerance: TOLERANCE, width: 0.2 });
    expect(stroke.points.map(({ x, y }) => [x, y])).toEqual([[0, 0], [1, 0]]);
});

test('points carry position and radius only, with no parser or host fields', () => {
    const [stroke] = svgPathToStrokes('M0,0 L1,0', { tolerance: TOLERANCE, width: 0.2 });
    for (const point of stroke.points) {
        expect(Object.keys(point).sort()).toEqual(['radius', 'x', 'y']);
    }
    expect(Object.keys(stroke)).toEqual(['points']);
});

test('progress runs from 0 to 1 by arc length, so uneven sampling cannot skew a taper', () => {
    const seen = [];
    // Three points at 0, 1 and 10: index-based progress would call the middle
    // point halfway, arc length calls it a tenth of the way.
    svgPathToStrokes('M0,0 L1,0 L10,0 M0,5 L3,5', {
        tolerance: TOLERANCE,
        width(context) {
            seen.push([context.strokeIndex, context.index, Number(context.progress.toFixed(6))]);
            return 0.2;
        },
    });
    expect(seen).toEqual([[0, 0, 0], [0, 1, 0.1], [0, 2, 1], [1, 0, 0], [1, 1, 1]]);
});

test('piecewiseWidth ramps between stops and holds outside them', () => {
    const [stroke] = svgPathToStrokes('M0,0 L1,0 L10,0', {
        tolerance: TOLERANCE,
        width: piecewiseWidth([[0, 4], [0.1, 1], [1, 2]]),
    });
    // Progress 0, 0.1 and 1: widths 4, 1, 2; radius is half of it.
    expect(stroke.points.map((point) => point.radius)).toEqual([2, 0.5, 1]);
});

test('piecewiseWidth can thicken and then thin, which a two-stop ramp cannot', () => {
    const [stroke] = svgPathToStrokes('M0,0 L1,0 L2,0 L10,0', {
        tolerance: TOLERANCE,
        width: piecewiseWidth([[0, 1], [0.1, 5], [1, 3]]),
    });
    const radii = stroke.points.map((point) => point.radius);
    expect(radii[0]).toBeCloseTo(0.5, 12);
    expect(radii[1]).toBeCloseTo(2.5, 12);
    // Width falls from 5 to 3 across the rest of the stroke: 0.1 of 0.9 of the way.
    expect(radii[2]).toBeCloseTo((5 - 2 * ((0.2 - 0.1) / 0.9)) / 2, 12);
    expect(radii[3]).toBeCloseTo(1.5, 12);
});

test('piecewiseWidth rejects stops it cannot draw', () => {
    expect(() => piecewiseWidth([])).toThrow(RangeError);
    expect(() => piecewiseWidth([[0, 1]])).toThrow(RangeError);
    expect(() => piecewiseWidth([[0, 1], [0.5, 2], [0.4, 3]])).toThrow(RangeError);
    expect(() => piecewiseWidth([[0, 1], [0.5, -2]])).toThrow(RangeError);
    expect(() => piecewiseWidth([[0, 1], [Number.NaN, 2]])).toThrow(RangeError);
});

test('the transform is applied to the produced points', () => {
    const [stroke] = svgPathToStrokes('M0,0 L1,0', {
        tolerance: TOLERANCE,
        width: 0.2,
        transform: translateAffine(10, -3),
    });
    expect(stroke.points.map(({ x, y }) => [x, y])).toEqual([[10, -3], [11, -3]]);
});

test('a scaled transform scales the radius with the ink, not just the points', () => {
    const [plain] = svgPathToStrokes('M0,0 L1,0', { tolerance: TOLERANCE, width: 0.2 });
    const [enlarged] = svgPathToStrokes('M0,0 L1,0', {
        tolerance: TOLERANCE,
        width: 0.2,
        transform: scaleAffine(4),
    });
    expect(plain.points[0].radius).toBeCloseTo(0.1, 12);
    expect(enlarged.points[0].radius).toBeCloseTo(0.4, 12);
    // The width the caller stated is untouched; only its output size changes.
    expect(widthScale(scaleAffine(4))).toBe(4);
    expect(widthScale(translateAffine(10, 10))).toBe(1);
});

test('an invalid width is rejected instead of reaching the caller', () => {
    expect(() => svgPathToStrokes('M0,0 L1,0', { tolerance: TOLERANCE, width: -1 })).toThrow(RangeError);
    expect(() => svgPathToStrokes('M0,0 L1,0', { tolerance: TOLERANCE, width: Number.NaN })).toThrow(RangeError);
    expect(() => svgPathToStrokes('M0,0 L1,0', { tolerance: TOLERANCE, width: () => Number.POSITIVE_INFINITY }))
        .toThrow(RangeError);
    expect(() => svgPathToStrokes('M0,0 L1,0', { tolerance: TOLERANCE })).toThrow(TypeError);
});

test('a transform that collapses the plane cannot carry a width', () => {
    const collapsed = { a: 1, b: 0, c: 0, d: 0, e: 0, f: 0 };
    expect(() => svgPathToStrokes('M0,0 L1,0', { tolerance: TOLERANCE, width: 0.2, transform: collapsed }))
        .toThrow(RangeError);
});

test('the tolerance stays honoured through the stroke assembly', () => {
    const strokes = svgPathToStrokes('M0,0 C0,100 100,100 100,0', { tolerance: 0.5, width: 0.4 });
    expect(strokes).toHaveLength(1);
    expect(strokes[0].points.length).toBeGreaterThan(2);
    expect(strokes[0].points.every((point) => Number.isFinite(point.x) && Number.isFinite(point.y))).toBe(true);
});
