// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import { PositionHindsightFilter } from './position-hindsight-filter';
import type { InputPoint } from './gesture';

function point(x: number, y: number, timestampUs: number): InputPoint {
  return { id: 1, type: 'pointermove', pressure: -1, x, y, timestampUs };
}

function run(inputs: InputPoint[], windowMs = 20) {
  const filter = new PositionHindsightFilter();
  filter.reset(windowMs);
  const output: { x: number; y: number }[] = [];
  const snapshots: { x: number; y: number }[][] = [];
  for (const [index, input] of inputs.entries()) {
    output.push({ x: input.x, y: input.y });
    filter.push(input, index);
    for (const { index, x, y } of filter.backfill()) output[index] = { x, y };
    snapshots.push(output.slice());
  }
  return { output, snapshots };
}

test.each([0, 1_790_000_000_000_000])('preserves an affine trajectory with irregular timing and epoch %s', (epoch) => {
  const inputs = [0, 3, 11, 26, 30, 38, 44, 57].map(t => point(10 + t * 0.001, -2 + t * 0.003, epoch + t * 1000));
  const { snapshots } = run(inputs);
  snapshots.forEach(snapshot => snapshot.forEach((p, i) => {
    expect(p.x).toBeCloseTo(inputs[i].x, 12);
    expect(p.y).toBeCloseTo(inputs[i].y, 12);
  }));
});

test('reduces alternating jitter without mutating input or recursively filtering output', () => {
  const inputs = Array.from({ length: 90 }, (_, i) => Object.freeze(point(i * 0.002, i % 2 ? -0.01 : 0.01, i * 2000)));
  const before = structuredClone(inputs);
  const { output, snapshots } = run(inputs);
  for (const p of output.slice(10, 70)) expect(Math.abs(p.y)).toBeLessThan(0.001);
  expect(inputs).toEqual(before);
  expect(run(inputs).output).toEqual(output);
  expect(snapshots[snapshots.length - 1][inputs.length - 1]).toEqual({ x: inputs[inputs.length - 1].x, y: inputs[inputs.length - 1].y });
});

test('retains past support for targets at the mutable boundary and freezes older positions', () => {
  const inputs = [point(0, 0, 0), point(10, 0, 10_000), point(0, 0, 20_000), point(100, 0, 30_000), point(-100, 0, 31_000)];
  const { snapshots } = run(inputs);
  // At t=30ms the target at 10ms still needs the raw sample at 0ms.
  expect(snapshots[3][1].x).toBeCloseTo(5, 12);
  expect(snapshots[4][1]).toEqual(snapshots[3][1]);
  expect(snapshots[3][0]).toEqual(snapshots[2][0]);
  expect(snapshots[2][1].x).toBeCloseTo(5, 12);
});

test('weights by timestamp rather than index', () => {
  // Relative times -10, 0, +5ms have weights .5, 1, .75.
  // S=2.25, St=-1.25, Stt=68.75, Sx=10, Stx=0 (time in ms).
  const { output } = run([point(0, 0, 0), point(10, 0, 10_000), point(0, 0, 15_000)]);
  expect(output[1].x).toBeCloseTo(687.5 / 153.125, 12);
});

test.each([NaN, Infinity, 20_000, 5_000])('freezes previous time segments at %s and resumes fitting', (timestampUs) => {
  const inputs = [point(0, 0, 0), point(10, 0, 10_000), point(0, 0, 20_000),
    point(20, 0, timestampUs), point(0, 0, 30_000), point(10, 0, 35_000), point(0, 0, 40_000)];
  const { snapshots, output } = run(inputs);
  expect(output.slice(0, 3)).toEqual(snapshots[2]);
  expect(output[5].x).toBeLessThan(10);
  for (const p of output) expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
  if (!Number.isFinite(timestampUs)) expect(output[3].x).toBe(20);
});

test('keeps dot, two-point fit, degenerate fit and large-gap histories raw', () => {
  for (const inputs of [
    [point(3, 4, 0)],
    [point(3, 4, 0), point(5, 8, 10_000)],
    [point(3, 4, 0), point(5, 8, 1e-8)],
    [point(3, 4, 0), point(5, 8, 30_000), point(7, 2, 60_000)],
  ]) expect(run(inputs).output).toEqual(inputs.map(({ x, y }) => ({ x, y })));
});

test('disabled position filtering returns no revisions', () => {
  const filter = new PositionHindsightFilter();
  filter.reset(0);
  filter.push(point(0, 0, 0), 0);
  filter.push(point(10, 10, 10_000), 1);
  expect(filter.backfill()).toEqual([]);
});
