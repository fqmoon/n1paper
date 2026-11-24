// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import { scaleAffine, translateAffine } from '../src/affine.ts';
import { MAX_SUBDIVISION_DEPTH, flattenSubpath } from '../src/flatten.ts';
import { parseSvgPath } from '../src/svg-path.ts';

function cubicAt(segment, t) {
    const u = 1 - t;
    return {
        x: u ** 3 * segment.from.x + 3 * u * u * t * segment.c1.x + 3 * u * t * t * segment.c2.x + t ** 3 * segment.to.x,
        y: u ** 3 * segment.from.y + 3 * u * u * t * segment.c1.y + 3 * u * t * t * segment.c2.y + t ** 3 * segment.to.y,
    };
}

function pointToSegmentDistance(point, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lengthSquared = dx * dx + dy * dy;
    if (lengthSquared === 0) return Math.hypot(point.x - a.x, point.y - a.y);
    const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared));
    return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
}

function pointToPolylineDistance(point, points) {
    let best = Number.POSITIVE_INFINITY;
    for (let index = 1; index < points.length; index += 1) {
        best = Math.min(best, pointToSegmentDistance(point, points[index - 1], points[index]));
    }
    return best;
}

/** Worst distance between the true curve and the produced polyline, sampled densely. */
function maxDeviation(pathData, tolerance) {
    const [subpath] = parseSvgPath(pathData);
    const { points } = flattenSubpath(subpath, { tolerance });
    let worst = 0;
    for (const segment of subpath.segments) {
        if (segment.kind !== 'cubic') continue;
        for (let step = 0; step <= 2000; step += 1) {
            worst = Math.max(worst, pointToPolylineDistance(cubicAt(segment, step / 2000), points));
        }
    }
    return { worst, points, subpath };
}

const CURVES = [
    'M0,0 C0,100 100,100 100,0',
    'M1,0 A1,1 0 0 1 0,1',
    // A curve whose endpoints coincide: the chord is a point, not a line.
    'M0,0 C100,0 -100,0 0,0',
];

test('every chord stays within the requested tolerance', () => {
    for (const pathData of CURVES) {
        for (const tolerance of [1, 0.25, 0.02, 0.001]) {
            const { worst } = maxDeviation(pathData, tolerance);
            expect(worst).toBeLessThanOrEqual(tolerance * (1 + 1e-9));
        }
    }
});

test('halving the tolerance never removes points', () => {
    for (const pathData of CURVES) {
        const coarse = maxDeviation(pathData, 0.5).points.length;
        const fine = maxDeviation(pathData, 0.25).points.length;
        expect(fine).toBeGreaterThanOrEqual(coarse);
    }
    // For a real curve the finer run is strictly larger, or the contract is vacuous.
    expect(maxDeviation('M0,0 C0,100 100,100 100,0', 0.02).points.length)
        .toBeGreaterThan(maxDeviation('M0,0 C0,100 100,100 100,0', 0.5).points.length);
});

test('straight lines are not subdivided at all', () => {
    const [subpath] = parseSvgPath('M0,0 L100,0');
    expect(flattenSubpath(subpath, { tolerance: 1e-6 }).points).toEqual([{ x: 0, y: 0 }, { x: 100, y: 0 }]);
});

test('the tolerance is measured after the transform', () => {
    const pathData = 'M0,0 C0,100 100,100 100,0';
    const [subpath] = parseSvgPath(pathData);
    const plain = flattenSubpath(subpath, { tolerance: 0.5 }).points.length;
    const enlarged = flattenSubpath(subpath, { tolerance: 0.5, transform: scaleAffine(10) }).points.length;
    expect(enlarged).toBeGreaterThan(plain);

    const moved = flattenSubpath(subpath, { tolerance: 0.5, transform: translateAffine(10, -3) }).points;
    expect(moved[0]).toEqual({ x: 10, y: -3 });
});

test('a closed subpath repeats its first point at the end', () => {
    const ellipse = 'm 10,20 a 0.4,0.6 0 0 1 -0.4,0.6 0.4,0.6 0 0 1 -0.4,-0.6 0.4,0.6 0 0 1 0.4,-0.6 0.4,0.6 0 0 1 0.4,0.6 z';
    const [subpath] = parseSvgPath(ellipse);
    const flattened = flattenSubpath(subpath, { tolerance: 0.01 });
    expect(flattened.closed).toBe(true);
    expect(flattened.points.at(-1)).toEqual(flattened.points[0]);
});

test('normal tolerances stay far from the subdivision cap', () => {
    const { points } = maxDeviation('M0,0 C0,100 100,100 100,0', 0.1);
    // Depth d yields at most 2^d chords; staying well below that proves the cap is not in play.
    expect(points.length).toBeLessThan(2 ** MAX_SUBDIVISION_DEPTH / 1000);
});

test('an absurd tolerance terminates and keeps every coordinate finite', () => {
    const [subpath] = parseSvgPath('M0,0 C0,100 100,100 100,0');
    const { points } = flattenSubpath(subpath, { tolerance: 1e-15 });
    expect(points.length).toBeGreaterThan(1);
    expect(points.length).toBeLessThanOrEqual(2 ** MAX_SUBDIVISION_DEPTH + 1);
    expect(points.every((point) => Number.isFinite(point.x) && Number.isFinite(point.y))).toBe(true);
});

test('a nonsensical tolerance is rejected instead of producing garbage', () => {
    const [subpath] = parseSvgPath('M0,0 L1,1');
    for (const tolerance of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
        expect(() => flattenSubpath(subpath, { tolerance })).toThrow(RangeError);
    }
});
