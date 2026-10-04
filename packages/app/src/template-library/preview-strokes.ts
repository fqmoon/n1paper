// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type { PreviewPaper } from './preview-controller';

/** Fixed viewport fractions, converted to width-normalized SDK coordinates. */
export function populatePreviewStrokes(paper: PreviewPaper, width: number, height: number): void {
  const strokes = [
    Array.from({ length: 25 }, (_, i) => ({ x: 0.12 + i * 0.03, y: 0.22, radius: 0.006 })),
    Array.from({ length: 65 }, (_, i) => {
      const t = i / 64;
      return { x: 0.12 + t * 0.76, y: 0.52 + Math.sin(t * Math.PI * 4) * 0.13, radius: 0.004 + t * 0.014 };
    }),
    Array.from({ length: 65 }, (_, i) => {
      const t = i / 64;
      return { x: 0.33 + Math.cos(t * Math.PI * 2) * 0.15, y: 0.74 + Math.sin(t * Math.PI * 2) * 0.13, radius: 0.008 };
    }),
  ];
  for (const samples of strokes) {
    // SDK view Y points upward; both axes are normalized by viewport width.
    const points = samples.map((sample) => ({ ...sample, y: -sample.y * height / width }));
    paper.beginStroke(points[0]);
    for (const point of points.slice(1)) paper.addStrokePoint(point);
    paper.endStroke();
  }
}
