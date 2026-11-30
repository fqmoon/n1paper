// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type { NewPaperOptions } from 'n1paper';
import GRID_PAPER_WGSL_SOURCE from './shaders/grid-paper.wgsl?raw';
import { PAPER_POINTER_RING_SHADER_SOURCE } from './paper-pointer-ring';

/** The App-owned graph paper shader source installed on fresh Papers. */
export const PAPER_BACKGROUND_SHADER_SOURCE = GRID_PAPER_WGSL_SOURCE;

/**
 * The App-owned fresh-Paper description: a graph paper background Layer, a
 * plain ink Layer, and a topmost pointer-ring Layer. The ink Layer stays active.
 * The SDK owns no paper appearance, so every new Paper describes its own Layers.
 * Logo Papers describe their own Layers in `logo-paper.ts`.
 */
export function newPaperOptions(): NewPaperOptions {
  return {
    layers: [
      { shaderSource: PAPER_BACKGROUND_SHADER_SOURCE },
      {},
      { shaderSource: PAPER_POINTER_RING_SHADER_SOURCE },
    ],
    activeLayerIndex: 1,
  };
}
