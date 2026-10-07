// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test, vi } from 'vitest';
import type { InputPoint } from './gesture';
import { StrokeProcessingState, type StrokePoint, type StrokeRangeRevision } from './stroke-processing-state';

function applyRevision(output: StrokePoint[], revision: StrokeRangeRevision | null): StrokePoint[] {
  if (revision) output.splice(revision.start, revision.points.length, ...revision.points);
  return output;
}

function point(i: number): InputPoint {
  return { id: 1, type: 'pointermove', x: i * 0.002, y: i % 2 ? -0.01 : 0.01,
    pressure: i % 3 / 2, timestampUs: i * 3000 };
}

test.each([0, 10, 20, 40, 100])('position ON/OFF preserves every radius revision with speed window %s', (speedWindow) => {
  const on = new StrokeProcessingState(), off = new StrokeProcessingState();
  on.reset(speedWindow, 20); off.reset(speedWindow, 0);
  let onOutput: StrokePoint[] = [], offOutput: StrokePoint[] = [];
  let moved = false;
  const inputs = Array.from({ length: 50 }, (_, i) => point(i));
  inputs[15].timestampUs = NaN;
  inputs[30].timestampUs = inputs[29].timestampUs;
  const before = structuredClone(inputs);
  for (const input of inputs) {
    const a = on.push(input, 0.01), b = off.push(input, 0.01);
    expect(a).toEqual(b);
    onOutput = [...onOutput, a]; offOutput = [...offOutput, b];
    applyRevision(onOutput, on.backfill(0.01));
    applyRevision(offOutput, off.backfill(0.01));
    expect(onOutput.map(p => p.radius)).toEqual(offOutput.map(p => p.radius));
    expect(onOutput[onOutput.length - 1]).toEqual(a);
    moved ||= onOutput.some((p, i) => p.y !== inputs[i].y);
  }
  expect(moved).toBe(true);
  expect(inputs).toEqual(before);
});

test('snapshots remain stable and raw snapshots resist later caller changes', () => {
  const state = new StrokeProcessingState();
  state.reset(20, 20);
  const input = point(0);
  const fullOutput = [state.push(input, 0.01)];
  input.x = 100; input.y = 100; input.pressure = 0;
  fullOutput.push(state.push(point(1), 0.01));
  const revision = state.backfill(0.01)!;
  applyRevision(fullOutput, revision);
  expect(fullOutput.slice(revision.start, revision.start + revision.points.length)).toEqual(revision.points);
  const snapshot = structuredClone(fullOutput);
  state.push(point(2), 0.01);
  state.backfill(0.01);
  expect(fullOutput).toEqual(snapshot);
  expect(fullOutput[0].x).toBeCloseTo(0, 12);
  expect(fullOutput[0].radius).toBeCloseTo(0.004 * (1 - Math.hypot(0.002, 0.02) / 0.003 * 0.1), 12);
});

test('unchanged fields produce no range revision even with eligible hindsight targets', () => {
  const state = new StrokeProcessingState();
  state.reset(20, 20);
  for (let i = 0; i < 8; i++) {
    state.push({ ...point(i), x: 0, y: 0, pressure: -1 }, 0.01);
    expect(state.backfill(0.01)).toBeNull();
  }
});

test('merges radius and position changes into one minimal continuous interval', () => {
  const state = new StrokeProcessingState();
  state.reset();
  const output = Array.from({ length: 8 }, (_, i) => state.push(point(i), 0.01));
  vi.spyOn((state as any)._radius, 'backfill').mockReturnValue([
    { index: 2, radius: 0.02 }, { index: 3, radius: 0.03 }, { index: 4, radius: 0.04 },
    { index: 0, radius: output[0].radius }, // Eligible but unchanged: not dirty.
  ]);
  vi.spyOn((state as any)._position, 'backfill').mockReturnValue([
    { index: 4, x: 0.4, y: -0.4 }, { index: 5, x: 0.5, y: -0.5 }, { index: 6, x: 0.6, y: -0.6 },
    { index: 7, x: output[7].x, y: output[7].y },
  ]);
  const revision = state.backfill(0.01)!;
  expect(revision.start).toBe(2);
  expect(revision.points).toEqual([
    { ...output[2], radius: 0.02 }, { ...output[3], radius: 0.03 },
    { x: 0.4, y: -0.4, radius: 0.04 },
    { ...output[5], x: 0.5, y: -0.5 }, { ...output[6], x: 0.6, y: -0.6 },
  ]);
  expect(state.backfill(0.01)).toBeNull();
});

test('dirty boundary follows revisions, including a changed latest point', () => {
  const state = new StrokeProcessingState();
  state.reset();
  const output = state.push(point(0), 0.01);
  vi.spyOn((state as any)._radius, 'backfill').mockReturnValue([{ index: 0, radius: 0.02 }]);
  vi.spyOn((state as any)._position, 'backfill').mockReturnValue([]);
  expect(state.backfill(0.01)).toEqual({ start: 0, points: [{ ...output, radius: 0.02 }] });
});

test('reset discards raw, output and both filter histories', () => {
  const state = new StrokeProcessingState();
  state.reset();
  for (let i = 0; i < 8; i++) { state.push(point(i), 0.01); state.backfill(0.01); }
  state.reset();
  const input = { ...point(0), x: 10, y: 10 };
  expect(state.push(input, 0.01)).toEqual({ x: 10, y: 10, radius: 0.004 });
  expect(state.backfill(0.01)).toBeNull();
});
