// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { DEFAULT_SPEED_SMOOTHING_STRENGTH, speedSmoothingWindowMs } from './speed-smoothing';

interface SpeedPoint { x: number; y: number; timestampUs: number }

export const DEFAULT_SPEED_WINDOW_MS = speedSmoothingWindowMs(DEFAULT_SPEED_SMOOTHING_STRENGTH);

export function isSpeedWindowMs(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value)
    && value >= 0 && value <= 100;
}

/** Stroke-local path speed in viewport-widths per second; does not alter input samples. */
export class ViewportSpeedEstimator {
  private _points: SpeedPoint[] = [];
  private _speed = 0;
  private _windowUs = DEFAULT_SPEED_WINDOW_MS * 1000;

  /** Configure at stroke start; the window stays fixed until the next reset. */
  reset(windowMs = DEFAULT_SPEED_WINDOW_MS): void {
    this._windowUs = (isSpeedWindowMs(windowMs) ? windowMs : DEFAULT_SPEED_WINDOW_MS) * 1000;
    this._points = [];
    this._speed = 0;
  }

  push(point: SpeedPoint): number {
    const current = { x: point.x, y: point.y, timestampUs: point.timestampUs };
    const previous = this._points[this._points.length - 1];
    if (!Number.isFinite(current.timestampUs)) {
      this._points = [];
      if (this._windowUs === 0) this._speed = 0;
      return this._speed;
    }
    if (!previous) {
      this._points = [current];
      this._speed = 0;
      return this._speed;
    }
    if (!(current.timestampUs > previous.timestampUs)) {
      // Rebase only estimator history; smoothed input keeps the last finite speed.
      this._points = [current];
      if (this._windowUs === 0) this._speed = 0;
      return this._speed;
    }

    if (this._windowUs === 0) {
      // Disabled smoothing uses only the actual adjacent sample interval.
      this._points = [previous, current];
    } else {
      this._points.push(current);
      const cutoff = current.timestampUs - this._windowUs;
      let start = 0;
      // Keep one boundary predecessor (or the point exactly at the cutoff).
      while (start + 1 < this._points.length && this._points[start + 1].timestampUs <= cutoff) start++;
      if (start > 0) this._points.splice(0, start);
    }

    let distance = 0;
    for (let i = 1; i < this._points.length; i++) {
      distance += Math.hypot(
        this._points[i].x - this._points[i - 1].x,
        this._points[i].y - this._points[i - 1].y,
      );
    }
    const elapsedUs = current.timestampUs - this._points[0].timestampUs;
    const speed = distance / elapsedUs * 1_000_000;
    this._speed = Number.isFinite(speed) ? speed : 0;
    if (this._windowUs === 0) this._points = [current];
    return this._speed;
  }
}
