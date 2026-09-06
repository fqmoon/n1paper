// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type { LayerId } from './layer-id.js';

interface PaperLayerState { valid: boolean; }

/** A public handle to one Layer owned by a Paper. */
export class PaperLayer {
  readonly #layerId: LayerId;
  readonly #state: PaperLayerState;

  private constructor(id: LayerId, state: PaperLayerState) {
    this.#layerId = id;
    this.#state = state;
  }

  /** Stable persistent identity, valid only while this handle belongs to its Paper. */
  get id(): LayerId {
    if (!this.#state.valid) throw new Error('PaperLayer is no longer valid');
    return this.#layerId;
  }
}
