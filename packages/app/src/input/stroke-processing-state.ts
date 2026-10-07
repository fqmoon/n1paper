// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type { InputPoint } from './gesture';
import { DEFAULT_POSITION_WINDOW_MS, PositionHindsightFilter } from './position-hindsight-filter';
import { StrokeRadiusEstimator } from './stroke-radius-estimator';

export interface StrokePoint { x: number; y: number; radius: number }
export interface StrokeRangeRevision { start: number; points: readonly StrokePoint[] }

/** Owns raw facts and the single combined output; filters only return field revisions. */
export class StrokeProcessingState {
  private readonly _radius = new StrokeRadiusEstimator();
  private readonly _position = new PositionHindsightFilter();
  private _raw: Readonly<InputPoint>[] = [];
  private _points: StrokePoint[] = [];

  reset(speedWindowMs?: number, positionWindowMs = DEFAULT_POSITION_WINDOW_MS): void {
    this._raw = [];
    this._points = [];
    this._radius.reset(speedWindowMs);
    this._position.reset(positionWindowMs);
  }

  push(point: InputPoint, baseWidth: number): StrokePoint {
    const input = Object.freeze({ ...point });
    const index = this._raw.length;
    const radius = this._radius.push(input, baseWidth, index);
    this._raw.push(input);
    this._position.push(input, index);
    const output = { x: input.x, y: input.y, radius };
    this._points.push(output);
    return output;
  }

  /** Called after provisional append; merge both filters before taking one stable snapshot. */
  backfill(baseWidth: number): StrokeRangeRevision | null {
    let start = this._points.length;
    let end = -1;
    for (const { index, radius } of this._radius.backfill(baseWidth)) {
      const point = this._points[index];
      if (point.radius === radius) continue;
      this._points[index] = { ...point, radius };
      start = Math.min(start, index);
      end = Math.max(end, index);
    }
    for (const { index, x, y } of this._position.backfill()) {
      const point = this._points[index];
      if (point.x === x && point.y === y) continue;
      this._points[index] = { ...point, x, y };
      start = Math.min(start, index);
      end = Math.max(end, index);
    }
    return end >= start ? { start, points: this._points.slice(start, end + 1) } : null;
  }
}
