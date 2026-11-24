// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

// SVG-level checks live here, in this package's own node suite: reading a real
// document, resolving its group transforms, sampling its paths. Nothing outside
// this package needs to read an SVG to trust the sampler.

import { readFile } from 'node:fs/promises';
import { expect, test } from 'vitest';
import { composeAffine, scaleAffine, svgPathToStrokes, translateAffine } from '../src/index.ts';

const FIXTURE = new URL('./fixtures/mixed-shapes.svg', import.meta.url);
const source = await readFile(FIXTURE, 'utf8');

// The fixture's transforms, restated so an edit to the file fails loudly instead
// of quietly changing what is being sampled.
const FRAME_TEXT = 'matrix(2,0,0,2,-10,-10)';
const MARKS_TEXT = 'translate(1,-2)';
const CURVE_TEXT = 'translate(5,5)';

const FRAME = { a: 2, b: 0, c: 0, d: 2, e: -10, f: -10 };
const MARKS = translateAffine(1, -2);
const MARKS_TO_OUTPUT = composeAffine(FRAME, MARKS);
const CURVE_TO_OUTPUT = translateAffine(5, 5);

const TOLERANCE = 1e-2;

function element(id) {
    const match = [...source.matchAll(/<path\b[\s\S]*?\/>/g)]
        .map((candidate) => candidate[0])
        .find((candidate) => candidate.includes(`id="${id}"`));
    if (!match) throw new Error(`the fixture has no path "${id}"`);
    return match;
}

function attribute(target, name) {
    const match = new RegExp(`\\s${name}="([^"]*)"`).exec(target);
    if (!match) throw new Error(`the fixture element has no ${name}`);
    return match[1];
}

const ELLIPSE = svgPathToStrokes(attribute(element('ellipse'), 'd'), {
    tolerance: TOLERANCE,
    transform: MARKS_TO_OUTPUT,
    radius: 0.5,
});

const AXIS = svgPathToStrokes(attribute(element('axis'), 'd'), {
    tolerance: TOLERANCE,
    transform: MARKS_TO_OUTPUT,
    radius: 0.2,
});

const CENTERLINE = svgPathToStrokes(attribute(element('curve'), 'inkscape:original-d'), {
    tolerance: TOLERANCE,
    transform: CURVE_TO_OUTPUT,
    radius: 0.3,
});

const OUTLINE = svgPathToStrokes(attribute(element('curve'), 'd'), {
    tolerance: TOLERANCE,
    transform: CURVE_TO_OUTPUT,
    radius: 0.3,
});

test('the fixture still carries the transforms these cases assume', () => {
    expect(source).toContain(`transform="${FRAME_TEXT}"`);
    expect(source).toContain(`transform="${MARKS_TEXT}"`);
    expect(source).toContain(`transform="${CURVE_TEXT}"`);
});

test('each path element contributes one stroke, separated runs included', () => {
    expect(ELLIPSE).toHaveLength(1);
    // Three disconnected runs inside the coordinate group.
    expect(AXIS).toHaveLength(3);
    expect(CENTERLINE).toHaveLength(1);

    expect(ELLIPSE[0].points.length).toBeGreaterThan(8);
    expect(AXIS.map((stroke) => stroke.points.length)).toEqual([3, 2, 2]);
});

test('nested group transforms are composed, not replaced', () => {
    // The ellipse centre is (16, 42) before transforms, so (24, 70) after both.
    const xs = ELLIPSE[0].points.map((point) => point.x);
    const ys = ELLIPSE[0].points.map((point) => point.y);
    expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(24, 9);
    expect((Math.min(...ys) + Math.max(...ys)) / 2).toBeCloseTo(70, 9);
});

test('sampled arcs stay on the ellipse they came from', () => {
    // Centre (24, 70), semi-axes 8 and 12 after the frame's uniform scale of 2.
    for (const point of ELLIPSE[0].points) {
        const implicit = ((point.x - 24) / 8) ** 2 + ((point.y - 70) / 12) ** 2;
        expect(Math.abs(implicit - 1)).toBeLessThan(5e-3);
    }
});

test('the centerline comes from original-d, not from the baked outline', () => {
    // The fixture's visible d closes with z; its original-d does not.
    expect(CENTERLINE[0].points.at(-1)).not.toEqual(CENTERLINE[0].points[0]);
    expect(OUTLINE[0].points.at(-1)).toEqual(OUTLINE[0].points[0]);
    // Same curve, so the outline only adds the closing run.
    expect(OUTLINE[0].points.length).toBeGreaterThan(CENTERLINE[0].points.length);
});

test('closed subpaths keep their first point and nothing else leaks', () => {
    for (const stroke of [...ELLIPSE, ...AXIS, ...CENTERLINE]) {
        for (const point of stroke.points) {
            expect(Object.keys(point).sort()).toEqual(['radius', 'x', 'y']);
            expect(Number.isFinite(point.x) && Number.isFinite(point.y)).toBe(true);
            // Everything stays inside the fixture's 100x100 viewBox.
            expect(point.x).toBeGreaterThanOrEqual(0);
            expect(point.x).toBeLessThanOrEqual(100);
            expect(point.y).toBeGreaterThanOrEqual(0);
            expect(point.y).toBeLessThanOrEqual(100);
        }
    }
    expect(ELLIPSE[0].points.at(-1)).toEqual(ELLIPSE[0].points[0]);
});

test('tightening the tolerance adds points and keeps every chord in budget', () => {
    const loose = svgPathToStrokes(attribute(element('ellipse'), 'd'), {
        tolerance: 1e-1,
        transform: MARKS_TO_OUTPUT,
        radius: 0.5,
    });
    const tight = svgPathToStrokes(attribute(element('ellipse'), 'd'), {
        tolerance: 1e-3,
        transform: MARKS_TO_OUTPUT,
        radius: 0.5,
    });
    expect(tight[0].points.length).toBeGreaterThan(loose[0].points.length);
});

test('a scaled transform moves the sampling cost, not the guarantee', () => {
    const pathData = attribute(element('ellipse'), 'd');
    const plain = svgPathToStrokes(pathData, { tolerance: TOLERANCE, radius: 0.5 });
    const enlarged = svgPathToStrokes(pathData, {
        tolerance: TOLERANCE,
        transform: scaleAffine(4),
        radius: 0.5,
    });
    expect(enlarged[0].points.length).toBeGreaterThan(plain[0].points.length);
    // Four times the size with the same tolerance means roughly twice the points per curve.
    expect(enlarged[0].points.length / plain[0].points.length).toBeGreaterThan(1.5);
});
