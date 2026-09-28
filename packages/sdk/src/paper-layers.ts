// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { PaperLayer } from './paper-layer.js';

export interface PaperLayersOperations {
  getItems(): readonly PaperLayer[];
  getActive(): PaperLayer;
  add(index?: number): PaperLayer;
  duplicate(layer: PaperLayer, index?: number): Promise<PaperLayer>;
  remove(layer: PaperLayer): void;
  move(layer: PaperLayer, index: number): boolean;
  activate(layer: PaperLayer): void;
}

/** Public, read-only collection for a Paper's runtime Layer handles. */
export class PaperLayers {
  private readonly _operations: PaperLayersOperations;

  constructor(operations: PaperLayersOperations) { this._operations = operations; }

  /** A snapshot in display and compositing order. */
  get items(): readonly PaperLayer[] { return this._operations.getItems(); }
  /** The active Layer. A ready Paper always has one. */
  get active(): PaperLayer { return this._operations.getActive(); }

  add(index?: number): PaperLayer { return this._operations.add(index); }
  /** Copies a Layer's persisted contents into an independent Layer and activates it. */
  duplicate(layer: PaperLayer, index?: number): Promise<PaperLayer> { return this._operations.duplicate(layer, index); }
  remove(layer: PaperLayer): void { this._operations.remove(layer); }
  move(layer: PaperLayer, index: number): boolean { return this._operations.move(layer, index); }
  activate(layer: PaperLayer): void { this._operations.activate(layer); }
}
