// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

export const DEFAULT_POSITION_SMOOTHING_STRENGTH = 20;
export const POSITION_SMOOTHING_STEP = 10;
export const MAX_POSITION_SMOOTHING_STRENGTH = 100;

export function isPositionSmoothingStrength(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value)
    && value >= 0 && value <= MAX_POSITION_SMOOTHING_STRENGTH && value % POSITION_SMOOTHING_STEP === 0;
}

/** User-facing strength is not a time unit; this is the current implementation mapping. */
export function positionSmoothingWindowMs(strength: number): number {
  const validStrength = isPositionSmoothingStrength(strength) ? strength : DEFAULT_POSITION_SMOOTHING_STRENGTH;
  const maxWindowMs = 100;
  return Math.round(validStrength / MAX_POSITION_SMOOTHING_STRENGTH * maxWindowMs);
}
