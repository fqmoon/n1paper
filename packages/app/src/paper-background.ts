// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type { NewPaperOptions } from 'n1paper';
import GRID_PAPER_WGSL_SOURCE from './shaders/grid-paper.wgsl?raw';

/** Default graph-paper line color of a fresh Paper background Layer. */
export const PAPER_BACKGROUND_COLOR = '#6B859EFF';

/** The App-owned graph paper shader source installed on fresh Papers. */
export const PAPER_BACKGROUND_SHADER_SOURCE = GRID_PAPER_WGSL_SOURCE;

/**
 * The App-owned fresh-Paper description: a graph paper background Layer below a
 * plain ink Layer, which stays the active Layer. The SDK owns no paper
 * appearance, so every new Paper has to describe its own Layers.
 */
export function newPaperOptions(): NewPaperOptions {
  return {
    layers: [
      { shaderSource: PAPER_BACKGROUND_SHADER_SOURCE, parameterValues: { n1_param_color: PAPER_BACKGROUND_COLOR } },
      {},
    ],
    activeLayerIndex: 1,
  };
}
