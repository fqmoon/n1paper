// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { createLayerId, isLayerId } from './layer-id.js';
import type { LayerId } from './layer-id.js';

export interface ManagedLayer<T> {
    id: LayerId;
    layer: T;
}

/** Owns the runtime Layer collection, its stable identities, and resource release. */
export class LayerManager<T extends { destroy(): void }> {
    private _entries: ManagedLayer<T>[] = [];
    private _activeId: LayerId | null = null;
    private readonly _createLayer: (id: LayerId) => T;
    private readonly _createId: () => LayerId;

    constructor(createLayer: (id: LayerId) => T, createId = createLayerId) {
        this._createLayer = createLayer;
        this._createId = createId;
    }

    get entries(): readonly ManagedLayer<T>[] { return this._entries.map((entry) => ({ ...entry })); }
    get ids(): readonly LayerId[] { return this._entries.map((entry) => entry.id); }
    get layers(): readonly T[] { return this._entries.map((entry) => entry.layer); }
    get activeId(): LayerId | null { return this._activeId; }
    get activeIndex(): number { return this._entries.findIndex((entry) => entry.id === this._activeId); }
    get activeLayer(): T | null { return this._entries.find((entry) => entry.id === this._activeId)?.layer ?? null; }

    /** Takes ownership of a fully constructed Layer collection, such as an imported document. */
    static fromEntries<T extends { destroy(): void }>(
        createLayer: (id: LayerId) => T,
        entries: ManagedLayer<T>[],
        activeId: LayerId | null = null,
        createId = createLayerId,
    ): LayerManager<T> {
        const manager = new LayerManager(createLayer, createId);
        manager._adoptEntries(entries, activeId);
        return manager;
    }

    createInitial(count = 2): void {
        if (this._entries.length !== 0) throw new Error('Layer collection has already been initialized');
        if (!Number.isInteger(count) || count < 1) throw new RangeError('Layer count must be at least one');
        const entries: ManagedLayer<T>[] = [];
        try {
            for (let index = 0; index < count; index += 1) {
                const id = this._createId();
                if (!isLayerId(id) || entries.some((entry) => entry.id === id)) throw new RangeError('Layer ID must be unique and non-empty');
                entries.push({ id, layer: this._createLayer(id) });
            }
            this._adoptEntries(entries, entries[0].id);
        } catch (error) {
            entries.reverse().forEach((entry) => entry.layer.destroy());
            throw error;
        }
    }

    add(index = this._entries.length): ManagedLayer<T> {
        if (!Number.isInteger(index) || index < 0 || index > this._entries.length) throw new RangeError('Invalid layer index');
        const id = this._createId();
        if (!isLayerId(id) || this._entries.some((entry) => entry.id === id)) throw new RangeError('Layer ID must be unique and non-empty');
        const entry = { id, layer: this._createLayer(id) };
        this._entries.splice(index, 0, entry);
        return { ...entry };
    }

    remove(id: LayerId): ManagedLayer<T> {
        if (this._entries.length <= 1) throw new RangeError('Layer collection must contain at least one layer');
        const index = this._entries.findIndex((entry) => entry.id === id);
        if (index === -1) throw new RangeError('Invalid layer ID');
        const [removed] = this._entries.splice(index, 1);
        if (this._activeId === id) this._activeId = this._entries[Math.min(index, this._entries.length - 1)].id;
        return removed;
    }

    move(id: LayerId, index: number): boolean {
        if (!Number.isInteger(index) || index < 0 || index >= this._entries.length) throw new RangeError('Invalid layer index');
        const currentIndex = this._entries.findIndex((entry) => entry.id === id);
        if (currentIndex === -1) throw new RangeError('Invalid layer ID');
        if (currentIndex === index) return false;
        const [entry] = this._entries.splice(currentIndex, 1);
        this._entries.splice(index, 0, entry);
        return true;
    }

    setActiveId(id: LayerId): void {
        if (!this._entries.some((entry) => entry.id === id)) throw new RangeError('Invalid layer ID');
        this._activeId = id;
    }

    setActiveIndex(index: number): void {
        if (!Number.isInteger(index) || index < 0 || index >= this._entries.length) throw new RangeError('Invalid layer index');
        this.setActiveId(this._entries[index].id);
    }

    private _adoptEntries(entries: ManagedLayer<T>[], activeId: LayerId | null): void {
        if (!Array.isArray(entries) || entries.length === 0) throw new RangeError('Layer collection must contain at least one layer');
        const nextEntries = entries.map((entry) => ({ ...entry }));
        const ids = new Set<string>();
        const layers = new Set<T>();
        for (const entry of nextEntries) {
            if (!isLayerId(entry?.id) || !entry.layer || ids.has(entry.id)) throw new RangeError('Layer IDs must be unique and non-empty');
            if (layers.has(entry.layer)) throw new RangeError('Layer instances must be unique');
            ids.add(entry.id);
            layers.add(entry.layer);
        }
        this._entries = nextEntries;
        this._activeId = activeId !== null && ids.has(activeId) ? activeId : nextEntries[0].id;
    }

    destroy(): void {
        const entries = this._entries;
        this._entries = [];
        this._activeId = null;
        entries.forEach((entry) => entry.layer.destroy());
    }
}
