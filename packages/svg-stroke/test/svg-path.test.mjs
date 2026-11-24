// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import { parseSvgPath } from '../src/svg-path.ts';

/** Three disconnected runs, the first of them using implicit linetos after a moveto. */
const DISCONNECTED_PATH = 'm 10,20 0.5,0.25 -0.5,0.25 m -1,0.5 v -1.5 m -8,0.75 9.5,0.002';

/** Four quarter arcs of an ellipse, then a closepath. */
const ELLIPSE_PATH = 'm 10,20 a 0.4,0.6 0 0 1 -0.4,0.6 0.4,0.6 0 0 1 -0.4,-0.6 0.4,0.6 0 0 1 0.4,-0.6 0.4,0.6 0 0 1 0.4,0.6 z';

function cubicAt(segment, t) {
    const u = 1 - t;
    const weight0 = u * u * u;
    const weight1 = 3 * u * u * t;
    const weight2 = 3 * u * t * t;
    const weight3 = t * t * t;
    return {
        x: weight0 * segment.from.x + weight1 * segment.c1.x + weight2 * segment.c2.x + weight3 * segment.to.x,
        y: weight0 * segment.from.y + weight1 * segment.c1.y + weight2 * segment.c2.y + weight3 * segment.to.y,
    };
}

test('an empty path has no subpaths', () => {
    expect(parseSvgPath('')).toEqual([]);
    expect(parseSvgPath('   ')).toEqual([]);
});

test('coordinate pairs after a moveto are implicit linetos', () => {
    const [subpath] = parseSvgPath('M0,0 10,0 10,10');
    expect(subpath.kind).toBeUndefined();
    expect(subpath.segments.map((segment) => segment.kind)).toEqual(['line', 'line']);
    expect(subpath.segments[1].to).toEqual({ x: 10, y: 10 });
    expect(subpath.closed).toBe(false);
});

test('disconnected runs become separate subpaths, all straight', () => {
    const subpaths = parseSvgPath(DISCONNECTED_PATH);
    expect(subpaths).toHaveLength(3);
    expect(subpaths.map((subpath) => subpath.segments.length)).toEqual([2, 1, 1]);
    expect(subpaths.flatMap((subpath) => subpath.segments.map((segment) => segment.kind)))
        .toEqual(['line', 'line', 'line', 'line']);
    expect(subpaths.every((subpath) => subpath.closed === false)).toBe(true);
});

test('a quarter arc becomes one cubic that stays on the circle', () => {
    const [subpath] = parseSvgPath('M1,0 A1,1 0 0 1 0,1');
    expect(subpath.segments).toHaveLength(1);

    const [segment] = subpath.segments;
    expect(segment.kind).toBe('cubic');
    expect(segment.to).toEqual({ x: 0, y: 1 });
    expect(segment.c1.x).toBeCloseTo(1, 12);
    expect(segment.c1.y).toBeCloseTo(0.5522847498307933, 12);
    expect(segment.c2.x).toBeCloseTo(0.5522847498307933, 12);
    expect(segment.c2.y).toBeCloseTo(1, 12);

    // The cubic never leaves the circle by more than the documented bound (about 2.7e-4 of the radius).
    for (let step = 0; step <= 100; step += 1) {
        const point = cubicAt(segment, step / 100);
        expect(Math.abs(Math.hypot(point.x, point.y) - 1)).toBeLessThan(3e-4);
    }
});

test('the full ellipse keeps four quarter cubics and closes on its start', () => {
    const subpaths = parseSvgPath(ELLIPSE_PATH);
    expect(subpaths).toHaveLength(1);

    const [subpath] = subpaths;
    expect(subpath.segments).toHaveLength(4);
    expect(subpath.segments.every((segment) => segment.kind === 'cubic')).toBe(true);
    expect(subpath.closed).toBe(true);
    expect(subpath.segments.at(-1).to).toEqual(subpath.start);
});

