// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type { Layer } from './layer.js';
import type { ManagedLayer } from './layer-manager.js';
import type { WebGPURenderer } from './webgpu-renderer.js';

/** Borrowed output; a null texture is a successfully rendered transparent frame. */
export interface PaperFrameOutput {
  readonly texture: GPUTexture | null;
  readonly width: number;
  readonly height: number;
  readonly realTimeUs: number;
  readonly animationTimeUs: number;
}

/** Encodes the visible accumulation of ordered managed Layers; owns no Layer resources. */
export class LayerCompositor {
  private contentDirtyFrom: number | null = 0;
  private animationDirtyFrom: number | null = null;
  private dynamicLayerCount = 0;
  private output: PaperFrameOutput | null = null;

  constructor(
    private readonly getEntries: () => readonly ManagedLayer<Layer>[],
    private readonly getRenderer: () => WebGPURenderer | null,
  ) {}

  get animatedLayerCount(): number { return this.dynamicLayerCount; }

  getOutput(): PaperFrameOutput | null {
    if (this.output?.texture && !this.getEntries().some(({ layer }) => layer.persistTex === this.output?.texture)) {
      this.output = null;
    }
    return this.output;
  }

  invalidateOutput(): void { this.output = null; }

  invalidateFrom(index: number): void {
    this.contentDirtyFrom = this.contentDirtyFrom === null ? index : Math.min(this.contentDirtyFrom, index);
  }

  /** Only visible, committed Layers can request animation frames. */
  syncAnimation(): void {
    this.dynamicLayerCount = 0;
    this.animationDirtyFrom = null;
    this.getEntries().forEach(({ layer, enabled }, index) => {
      if (!enabled || typeof layer._isAnimationEnabled !== 'function' || !layer._isAnimationEnabled()) return;
      this.dynamicLayerCount += 1;
      this.animationDirtyFrom ??= index;
    });
  }

  render(realTime: readonly [low: number, high: number], animationTime: readonly [low: number, high: number], activeLayerIndex = 0, animationRate = 0): 'skipped' | 'rendered' | 'incomplete' {
    const renderer = this.getRenderer();
    if (!renderer) return 'skipped';
    const entries = this.getEntries();
    const renderFrom = this.contentDirtyFrom === null
      ? this.animationDirtyFrom
      : this.animationDirtyFrom === null
        ? this.contentDirtyFrom
        : Math.min(this.contentDirtyFrom, this.animationDirtyFrom);
    if (renderFrom === null) return 'skipped';

    this.invalidateOutput();
    renderer.beginFrame(realTime, animationTime, activeLayerIndex, animationRate);
    let finalTexture: GPUTexture | null = null;
    let completed = false;
    try {
      // A prefix can only be reused if it precedes every outstanding change.
      let prefix: Layer | null = null;
      for (let index = 0; index < renderFrom; index += 1) {
        if (entries[index]?.enabled) prefix = entries[index].layer;
      }
      let previous: GPUTexture | null = prefix ? prefix.persistTex : renderer.getBaseTexture();
      if (!previous) throw new Error('Missing cached Layer prefix texture');
      completed = true;
      for (let index = renderFrom; index < entries.length; index += 1) {
        const { layer, enabled, stateChangedAtUs } = entries[index];
        if (!enabled) continue;
        if (!layer._renderFullRebuild(previous, index, stateChangedAtUs) || !layer.persistTex) {
          completed = false;
          break;
        }
        previous = layer.persistTex;
      }
      if (completed) {
        if (entries.some((entry) => entry.enabled)) finalTexture = previous;
        else renderer.clearCanvasTransparent();
      }
    } finally {
      // null ends an incomplete frame without presenting a partial accumulation.
      renderer.endFrame(finalTexture);
    }
    if (!completed) return 'incomplete';
    this.contentDirtyFrom = null;
    this.output = {
      texture: finalTexture, width: renderer.canvas.width, height: renderer.canvas.height,
      realTimeUs: realTime[1] * 0x1_0000_0000 + realTime[0],
      animationTimeUs: animationTime[1] * 0x1_0000_0000 + animationTime[0],
    };
    return 'rendered';
  }
}
