// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type { Layer } from './layer.js';
import type { ManagedLayer } from './layer-manager.js';
import type { WebGPURenderer } from './webgpu-renderer.js';
import type { ShaderParameters } from './shader-abi.js';
import { DEFAULT_POINTER_STATE } from './pointer-state.js';
import type { N1PointerState } from './pointer-state.js';

/** Evidence about the last successfully submitted contents of a Layer cache. */
interface LayerSample {
  readonly parameters: ShaderParameters;
  readonly stateChangedAtUs: number;
  readonly index: number;
  readonly isActive: boolean;
  readonly realTimeUs: number;
  readonly staticPlayback: boolean;
}

function switchExpired(realTimeUs: number, stateChangedAtUs: number, duration: number): boolean {
  return realTimeUs >= stateChangedAtUs && realTimeUs - stateChangedAtUs >= duration * 1e6;
}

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
  private resizeDirtyFrom: number | null = null;
  private animationDirtyFrom: number | null = null;
  private pointerDirtyFrom: number | null = null;
  private failedFrom: number | null = null;
  private dynamicLayerCount = 0;
  private output: PaperFrameOutput | null = null;
  private samples = new WeakMap<Layer, LayerSample>();
  private pendingStable = false;

  constructor(
    private readonly getEntries: () => readonly ManagedLayer<Layer>[],
    private readonly getRenderer: () => WebGPURenderer | null,
  ) {}

  get animatedLayerCount(): number { return this.dynamicLayerCount; }
  get hasPendingStableFrame(): boolean { return this.pendingStable; }
  get hasPendingPointerFrame(): boolean {
    return this.pointerDirtyFrom !== null && this.firstPointerLayerIndex() !== -1;
  }

  private firstPointerLayerIndex(): number {
    return this.getEntries().findIndex(({ layer, enabled }) => enabled && layer._getShaderParameters().n1_animation_pointer);
  }

  /** Runtime input invalidation is independent of document edits and animation demand. */
  invalidatePointer(): boolean {
    const index = this.firstPointerLayerIndex();
    if (index === -1) return false;
    this.pointerDirtyFrom = this.pointerDirtyFrom === null ? index : Math.min(this.pointerDirtyFrom, index);
    return true;
  }

  /** Primitive snapshots for production logs; do not expose Layer or GPU resources. */
  getDiagnostics() {
    return {
      dynamicLayerCount: this.dynamicLayerCount,
      pendingStableFrame: this.pendingStable,
      animationDirtyFrom: this.animationDirtyFrom,
      contentDirtyFrom: this.contentDirtyFrom,
      resizeDirtyFrom: this.resizeDirtyFrom,
      pointerDirtyFrom: this.pointerDirtyFrom,
      failedFrom: this.failedFrom,
    };
  }

  resetSamples(): void { this.samples = new WeakMap(); }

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

  /**
   * A render-target resize re-renders the color suffix but does not invalidate persistent history.
   * Layer.resize reallocates and clears only the pixel buffer. The memory buffer keeps its contents
   * and frame count, and is not reallocated when the canvas size changes.
   */
  invalidateResizeFrom(index: number): void {
    this.resizeDirtyFrom = this.resizeDirtyFrom === null ? index : Math.min(this.resizeDirtyFrom, index);
  }

  /** Only visible, committed Layers can request animation frames. */
  syncAnimation(realTimeUs: number, activeLayerIndex: number, animationRate: number): void {
    this.dynamicLayerCount = 0;
    this.animationDirtyFrom = null;
    this.pendingStable = false;
    this.getEntries().forEach(({ layer, enabled, stateChangedAtUs }, index) => {
      if (!enabled) return;
      const parameters = layer._getShaderParameters();
      // A persistent buffer is data, not a scheduling request: it advances once per redraw of this
      // Layer and never asks for continuous frames on its own.
      const continuous = parameters.n1_animation_continuous;
      const duration = parameters.n1_animation_layer_switch_time;
      const hasSwitch = stateChangedAtUs > 0 && duration > 0;
      const activeSwitch = hasSwitch && !switchExpired(realTimeUs, stateChangedAtUs, duration);
      const sample = this.samples.get(layer);
      const stable = sample && sample.parameters === parameters
        && sample.stateChangedAtUs === stateChangedAtUs
        && sample.index === index && sample.isActive === (index === activeLayerIndex)
        && (sample.staticPlayback || switchExpired(sample.realTimeUs, stateChangedAtUs, duration));
      const pending = hasSwitch && !stable;
      this.pendingStable ||= pending;
      if (continuous || activeSwitch || pending) this.dynamicLayerCount += 1;
      // Continuous shaders still respond to explicit ordinary requests while paused.
      if (continuous || pending || (animationRate !== 0 && activeSwitch)) {
        this.animationDirtyFrom ??= index;
      }
    });
  }

  render(realTime: readonly [low: number, high: number], animationTime: readonly [low: number, high: number], activeLayerIndex = 0, animationRate = 0, pointerState: Readonly<N1PointerState> = DEFAULT_POINTER_STATE): 'skipped' | 'rendered' | 'incomplete' {
    const renderer = this.getRenderer();
    if (!renderer) return 'skipped';
    const entries = this.getEntries();
    // Persistent buffers distinguish a history reset (content edits) from a plain advance.
    const historyDirtyFrom = this.contentDirtyFrom;
    const resizeDirtyFrom = this.resizeDirtyFrom;
    const pointerDirtyFrom = this.pointerDirtyFrom;
    let renderFrom: number | null = null;
    for (const index of [this.contentDirtyFrom, this.resizeDirtyFrom, this.animationDirtyFrom, this.pointerDirtyFrom, this.failedFrom]) {
      if (index !== null) renderFrom = renderFrom === null ? index : Math.min(renderFrom, index);
    }
    if (renderFrom === null) return 'skipped';

    // A failed frame may already have overwritten caches in this suffix.
    this.invalidateFrom(renderFrom);
    this.invalidateOutput();
    renderer.beginFrame(realTime, animationTime, animationRate, pointerState);
    let finalTexture: GPUTexture | null = null;
    let completed = false;
    const samples: [Layer, LayerSample][] = [];
    const attempted: Layer[] = [];
    const realTimeUs = realTime[1] * 0x1_0000_0000 + realTime[0];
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
        this.samples.delete(layer);
        const isActive = index === activeLayerIndex;
        // A pixel-only buffer is cleared on history or pointer invalidation.
        // A memory buffer is kept. When both are declared, the shader judges staleness
        // and _resetPersist leaves both buffers and their frames alone.
        const resetPersist = (historyDirtyFrom !== null && historyDirtyFrom <= index)
          || (pointerDirtyFrom !== null && pointerDirtyFrom <= index && layer._getShaderParameters().n1_animation_pointer);
        if (resetPersist) layer._resetPersist();
        attempted.push(layer);
        if (!layer._renderFullRebuild(previous, index, stateChangedAtUs, isActive) || !layer.persistTex) {
          completed = false;
          break;
        }
        previous = layer.persistTex;
        samples.push([layer, {
          parameters: layer._getShaderParameters(), stateChangedAtUs, index, isActive,
          realTimeUs, staticPlayback: animationRate === 0,
        }]);
      }
      if (completed) {
        if (entries.some((entry) => entry.enabled)) finalTexture = previous;
        else renderer.clearCanvasTransparent();
      }
    } finally {
      // null ends an incomplete frame without presenting a partial accumulation.
      renderer.endFrame(finalTexture);
    }
    if (!completed) {
      // A retry after a failed frame is not a history reset; restoring the content marker keeps
      // ping-pong state intact while `failedFrom` still forces the suffix to re-render.
      this.contentDirtyFrom = historyDirtyFrom;
      this.resizeDirtyFrom = resizeDirtyFrom;
      this.failedFrom = this.failedFrom === null ? renderFrom : Math.min(this.failedFrom, renderFrom);
      for (const layer of attempted) {
        try { layer._handlePersistFailure(); }
        catch (error) { console.error('Failed to reset a persistent buffer after an incomplete frame', error); }
      }
      return 'incomplete';
    }
    this.failedFrom = null;
    for (const layer of attempted) layer._advancePersist();
    for (const [layer, sample] of samples) this.samples.set(layer, sample);
    this.contentDirtyFrom = null;
    this.resizeDirtyFrom = null;
    this.pointerDirtyFrom = null;
    this.output = {
      texture: finalTexture, width: renderer.canvas.width, height: renderer.canvas.height,
      realTimeUs,
      animationTimeUs: animationTime[1] * 0x1_0000_0000 + animationTime[0],
    };
    return 'rendered';
  }
}
