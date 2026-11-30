// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type { NewPaperOptions } from 'n1paper';
import { replayLogoAcrossLayers, type LayeredStrokeSink } from './logo';
import { PAPER_BACKGROUND_SHADER_SOURCE } from './paper-background';
import GHOST_PEN_SHADER_SOURCE from './shaders/ghost-pen.wgsl?raw';
import RAINBOW_SHADER_SOURCE from './shaders/rainbow.wgsl?raw';
import FALLING_LEAVES_SHADER_SOURCE from './shaders/falling-leaves.wgsl?raw';

/**
 * Logo-Paper Layer order, bottom to top: grid paper, the two Layers that each
 * receive a copy of the Logo strokes, the ink Layer the user starts on, and the
 * leaves effect drawn over everything.
 *
 * The ink indices describe the same description `newLogoPaperOptions()` builds,
 * so `replayLogoAcrossLayers()` paints exactly the Layers that render the Logo.
 */
export const LOGO_PAPER_GHOST_LAYER_INDEX = 1;
export const LOGO_PAPER_RAINBOW_LAYER_INDEX = 2;
export const LOGO_PAPER_ACTIVE_LAYER_INDEX = 3;

/** The Layers that hold a copy of the Logo: the ghost pen, then the rainbow. */
export const LOGO_PAPER_INK_LAYER_INDICES: readonly number[] = Object.freeze([
  LOGO_PAPER_GHOST_LAYER_INDEX,
  LOGO_PAPER_RAINBOW_LAYER_INDEX,
]);

/**
 * The App-owned fresh Logo-Paper description. It deliberately differs from
 * `newPaperOptions()`: no pointer ring, and the Logo is drawn on two brushes at
 * once, so the paper opens showing a rainbow Logo carrying a ghost shadow while
 * the user holds the plain ink Layer.
 */
export function newLogoPaperOptions(): NewPaperOptions {
  return {
    layers: [
      { shaderSource: PAPER_BACKGROUND_SHADER_SOURCE },
      { shaderSource: GHOST_PEN_SHADER_SOURCE },
      { shaderSource: RAINBOW_SHADER_SOURCE },
      {},
      { shaderSource: FALLING_LEAVES_SHADER_SOURCE },
    ],
    activeLayerIndex: LOGO_PAPER_ACTIVE_LAYER_INDEX,
  };
}

/**
 * Draws the Logo onto a Paper that was just described by `newLogoPaperOptions()`,
 * one copy per brush Layer, and returns to the blank ink Layer.
 *
 * Every entry point that opens on a Logo Paper calls this, so the Layer indices
 * are read in one place and cannot drift from the description above.
 */
export function replayLogoPaperStrokes<Layer>(paper: LayeredStrokeSink<Layer>): void {
  replayLogoAcrossLayers(paper, LOGO_PAPER_INK_LAYER_INDICES);
}
