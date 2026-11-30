// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type { InputPoint } from './gesture';
import { DEFAULT_SPEED_WINDOW_MS, isSpeedWindowMs, ViewportSpeedEstimator } from './viewport-speed-estimator';

export interface RadiusRevision { index: number; radius: number }
interface WindowSample { input: Readonly<InputPoint>; speed: number; index: number }
interface StrokeWindow { windowUs: number; samples: WindowSample[] }

/** The default geometry's world-space radius, computed before passing a Point to the SDK. */
function strokeRadius(baseWidth: number, point: InputPoint, viewportSpeed: number): number {
  if (!Number.isFinite(point.pressure) || (point.pressure !== -1 && (point.pressure < 0 || point.pressure > 1))) {
    throw new TypeError('Stroke pressure must be -1 (missing) or a finite number in [0, 1]');
  }
  // A missing pressure keeps the baseline width instead of the heaviest one: mouse
  // and touch both report no usable pen pressure, so a phone must not draw thicker
  // than a desktop for the same Brush. 0.4 is the lightest reported value.
  const pressureFactor = point.pressure === -1 ? 0.4 : 0.4 + 0.6 * point.pressure;
  const speed = Number.isNaN(viewportSpeed) || viewportSpeed < 0
    ? 0 : Math.min(viewportSpeed, 7);
  return baseWidth * pressureFactor * Math.max(0.3, 1 - speed * 0.1);
}

/** Stroke-local drawing radius estimation; independent of gestures and SDK mutations. */
export class StrokeRadiusEstimator {
  private readonly _speedEstimator = new ViewportSpeedEstimator();
  private _strokeWindow: StrokeWindow | null = null;

  /** Clear history; a positive window enables retrospective radius revisions. */
  reset(requestedWindowMs = DEFAULT_SPEED_WINDOW_MS): void {
    const windowMs = isSpeedWindowMs(requestedWindowMs) ? requestedWindowMs : DEFAULT_SPEED_WINDOW_MS;
    this._speedEstimator.reset(windowMs);
    this._strokeWindow = windowMs > 0 ? { windowUs: windowMs * 1000, samples: [] } : null;
  }

  push(point: Readonly<InputPoint>, baseWidth: number, index: number): number {
    const speed = this._speedEstimator.push(point);
    const window = this._strokeWindow;
    if (window) {
      const previous = window.samples[window.samples.length - 1]?.input;
      if (!Number.isFinite(point.timestampUs)) window.samples = [];
      else {
        // Freeze the old time segment; only new valid history may be revised.
        if (previous && point.timestampUs <= previous.timestampUs) window.samples = [];
        window.samples.push({ input: point, speed, index });
      }
    }
    return strokeRadius(baseWidth, point, speed);
  }

  backfill(baseWidth: number): readonly RadiusRevision[] {
    const window = this._strokeWindow;
    if (!window || window.samples.length < 2) return [];
    const samples = window.samples;
    const now = samples[samples.length - 1].input.timestampUs;
    const cutoff = now - window.windowUs;
    // Keep a boundary predecessor to integrate only the overlapping segment.
    while (samples.length > 2 && samples[1].input.timestampUs < cutoff) samples.shift();
    const start = Math.max(cutoff, samples[0].input.timestampUs);
    const elapsedUs = now - start;
    let distance = 0;
    for (let i = 1; i < samples.length; i++) {
      const from = samples[i - 1].input;
      const to = samples[i].input;
      const overlapUs = to.timestampUs - Math.max(from.timestampUs, start);
      if (overlapUs > 0) distance += Math.hypot(to.x - from.x, to.y - from.y)
        * overlapUs / (to.timestampUs - from.timestampUs);
    }
    const windowSpeed = distance / elapsedUs * 1_000_000;
    if (!(elapsedUs > 0) || !Number.isFinite(windowSpeed)) return [];
    const revisions: RadiusRevision[] = [];
    for (const { input, speed, index } of samples) {
      if (input.timestampUs < cutoff || input.timestampUs === now) continue;
      // Blend from the original online estimate, never from a previous revision.
      const weight = (now - input.timestampUs) / elapsedUs;
      revisions.push({ index, radius: strokeRadius(baseWidth, input, speed * (1 - weight) + windowSpeed * weight) });
    }
    return revisions;
  }
}
