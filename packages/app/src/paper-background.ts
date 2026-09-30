// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import GRID_PAPER_WGSL_SOURCE from './shaders/grid-paper.wgsl?raw';

/** Default graph-paper line color of a fresh Paper background Layer. */
export const PAPER_BACKGROUND_COLOR = 0x6b859eff;

/** The App-owned graph paper shader source installed on fresh Papers. */
export const PAPER_BACKGROUND_SHADER_SOURCE = GRID_PAPER_WGSL_SOURCE;

/** The Layer operations a Paper background install needs; N1Paper satisfies it. */
export interface PaperBackgroundPaper {
  readonly layers: {
    readonly items: readonly {
      setColor(color: number): void;
      getBrushMaterial(): { setShaderSource(source: string): Promise<void> };
    }[];
  };
}

/**
 * Install the App-owned graph paper background on a freshly created runtime
 * Paper, whose Layers all start with the SDK default Stroke Material.
 * Callers must await this before exporting the fresh Paper to storage so the
 * persisted Layer 0 carries the background shader and color.
 */
export async function installPaperBackground(paper: PaperBackgroundPaper): Promise<void> {
  const backgroundLayer = paper.layers.items[0];
  if (!backgroundLayer) throw new Error('A fresh Paper must provide its background Layer');
  backgroundLayer.setColor(PAPER_BACKGROUND_COLOR);
  await backgroundLayer.getBrushMaterial().setShaderSource(PAPER_BACKGROUND_SHADER_SOURCE);
}
