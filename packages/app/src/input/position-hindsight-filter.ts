// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type { InputPoint } from './gesture';
import { DEFAULT_POSITION_SMOOTHING_STRENGTH, positionSmoothingWindowMs } from './position-smoothing';

export const DEFAULT_POSITION_WINDOW_MS = positionSmoothingWindowMs(DEFAULT_POSITION_SMOOTHING_STRENGTH);
export interface PositionRevision { index: number; x: number; y: number }
interface PositionSample { input: Readonly<InputPoint>; index: number }

/** Independent raw-only local linear position fitting within a continuous time segment. */
export class PositionHindsightFilter {
  private _windowUs = DEFAULT_POSITION_WINDOW_MS * 1000;
  private _samples: PositionSample[] = [];

  reset(windowMs = DEFAULT_POSITION_WINDOW_MS): void {
    this._windowUs = (Number.isFinite(windowMs) && windowMs >= 0 && windowMs <= 100
      ? windowMs : DEFAULT_POSITION_WINDOW_MS) * 1000;
    this._samples = [];
  }

  push(input: Readonly<InputPoint>, index: number): void {
    if (this._windowUs === 0) return;
    const previous = this._samples[this._samples.length - 1]?.input;
    if (!Number.isFinite(input.timestampUs)) {
      this._samples = [];
      return;
    }
    // Freeze the previous segment, even if its timestamps overlap the new one.
    if (previous && input.timestampUs <= previous.timestampUs) this._samples = [];
    this._samples.push({ input, index });
    const supportCutoff = input.timestampUs - 2 * this._windowUs;
    let start = 0;
    while (start < this._samples.length && this._samples[start].input.timestampUs <= supportCutoff) start++;
    if (start) this._samples.splice(0, start);
  }

  backfill(): readonly PositionRevision[] {
    const latest = this._samples[this._samples.length - 1];
    if (!latest || this._samples.length < 2) return [];
    const cutoff = latest.input.timestampUs - this._windowUs;
    const revisions: PositionRevision[] = [];
    for (const target of this._samples) {
      if (target.input.timestampUs < cutoff || target === latest) continue;
      revisions.push({ index: target.index, ...this._fit(target.input) });
    }
    return revisions;
  }

  private _fit(target: Readonly<InputPoint>): { x: number; y: number } {
    let count = 0;
    let s = 0, st = 0, stt = 0, sx = 0, stx = 0, sy = 0, sty = 0;
    for (const { input } of this._samples) {
      // Subtract epoch timestamps first; normalizing time leaves the intercept unchanged.
      const t = (input.timestampUs - target.timestampUs) / this._windowUs;
      const w = Math.max(0, 1 - Math.abs(t));
      if (!(w > 0)) continue;
      count++;
      // Center coordinates as well to avoid cancellation on translated strokes.
      const x = input.x - target.x, y = input.y - target.y;
      s += w; st += w * t; stt += w * t * t;
      sx += w * x; stx += w * t * x;
      sy += w * y; sty += w * t * y;
    }
    const determinant = s * stt - st * st;
    if (count < 2 || !(determinant > 64 * Number.EPSILON * s * s)) return { x: target.x, y: target.y };
    const x = target.x + (stt * sx - st * stx) / determinant;
    const y = target.y + (stt * sy - st * sty) / determinant;
    return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : { x: target.x, y: target.y };
  }
}
