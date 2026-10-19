// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type { LayerId } from './layer-id.js';
import type { BrushMaterial } from './brush-material.js';
import type { Brush } from './brush.js';

interface PaperLayerRuntime {
  getBrushMaterial(): BrushMaterial;
  getBrush(): Brush;
  setBrush(brush: Brush): void;
}

interface PaperLayerState {
  valid: boolean;
}

/** A public handle to one Layer owned by a Paper. */
export class PaperLayer {
  readonly #layerId: LayerId;
  readonly #state: PaperLayerState;
  readonly #layer: PaperLayerRuntime;
  readonly #getEnabled: () => boolean;
  readonly #setEnabled: (enabled: boolean) => void;
  readonly #clear: () => boolean;

  private constructor(
    id: LayerId,
    state: PaperLayerState,
    layer: PaperLayerRuntime,
    getEnabled: () => boolean,
    setEnabled: (enabled: boolean) => void,
    clear: () => boolean,
  ) {
    this.#layerId = id;
    this.#state = state;
    this.#layer = layer;
    this.#getEnabled = getEnabled;
    this.#setEnabled = setEnabled;
    this.#clear = clear;
  }

  get enabled(): boolean {
    this._assertValid();
    return this.#getEnabled();
  }

  setEnabled(enabled: boolean): void {
    this._assertValid();
    this.#setEnabled(enabled);
  }

  /**
   * Clears this Layer's committed content, whether or not it is the active Layer.
   * Returns true only when content changed, which is also the only case that
   * invalidates the owner's compositing and notifies contentchange 'clear'.
   */
  clear(): boolean {
    this._assertValid();
    return this.#clear();
  }

  /** Stable persistent identity, valid only while this handle belongs to its Paper. */
  get id(): LayerId {
    this._assertValid();
    return this.#layerId;
  }

  getBrushMaterial(): BrushMaterial {
    this._assertValid();
    return this.#layer.getBrushMaterial();
  }

  /** Per-Layer width configuration for callers computing subsequent Draw sample radii. */
  getBrush(): Brush {
    this._assertValid();
    return this.#layer.getBrush();
  }

  setBrush(brush: Brush): void {
    this._assertValid();
    this.#layer.setBrush(brush);
  }

  private _assertValid(): void {
    if (!this.#state.valid) throw new Error('PaperLayer is no longer valid');
  }
}
