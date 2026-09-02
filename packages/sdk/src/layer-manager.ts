// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/** Owns the runtime Layer collection and releases removed resources exactly once. */
export class LayerManager<T extends { destroy(): void }> {
    private _layers: T[] = [];
    private _activeIndex = 0;
    private readonly _createLayer: () => T;

    constructor(createLayer: () => T) {
        this._createLayer = createLayer;
    }

    get layers(): readonly T[] { return this._layers.slice(); }
    get activeIndex(): number { return this._activeIndex; }
    get activeLayer(): T | null { return this._layers[this._activeIndex] ?? null; }

    createInitial(count = 2): void {
        if (!Number.isInteger(count) || count < 1) throw new RangeError('Layer count must be at least one');
        const layers: T[] = [];
        try {
            for (let index = 0; index < count; index += 1) layers.push(this._createLayer());
        } catch (error) {
            layers.reverse().forEach((layer) => layer.destroy());
            throw error;
        }
        this.replace(layers, 0);
    }

    setActiveIndex(index: number): void {
        if (!Number.isInteger(index) || index < 0 || index >= this._layers.length) throw new RangeError('Invalid layer index');
        this._activeIndex = index;
    }

    replace(layers: T[], activeIndex = this._activeIndex): void {
        if (!Array.isArray(layers) || layers.length === 0) throw new RangeError('Layer collection must contain at least one layer');
        if (!Number.isInteger(activeIndex) || activeIndex < 0) throw new RangeError('Invalid layer index');
        const nextLayers = layers.slice();
        const previousLayers = this._layers;
        this._layers = nextLayers;
        this._activeIndex = Math.min(activeIndex, nextLayers.length - 1);
        previousLayers.forEach((layer) => layer.destroy());
    }

    destroy(): void {
        const layers = this._layers;
        this._layers = [];
        this._activeIndex = 0;
        layers.forEach((layer) => layer.destroy());
    }
}