test('arcs wider than a quarter turn are split, narrower ones are not', () => {
    expect(parseSvgPath('M1,0 A1,1 0 0 1 -1,0')[0].segments).toHaveLength(2);
    expect(parseSvgPath('M1,0 A1,1 0 1 1 0,-1')[0].segments).toHaveLength(3);
});

test('degenerate arc radii fall back to a line, as the spec renders them', () => {
    const [subpath] = parseSvgPath('M0,0 A0,5 0 0 1 10,0');
    expect(subpath.segments).toEqual([{ kind: 'line', from: { x: 0, y: 0 }, to: { x: 10, y: 0 } }]);
});

test('an arc whose endpoints coincide contributes nothing', () => {
    expect(parseSvgPath('M5,5 A1,1 0 0 1 5,5')).toEqual([]);
});

test('packed arc flags are read as single characters', () => {
    // "a1,1 0 011 1" is rx=1 ry=1 rot=0 largeArc=0 sweep=1, then the endpoint (1,1).
    const [subpath] = parseSvgPath('M0,0 a1,1 0 011 1');
    expect(subpath.segments).toHaveLength(1);
    expect(subpath.segments[0].kind).toBe('cubic');
    expect(subpath.segments[0].to).toEqual({ x: 1, y: 1 });
});

test('numbers may run together without separators', () => {
    const [subpath] = parseSvgPath('M0 0L.5.5');
    expect(subpath.segments[0].to).toEqual({ x: 0.5, y: 0.5 });
});

test('a smooth cubic reflects the previous control point', () => {
    const [subpath] = parseSvgPath('M0,0 C1,1 2,1 3,0 S5,-1 6,0');
    const [, second] = subpath.segments;
    expect(second.kind).toBe('cubic');
    expect(second.c1).toEqual({ x: 4, y: -1 });
});

test('a smooth cubic without a preceding cubic starts flat', () => {
    const [subpath] = parseSvgPath('M0,0 L1,0 S2,1 3,1');
    const [, second] = subpath.segments;
    expect(second.kind).toBe('cubic');
    expect(second.c1).toEqual({ x: 1, y: 0 });
});

test('repeated cubics are implicit', () => {
    const [subpath] = parseSvgPath('M0,0 C0,1 1,1 1,0 2,-1 3,-1 4,0');
    expect(subpath.segments).toHaveLength(2);
    expect(subpath.segments[1].to).toEqual({ x: 4, y: 0 });
});

test('closepath adds the closing line and marks the subpath closed', () => {
    const subpaths = parseSvgPath('M0,0 L10,0 L10,10 z');
    expect(subpaths).toHaveLength(1);
    expect(subpaths[0].segments).toHaveLength(3);
    expect(subpaths[0].segments.at(-1).to).toEqual({ x: 0, y: 0 });
    expect(subpaths[0].closed).toBe(true);
});

test('relative commands and closepath keep the current point right', () => {
    const [subpath] = parseSvgPath('m10,10 l5,0 v5 h-5 z');
    expect(subpath.start).toEqual({ x: 10, y: 10 });
    expect(subpath.segments).toHaveLength(4);
    expect(subpath.segments.at(-1).to).toEqual({ x: 10, y: 10 });
    expect(subpath.closed).toBe(true);
});

test('a moveto-only run produces no geometry', () => {
    expect(parseSvgPath('M5,5 M10,10 L11,10')).toHaveLength(1);
});

test('unsupported and unknown commands fail loudly with their name', () => {
    expect(() => parseSvgPath('M0,0 Q1,1 2,0')).toThrow(/Unsupported path command "Q"/);
    expect(() => parseSvgPath('M0,0 X1,2')).toThrow(/Unknown path command "X"/);
    expect(() => parseSvgPath('0,0 L1,1')).toThrow(/Expected a path command/);
    expect(() => parseSvgPath('M0,0 L')).toThrow(/expects a number/);
    expect(() => parseSvgPath('M0,0 A1,1 0 2 1 5,5')).toThrow(/expects an arc flag/);
});
