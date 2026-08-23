// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

export function gestureFromPoints(points) {
  const center = points.reduce(([x, y], point) => [x + point.x, y + point.y], [0, 0])
    .map((value) => value / points.length);
  const span = points.reduce((sum, point) => sum + Math.hypot(point.x - center[0], point.y - center[1]), 0)
    / points.length * 2;
  return { center, span };
}

export function pointDelta(from, to) {
  return [to.x - from.x, to.y - from.y];
}
