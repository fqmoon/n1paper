// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';

import { LOGO_STROKES } from '../logo';
import { LOGO_CONTENT_BOUNDS, populatePreviewStrokes, previewLogoStrokes } from './preview-strokes';

const SIZE = { width: 336, height: 252 };

test('the preview draws the committed Logo, one run per stroke', () => {
  const strokes = previewLogoStrokes(SIZE.width, SIZE.height);
  expect(strokes).toHaveLength(LOGO_STROKES.length);
  expect(strokes.map((stroke) => stroke.length)).toEqual(LOGO_STROKES.map((stroke) => stroke.length));
});

test('the content is centred and fitted inside the preview box', () => {
  const strokes = previewLogoStrokes(SIZE.width, SIZE.height);
  const points = strokes.flat();
  const aspect = SIZE.height / SIZE.width;
  for (const point of points) {
    expect(point.x).toBeGreaterThanOrEqual(0);
    expect(point.x).toBeLessThanOrEqual(1);
    expect(point.y).toBeLessThanOrEqual(0);
    expect(point.y).toBeGreaterThanOrEqual(-aspect);
  }

  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  // Centred on both axes.
  expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(0.5, 6);
  expect((Math.min(...ys) + Math.max(...ys)) / 2).toBeCloseTo(-aspect / 2, 6);
  // Fitted to 80% of the shorter axis: 4:3 means height is the tighter one.
  expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(0.8 * aspect, 6);
});

test('the mapping is a uniform scale that keeps orientation and width proportions', () => {
  const strokes = previewLogoStrokes(SIZE.width, SIZE.height);
  const [first] = strokes;
  const [source] = LOGO_STROKES;
  const scale = (first[1].y - first[0].y) / (source[1].y - source[0].y);

  expect(scale).toBeGreaterThan(0);
  expect(first[1].x - first[0].x).toBeCloseTo((source[1].x - source[0].x) * scale, 9);
  expect(first[0].radius).toBeCloseTo(source[0].radius * scale, 9);
  // Nothing is mirrored: the first step keeps its direction in both axes.
  expect(Math.sign(first[1].y - first[0].y)).toBe(Math.sign(source[1].y - source[0].y));
  expect(Math.sign(first[1].x - first[0].x)).toBe(Math.sign(source[1].x - source[0].x));
});

test('populating a preview replays every point through the sink', () => {
  const events: string[] = [];
  const samples: { x: number; y: number; radius: number }[] = [];
  populatePreviewStrokes({
    beginStroke: (sample) => {
      events.push('begin');
      samples.push(sample);
    },
    addStrokePoint: (sample) => {
      events.push('point');
      samples.push(sample);
    },
    endStroke: () => events.push('end'),
  }, SIZE.width, SIZE.height);

  expect(events.filter((event) => event === 'begin')).toHaveLength(LOGO_STROKES.length);
  expect(events.filter((event) => event === 'end')).toHaveLength(LOGO_STROKES.length);
  expect(samples).toHaveLength(LOGO_STROKES.flat().length);
});

test('the declared bounds match the committed data', () => {
  const points = LOGO_STROKES.flat();
  expect(LOGO_CONTENT_BOUNDS).toEqual({
    minX: Math.min(...points.map((point) => point.x)),
    maxX: Math.max(...points.map((point) => point.x)),
    minY: Math.min(...points.map((point) => point.y)),
    maxY: Math.max(...points.map((point) => point.y)),
  });
});
