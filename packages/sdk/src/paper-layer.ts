// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type { LayerId } from './layer-id.js';
import type { BrushMaterial } from './brush-material.js';
import type { Brush } from './brush.js';

interface PaperLayerRuntime {
  getBrushMaterial(): BrushMaterial;
  getColor(): number;
  setColor(color: number): void;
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

  private constructor(
    id: LayerId,
    state: PaperLayerState,
    layer: PaperLayerRuntime,
    getEnabled: () => boolean,
    setEnabled: (enabled: boolean) => void,
  ) {
    this.#layerId = id;
    this.#state = state;
    this.#layer = layer;
    this.#getEnabled = getEnabled;
    this.#setEnabled = setEnabled;
  }

  get enabled(): boolean {
    this._assertValid();
    return this.#getEnabled();
  }

  setEnabled(enabled: boolean): void {
    this._assertValid();
    this.#setEnabled(enabled);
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

  getColor(): number {
    this._assertValid();
    return this.#layer.getColor();
  }

  setColor(color: number): void {
    this._assertValid();
    this.#layer.setColor(color);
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
