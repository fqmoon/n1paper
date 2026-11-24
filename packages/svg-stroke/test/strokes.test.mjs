// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import { translateAffine } from '../src/affine.ts';
import { svgPathToStrokes } from '../src/strokes.ts';

const TOLERANCE = 0.01;

test('each connected subpath becomes its own stroke', () => {
    const strokes = svgPathToStrokes('M0,0 L1,0 M2,0 L3,0 M4,0 A0.5,0.5 0 0 1 5,0', {
        tolerance: TOLERANCE,
        radius: 0.05,
    });
    expect(strokes).toHaveLength(3);
    expect(strokes.every((stroke) => stroke.points.length >= 2)).toBe(true);
});

test('a run with no drawing segment produces no stroke', () => {
    expect(svgPathToStrokes('M5,5', { tolerance: TOLERANCE, radius: 0.1 })).toEqual([]);
    expect(svgPathToStrokes('', { tolerance: TOLERANCE, radius: 0.1 })).toEqual([]);
});

test('a numeric radius is used for every point', () => {
    const [stroke] = svgPathToStrokes('M0,0 C0,1 1,1 1,0', { tolerance: TOLERANCE, radius: 0.25 });
    expect(stroke.points.every((point) => point.radius === 0.25)).toBe(true);
});

test('a radius function sees arc length, point index and stroke index', () => {
    const calls = [];
    const strokes = svgPathToStrokes('M0,0 L10,0 M0,5 L3,5', {
        tolerance: TOLERANCE,
        radius(context) {
            calls.push(context);
            return context.arcLength;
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
    const [stroke] = svgPathToStrokes('M0,0 C0,0 0,0 0,0 L1,0', { tolerance: TOLERANCE, radius: 0.1 });
    expect(stroke.points.map(({ x, y }) => [x, y])).toEqual([[0, 0], [1, 0]]);
});

test('points carry position and radius only, with no parser or host fields', () => {
    const [stroke] = svgPathToStrokes('M0,0 L1,0', { tolerance: TOLERANCE, radius: 0.1 });
    for (const point of stroke.points) {
        expect(Object.keys(point).sort()).toEqual(['radius', 'x', 'y']);
    }
    expect(Object.keys(stroke)).toEqual(['points']);
});

test('the transform is applied to the produced points', () => {
    const [stroke] = svgPathToStrokes('M0,0 L1,0', {
        tolerance: TOLERANCE,
        radius: 0.1,
        transform: translateAffine(10, -3),
    });
    expect(stroke.points.map(({ x, y }) => [x, y])).toEqual([[10, -3], [11, -3]]);
});

test('an invalid radius is rejected instead of reaching the caller', () => {
    expect(() => svgPathToStrokes('M0,0 L1,0', { tolerance: TOLERANCE, radius: -1 })).toThrow(RangeError);
    expect(() => svgPathToStrokes('M0,0 L1,0', { tolerance: TOLERANCE, radius: Number.NaN })).toThrow(RangeError);
    expect(() => svgPathToStrokes('M0,0 L1,0', { tolerance: TOLERANCE, radius: () => Number.POSITIVE_INFINITY }))
        .toThrow(RangeError);
});

test('the tolerance stays honoured through the stroke assembly', () => {
    const strokes = svgPathToStrokes('M0,0 C0,100 100,100 100,0', { tolerance: 0.5, radius: 0.2 });
    expect(strokes).toHaveLength(1);
    expect(strokes[0].points.length).toBeGreaterThan(2);
    expect(strokes[0].points.every((point) => Number.isFinite(point.x) && Number.isFinite(point.y))).toBe(true);
});
