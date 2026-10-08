// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { createLayerId, isLayerId } from './layer-id.js';
import type { LayerId } from './layer-id.js';

export interface ManagedLayer<T> {
    id: LayerId;
    layer: T;
    enabled: boolean;
    /** Runtime-only activation timestamp, in Unix epoch microseconds. */
    stateChangedAtUs: number;
}

/** Input entries may omit enabled for older in-memory callers. */
type ManagedLayerInput<T> = Omit<ManagedLayer<T>, 'enabled' | 'stateChangedAtUs'> & { enabled?: boolean };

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
        entries: ManagedLayerInput<T>[],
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
                entries.push({ id, layer: this._createLayer(id), enabled: true, stateChangedAtUs: 0 });
            }
            this._adoptEntries(entries, entries[0].id);
        } catch (error) {
            for (const entry of entries.reverse()) {
                try { entry.layer.destroy(); }
                catch (cleanupError) { console.error('Failed to release initial Layer candidate', cleanupError); }
            }
            throw error;
        }
    }

    add(index = this._entries.length): ManagedLayer<T> {
        if (!Number.isInteger(index) || index < 0 || index > this._entries.length) throw new RangeError('Invalid layer index');
        const id = this._createId();
        if (!isLayerId(id) || this._entries.some((entry) => entry.id === id)) throw new RangeError('Layer ID must be unique and non-empty');
        const entry = { id, layer: this._createLayer(id), enabled: true, stateChangedAtUs: 0 };
        this._entries.splice(index, 0, entry);
        return { ...entry };
    }

    /** Takes ownership of an already initialized Layer only after all insertion checks pass. */
    insert(entry: Omit<ManagedLayer<T>, 'stateChangedAtUs'>, index: number): ManagedLayer<T> {
        if (!Number.isInteger(index) || index < 0 || index > this._entries.length) throw new RangeError('Invalid layer index');
        if (!isLayerId(entry?.id) || this._entries.some((item) => item.id === entry.id)) throw new RangeError('Layer ID must be unique and non-empty');
        if (!entry.layer || this._entries.some((item) => item.layer === entry.layer)) throw new RangeError('Layer instances must be unique');
        if (typeof entry.enabled !== 'boolean') throw new TypeError('enabled must be a boolean');
        const adopted = { id: entry.id, layer: entry.layer, enabled: entry.enabled, stateChangedAtUs: 0 };
        this._entries.splice(index, 0, adopted);
        return { ...adopted };
    }

    remove(id: LayerId): ManagedLayer<T> {
        if (this._entries.length <= 1) throw new RangeError('Layer collection must contain at least one layer');
        const index = this._entries.findIndex((entry) => entry.id === id);
        if (index === -1) throw new RangeError('Invalid layer ID');
        const [removed] = this._entries.splice(index, 1);
        if (this._activeId === id) this.setActiveId(this._entries[Math.min(index, this._entries.length - 1)].id);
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

    isEnabled(id: LayerId): boolean {
        const entry = this._entries.find((item) => item.id === id);
        if (!entry) throw new RangeError('Invalid layer ID');
        return entry.enabled;
    }

    setEnabled(id: LayerId, enabled: boolean): boolean {
        if (typeof enabled !== 'boolean') throw new TypeError('enabled must be a boolean');
        const entry = this._entries.find((item) => item.id === id);
        if (!entry) throw new RangeError('Invalid layer ID');
        if (entry.enabled === enabled) return false;
        entry.enabled = enabled;
        return true;
    }

    setActiveId(id: LayerId, timeUs = Date.now() * 1000): void {
        const next = this._entries.find((entry) => entry.id === id);
        if (!next) throw new RangeError('Invalid layer ID');
        if (this._activeId === id) return;
        const previous = this._entries.find((entry) => entry.id === this._activeId);
        if (previous) previous.stateChangedAtUs = timeUs;
        next.stateChangedAtUs = timeUs;
        this._activeId = id;
    }

    private _adoptEntries(entries: ManagedLayerInput<T>[], activeId: LayerId | null): void {
        if (!Array.isArray(entries) || entries.length === 0) throw new RangeError('Layer collection must contain at least one layer');
        const nextEntries = entries.map((entry) => ({
            ...entry,
            stateChangedAtUs: 0,
            enabled: entry && Object.prototype.hasOwnProperty.call(entry, 'enabled') ? entry.enabled : true,
        }));
        const ids = new Set<string>();
        const layers = new Set<T>();
        for (const entry of nextEntries) {
            if (!isLayerId(entry?.id) || !entry.layer || ids.has(entry.id)) throw new RangeError('Layer IDs must be unique and non-empty');
            if (layers.has(entry.layer)) throw new RangeError('Layer instances must be unique');
            if (typeof entry.enabled !== 'boolean') throw new TypeError('enabled must be a boolean');
            ids.add(entry.id);
            layers.add(entry.layer);
        }
        this._entries = nextEntries as ManagedLayer<T>[];
        this._activeId = activeId !== null && ids.has(activeId) ? activeId : nextEntries[0].id;
    }

    destroy(): void {
        const entries = this._entries;
        this._entries = [];
        this._activeId = null;
        let firstError: unknown;
        let failed = false;
        for (const entry of entries) {
            try { entry.layer.destroy(); }
            catch (error) {
                if (!failed) firstError = error;
                failed = true;
            }
        }
        if (failed) throw firstError;
    }
}
