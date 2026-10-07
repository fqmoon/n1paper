// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import type { InputPoint } from './gesture';
import { StrokeProcessingState, type StrokePoint } from './stroke-processing-state';

function point(i: number): InputPoint {
  return { id: 1, type: 'pointermove', x: i * 0.002, y: i % 2 ? -0.01 : 0.01,
    pressure: i % 3 / 2, timestampUs: i * 3000 };
}

test.each([0, 10, 20, 40, 100])('position ON/OFF preserves every radius revision with speed window %s', (speedWindow) => {
  const on = new StrokeProcessingState(), off = new StrokeProcessingState();
  on.reset(speedWindow, 20); off.reset(speedWindow, 0);
  let onOutput: readonly StrokePoint[] = [], offOutput: readonly StrokePoint[] = [];
  let moved = false;
  const inputs = Array.from({ length: 50 }, (_, i) => point(i));
  inputs[15].timestampUs = NaN;
  inputs[30].timestampUs = inputs[29].timestampUs;
  const before = structuredClone(inputs);
  for (const input of inputs) {
    const a = on.push(input, 0.01), b = off.push(input, 0.01);
    expect(a).toEqual(b);
    onOutput = [...onOutput, a]; offOutput = [...offOutput, b];
    onOutput = on.backfill(0.01) ?? onOutput;
    offOutput = off.backfill(0.01) ?? offOutput;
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
  state.push(input, 0.01);
  input.x = 100; input.y = 100; input.pressure = 0;
  state.push(point(1), 0.01);
  const first = state.backfill(0.01)!;
  const saved = structuredClone(first);
  state.push(point(2), 0.01);
  state.backfill(0.01);
  expect(first).toEqual(saved);
  expect(first[0].x).toBeCloseTo(0, 12);
  expect(first[0].radius).toBeCloseTo(0.004 * (1 - Math.hypot(0.002, 0.02) / 0.003 * 0.1), 12);
});

test('unchanged fields produce no replacement even with eligible hindsight targets', () => {
  const state = new StrokeProcessingState();
  state.reset(20, 20);
  for (let i = 0; i < 8; i++) {
    state.push({ ...point(i), x: 0, y: 0, pressure: -1 }, 0.01);
    expect(state.backfill(0.01)).toBeNull();
  }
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
