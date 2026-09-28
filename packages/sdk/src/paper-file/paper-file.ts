// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import {
    decodeContainer,
    decodeJsonPayload,
    encodeContainer,
    encodeJsonPayload,
} from './container.js';
import type { ByteInput } from './container.js';
import { createLayerId, isLayerId } from '../layer-id.js';
import type { LayerId } from '../layer-id.js';
import { decodeLayerFile } from './layer-file.js';

type JsonObject = Record<string, unknown>;

export interface PaperLayerFile {
    id: LayerId;
    file: Uint8Array;
    enabled?: boolean;
}

export interface PaperLayerData extends PaperLayerFile {
    enabled: boolean;
}

export interface PaperFileData {
    layers: PaperLayerData[];
    activeLayerId: LayerId | null;
}

function fail(message: string): never {
    throw new RangeError(`Invalid paper file: ${message}`);
}

function asBytes(value: unknown, name: string): Uint8Array {
    if (value instanceof Uint8Array) return value;
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    fail(`${name} must be Uint8Array or ArrayBuffer`);
}

function isPlainObject(value: unknown): value is JsonObject {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function requireFields(value: unknown, keys: string[], name: string): asserts value is JsonObject {
    if (!isPlainObject(value)) fail(`${name} must be an object`);
    for (const key of keys) {
        if (!Object.prototype.hasOwnProperty.call(value, key)) fail(`${name}.${key} is required`);
    }
}

function containerIndex(value: unknown, name: string): number {
    if (!Number.isSafeInteger(value) || (value as number) < 0) {
        fail(`${name} must be a non-negative safe integer`);
    }
    return value as number;
}

function validateLayers(layers: unknown): PaperLayerData[] {
    if (!Array.isArray(layers) || layers.length === 0) fail('layers must contain at least one layer');
    const ids = new Set<string>();
    return layers.map((entry, index) => {
        if (!isPlainObject(entry) || !isLayerId(entry.id) || ids.has(entry.id)) fail(`layers[${index}].id must be unique and non-empty`);
        if (Object.prototype.hasOwnProperty.call(entry, 'enabled') && typeof entry.enabled !== 'boolean') {
            fail(`layers[${index}].enabled must be a boolean`);
        }
        ids.add(entry.id);
        return {
            id: entry.id,
            file: asBytes(entry.file, `layers[${index}].file`),
            enabled: entry.enabled === undefined ? true : entry.enabled as boolean,
        };
    });
}

/** Encode a PAPER root container from standalone LAYER files in display order. */
export function encodePaperFile({
    layers,
    activeLayerId,
}: { layers: PaperLayerFile[]; activeLayerId?: LayerId | null }): Uint8Array {
    const files = validateLayers(layers);
    if (activeLayerId !== undefined && activeLayerId !== null) {
        if (!isLayerId(activeLayerId)) fail('activeLayerId must be a non-empty string');
        if (!files.some((file) => file.id === activeLayerId)) fail('activeLayerId must identify an existing layer');
    }
    return encodeContainer({
        payloads: [
            encodeJsonPayload({
                ...(activeLayerId === undefined || activeLayerId === null ? {} : { activeLayerId }),
                layers: files.map((file, index) => ({ id: file.id, containerIndex: index + 1, enabled: file.enabled })),
            }),
            ...files.map((entry) => entry.file),
        ],
    });
}

/** Decode and validate a PAPER root, returning identified LAYER files in display order. */
export function decodePaperFile(input: unknown): PaperFileData {
    const { payloads } = decodeContainer(input);
    const descriptor = decodeJsonPayload(payloads[0]);
    requireFields(descriptor, ['layers'], 'descriptor');
    if (!Array.isArray(descriptor.layers) || descriptor.layers.length === 0) {
        fail('descriptor.layers must contain at least one layer');
    }
    if (descriptor.layers.length !== payloads.length - 1) {
        fail('descriptor.layers must map every direct child payload exactly once');
    }

    const orderedFiles = new Array<Uint8Array | undefined>(payloads.length);
    const ids = new Set<string>();
    const layers = descriptor.layers.map((item, listIndex) => {
        requireFields(item, ['containerIndex'], `descriptor.layers[${listIndex}]`);
        if (Object.prototype.hasOwnProperty.call(item, 'enabled') && typeof item.enabled !== 'boolean') {
            fail(`descriptor.layers[${listIndex}].enabled must be a boolean`);
        }
        const enabled = item.enabled === undefined ? true : item.enabled as boolean;
        const index = containerIndex(item.containerIndex, `descriptor.layers[${listIndex}].containerIndex`);
        if (index === 0) fail(`descriptor.layers[${listIndex}].containerIndex must not point to the descriptor`);
        if (index >= payloads.length) fail(`descriptor.layers[${listIndex}].containerIndex is out of range`);
        if (orderedFiles[index] !== undefined) fail(`descriptor.layers contains duplicate containerIndex ${index}`);
        const id = item.id ?? createLayerId();
        if (!isLayerId(id) || ids.has(id)) fail(`descriptor.layers[${listIndex}].id must be unique and non-empty`);
        ids.add(id);
        orderedFiles[index] = payloads[index];
        return { id, index, enabled };
    });
    if (orderedFiles.slice(1).some((file) => file === undefined)) fail('descriptor.layers must cover every direct child payload');

    let activeLayerId: LayerId | null = null;
    if (descriptor.activeLayerId !== undefined && descriptor.activeLayerId !== null) {
        if (!isLayerId(descriptor.activeLayerId)) fail('descriptor.activeLayerId must be a non-empty string');
        if (!ids.has(descriptor.activeLayerId)) fail('descriptor.activeLayerId must identify an existing layer');
        activeLayerId = descriptor.activeLayerId;
    }

    return {
        activeLayerId,
        layers: layers.map(({ id, index, enabled }, listIndex) => {
            const file = orderedFiles[index]!;
            try {
                // Validate each nested container before any App state is touched.
                decodeLayerFile(file);
                return { id, file: file.slice(), enabled };
            } catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                throw new RangeError(`Invalid PAPER layer ${listIndex}: ${message}`);
            }
        }),
    };
}
