// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import { DEFAULT_SPEED_SMOOTHING_STRENGTH, isSpeedSmoothingStrength, speedSmoothingWindowMs } from './speed-smoothing';

test.each(Array.from({ length: 11 }, (_, i) => i * 10))('maps strength %s through the current window mapping', (strength) => {
  expect(isSpeedSmoothingStrength(strength)).toBe(true);
  // Equal numbers are the current mapping, not the definition of strength.
  expect(speedSmoothingWindowMs(strength)).toBe(strength);
});

test.each([-10, 110, 15, 20.5, NaN, Infinity])('invalid strength %s falls back to the default', (strength) => {
  expect(isSpeedSmoothingStrength(strength)).toBe(false);
  expect(speedSmoothingWindowMs(strength)).toBe(speedSmoothingWindowMs(DEFAULT_SPEED_SMOOTHING_STRENGTH));
});
