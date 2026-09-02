// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type { LayerId } from './layer-id.js';

export interface PaperLayersFacadeOperations {
  getIds(): readonly LayerId[];
  getCount(): number;
  getActiveId(): LayerId | null;
  add(index?: number): LayerId;
  remove(id: LayerId): void;
  move(id: LayerId, index: number): boolean;
  setActive(id: LayerId): void;
}

/** Public, read-only facade for a Paper's runtime Layer collection. */
export class PaperLayersFacade {
  private readonly _operations: PaperLayersFacadeOperations;

  constructor(operations: PaperLayersFacadeOperations) {
    this._operations = operations;
  }

  get ids(): readonly LayerId[] { return this._operations.getIds(); }
  get count(): number { return this._operations.getCount(); }
  get activeId(): LayerId | null { return this._operations.getActiveId(); }

  add(index?: number): LayerId { return this._operations.add(index); }
  remove(id: LayerId): void { this._operations.remove(id); }
  move(id: LayerId, index: number): boolean { return this._operations.move(id, index); }
  setActive(id: LayerId): void { this._operations.setActive(id); }
}
