// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { LOGO_STROKES, replayStrokes, type StrokeSample, type StrokeSink } from '../logo';

/**
 * The share of the preview's shorter axis the Logo may occupy. A preview shows
 * a material, so the strokes stay clear of the card's edges.
 */
const FIT = 0.8;

function measure(strokes: readonly (readonly StrokeSample[])[]) {
  const points = strokes.flat();
  return {
    minX: Math.min(...points.map((point) => point.x)),
    maxX: Math.max(...points.map((point) => point.x)),
    minY: Math.min(...points.map((point) => point.y)),
    maxY: Math.max(...points.map((point) => point.y)),
  };
}

/** Credit for the committed data's extent; tests and layout read it instead of guessing. */
export const LOGO_CONTENT_BOUNDS = measure(LOGO_STROKES);

/**
 * Maps the committed Logo strokes from world space into a preview's view space.
 * Both spaces are width-normalized with Y pointing up, so the mapping is a
 * uniform scale plus a centre: proportions are kept and nothing mirrors.
 *
 * The preview box is 4:3 like the document, but it is small, so the content is
 * fitted to `FIT` of the shorter axis and centred rather than reusing the
 * document's own layout constants.
 */
export function previewLogoStrokes(width: number, height: number): readonly (readonly StrokeSample[])[] {
  const { minX, maxX, minY, maxY } = LOGO_CONTENT_BOUNDS;
  const aspect = height / width;
  const scale = Math.min(FIT / (maxX - minX), (FIT * aspect) / (maxY - minY));
  const centreX = (minX + maxX) / 2;
  const centreY = (minY + maxY) / 2;
  return LOGO_STROKES.map((stroke) => stroke.map((point) => ({
    x: 0.5 + (point.x - centreX) * scale,
    // View Y points up, so the visible box runs from 0 down to -aspect.
    y: -aspect / 2 + (point.y - centreY) * scale,
    radius: point.radius * scale,
  })));
}

/**
 * Fills a preview Paper with the Logo. The preview controller builds one Paper
 * per library opening and swaps materials on it, so this runs once.
 */
export function populatePreviewStrokes(paper: StrokeSink, width: number, height: number): void {
  replayStrokes(previewLogoStrokes(width, height), paper);
}
