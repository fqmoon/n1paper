// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

export interface InputPoint {
  id: number;
  type: string;
  x: number;
  y: number;
  pressure: number;
  timestampUs: number;
  /** Input adapter segment speed; drawing radius uses its own stroke-local window estimate. */
  viewportSpeed: number;
}

export interface Gesture {
  center: [number, number];
  span: number;
}

export function gestureFromPoints(points: InputPoint[]): Gesture {
  const total = points.reduce<[number, number]>(
    ([x, y], point) => [x + point.x, y + point.y],
    [0, 0],
  );
  const center: [number, number] = [total[0] / points.length, total[1] / points.length];
  const span = points.reduce((sum, point) => sum + Math.hypot(point.x - center[0], point.y - center[1]), 0)
    / points.length * 2;
  return { center, span };
}

export function pointDelta(from: InputPoint, to: InputPoint): [number, number] {
  return [to.x - from.x, to.y - from.y];
}

/** Returns viewport-widths per second for the segment ending at `to`. */
export function viewportSpeed(from: InputPoint | null, to: InputPoint): number {
  if (!from) return 0;
  const deltaTimeUs = to.timestampUs - from.timestampUs;
  if (!(deltaTimeUs > 0)) return 0;

  const speed = Math.hypot(to.x - from.x, to.y - from.y) / deltaTimeUs * 1_000_000;
  return Number.isFinite(speed) ? speed : 0;
}
