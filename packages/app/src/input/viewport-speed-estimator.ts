// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

interface SpeedPoint { x: number; y: number; timestampUs: number }

const WINDOW_US = 20_000;

/** Stroke-local path speed in viewport-widths per second; does not alter input samples. */
export class ViewportSpeedEstimator {
  private _points: SpeedPoint[] = [];
  private _speed = 0;

  reset(): void {
    this._points = [];
    this._speed = 0;
  }

  push(point: SpeedPoint): number {
    const current = { x: point.x, y: point.y, timestampUs: point.timestampUs };
    const previous = this._points.at(-1);
    if (!Number.isFinite(current.timestampUs)) {
      this._points = [];
      return this._speed;
    }
    if (!previous) {
      this._points = [current];
      this._speed = 0;
      return this._speed;
    }
    if (!(current.timestampUs > previous.timestampUs)) {
      // Rebase only estimator history; keep the last finite speed for this sample.
      this._points = [current];
      return this._speed;
    }

    this._points.push(current);
    const cutoff = current.timestampUs - WINDOW_US;
    let start = 0;
    // Keep one boundary predecessor (or the point exactly at the cutoff).
    while (start + 1 < this._points.length && this._points[start + 1].timestampUs <= cutoff) start++;
    if (start > 0) this._points.splice(0, start);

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
    return this._speed;
  }
}
