// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type { LayerId } from './layer-id.js';
import type { BrushMaterial } from './brush-material.js';

interface PaperLayerRuntime {
  getBrushMaterial(): BrushMaterial;
}

interface PaperLayerState {
  valid: boolean;
}

/** A public handle to one Layer owned by a Paper. */
export class PaperLayer {
  readonly #layerId: LayerId;
  readonly #state: PaperLayerState;
  readonly #layer: PaperLayerRuntime;

  private constructor(id: LayerId, state: PaperLayerState, layer: PaperLayerRuntime) {
    this.#layerId = id;
    this.#state = state;
    this.#layer = layer;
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

  private _assertValid(): void {
    if (!this.#state.valid) throw new Error('PaperLayer is no longer valid');
  }
}
