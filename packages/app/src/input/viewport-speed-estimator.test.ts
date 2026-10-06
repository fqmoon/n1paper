// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import { ViewportSpeedEstimator } from './viewport-speed-estimator';

function sample(x: number, ms: number, y = 0) {
  return { x, y, timestampUs: ms * 1000 };
}

function speeds(times: number[]) {
  const estimator = new ViewportSpeedEstimator();
  return times.map((ms, i) => estimator.push(sample(i * 0.008, ms)));
}

test('returns zero for the first point and preserves uniform speed at different sampling rates', () => {
  for (const intervalMs of [2, 8, 16, 40]) {
    const estimator = new ViewportSpeedEstimator();
    expect(estimator.push(sample(0, 0))).toBe(0);
    for (let i = 1; i <= 20; i++) {
      expect(estimator.push(sample(i * intervalMs / 1000, i * intervalMs))).toBeCloseTo(1);
    }
  }
});

test('dilutes a short timestamp interval rather than using its instantaneous speed', () => {
  const cold = speeds([0, 8, 8.2, 16.2]);
  expect(cold[1]).toBeCloseTo(1);
  expect(cold[2]).toBeCloseTo(0.016 / 0.0082);
  expect(cold[3]).toBeCloseTo(0.024 / 0.0162);
  const warm = speeds([0, 8, 16, 24, 24.2, 32.2]);
  expect(warm[4]).toBeCloseTo(0.032 / 0.0242);
  expect(warm[5]).toBeCloseTo(0.032 / 0.0242);
  expect(warm[4]).toBeLessThan(2); // Instantaneous speed would be 40.
});

test('dilutes a long timestamp interval across the recent path', () => {
  const result = speeds([0, 8, 23, 31]);
  expect(result[2]).toBeCloseTo(0.016 / 0.023);
  expect(result[3]).toBeCloseTo(0.016 / 0.023);
  expect(result[2]).toBeGreaterThan(0.008 / 0.015);
});

test('non-positive deltas hold the last finite speed and rebase estimator history', () => {
  const estimator = new ViewportSpeedEstimator();
  expect(estimator.push(sample(0, 0))).toBe(0);
  expect(estimator.push(sample(0.008, 8))).toBeCloseTo(1);
  expect(estimator.push(sample(0.016, 8))).toBeCloseTo(1);
  expect(estimator.push(sample(0.024, 7))).toBeCloseTo(1);
  expect(estimator.push(sample(0.032, 15))).toBeCloseTo(1);
  estimator.reset();
  expect(estimator.push(sample(0, 8))).toBe(0);
  expect(estimator.push(sample(0.008, 8))).toBe(0);
  expect(estimator.push(sample(0.016, 7))).toBe(0);
});

test('reset prevents the next stroke from inheriting speed or geometry history', () => {
  const estimator = new ViewportSpeedEstimator();
  estimator.push(sample(0, 0));
  estimator.push(sample(0.008, 8));
  estimator.reset();
  expect(estimator.push(sample(10, 1))).toBe(0);
  expect(estimator.push(sample(10.008, 9))).toBeCloseTo(1);
});

test('uses accumulated segment distance for bends and reversals rather than endpoint distance', () => {
  const estimator = new ViewportSpeedEstimator();
  estimator.push(sample(0, 0));
  estimator.push(sample(0.008, 8));
  expect(estimator.push(sample(0.008, 16, 0.008))).toBeCloseTo(1);
  expect(estimator.push(sample(0.008, 24))).toBeCloseTo(1);
});

test('expires old segments but keeps a boundary predecessor until an exact cutoff point exists', () => {
  const estimator = new ViewportSpeedEstimator();
  estimator.push(sample(0, 0));
  estimator.push(sample(0.08, 8));
  estimator.push(sample(0.088, 16));
  expect(estimator.push(sample(0.1, 28))).toBeCloseTo(1); // Cutoff is exactly 8ms.
  expect(estimator.push(sample(0.104, 32))).toBeCloseTo(1); // Keep 8ms before cutoff 12ms.
});

test('handles sparse samples and stops without retaining the whole stroke', () => {
  const estimator = new ViewportSpeedEstimator();
  estimator.push(sample(0, 0));
  expect(estimator.push(sample(0.04, 40))).toBeCloseTo(1);
  expect(estimator.push(sample(0.04, 80))).toBe(0);
  expect(estimator.push(sample(0.048, 88))).toBeCloseTo(0.008 / 0.048);
  expect(estimator.push(sample(0.056, 96))).toBeCloseTo(0.016 / 0.056);
  expect(estimator.push(sample(0.064, 104))).toBeCloseTo(1);
});

test('does not mutate samples and never returns NaN or Infinity', () => {
  const estimator = new ViewportSpeedEstimator();
  const first = Object.freeze(sample(0, 0));
  expect(estimator.push(first)).toBe(0);
  expect(estimator.push(sample(0.008, 8))).toBeCloseTo(1);
  for (const timestamp of [NaN, Infinity, -Infinity]) {
    expect(Number.isFinite(estimator.push(sample(0.016, timestamp)))).toBe(true);
  }
  expect(estimator.push(sample(0.024, 24))).toBe(0);
  expect(estimator.push(sample(Infinity, 32))).toBe(0);
  expect(first).toEqual(sample(0, 0));
});

test.each([[0, 3], [10, 3], [15, 3], [20, 7 / 3], [25, 2], [30, 2], [100, 2]])('uses the configured %sms window', (windowMs, expected) => {
  const estimator = new ViewportSpeedEstimator();
  estimator.reset(windowMs);
  [0, 0.008, 0.016, 0.04, 0.064].forEach((x, i) => {
    const speed = estimator.push(sample(x, i * 8));
    if (i === 4) expect(speed).toBeCloseTo(expected);
  });
});

test.each([-10, 101, 20.5, NaN, Infinity])('invalid window %s falls back to 20ms', (windowMs) => {
  const estimator = new ViewportSpeedEstimator();
  estimator.reset(windowMs);
  estimator.push(sample(0, 0));
  estimator.push(sample(0.008, 8));
  estimator.push(sample(0.016, 16));
  estimator.push(sample(0.04, 24));
  expect(estimator.push(sample(0.064, 32))).toBeCloseTo(7 / 3);
});

test('zero window disables smoothing and retains the original adjacent-sample velocity semantics', () => {
  const estimator = new ViewportSpeedEstimator();
  estimator.reset(0);
  expect(estimator.push(sample(0, 0))).toBe(0);
  expect(estimator.push(sample(0.008, 8))).toBeCloseTo(1);
  expect(estimator.push(sample(0.016, 8.2))).toBeCloseTo(40);
  expect(estimator.push(sample(0.024, 16.2))).toBeCloseTo(1);
  expect(estimator.push(sample(0.032, 16.2))).toBe(0);
  expect(estimator.push(sample(0.04, 15.2))).toBe(0);
  expect(estimator.push(sample(0.048, 23.2))).toBeCloseTo(1);
  expect(estimator.push(sample(0.056, Infinity))).toBe(0);
  estimator.reset(20);
  expect(estimator.push(sample(10, 0))).toBe(0);
});

test('a short first interval has no history to dilute it', () => {
  const estimator = new ViewportSpeedEstimator();
  estimator.push(sample(0, 0));
  expect(estimator.push(sample(0.008, 0.2))).toBeCloseTo(40);
});
