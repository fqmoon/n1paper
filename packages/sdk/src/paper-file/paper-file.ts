// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import {
    decodeContainer,
    decodeJsonPayload,
    encodeContainer,
    encodeJsonPayload,
} from './container.js';
import type { ByteInput } from './container.js';
import { decodeLayerFile } from './layer-file.js';

type JsonObject = Record<string, unknown>;

export interface PaperFileData {
    layerFiles: Uint8Array[];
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

function validateLayerFiles(layerFiles: unknown): Uint8Array[] {
    if (!Array.isArray(layerFiles) || layerFiles.length === 0) {
        fail('layerFiles must contain at least one layer');
    }
    return layerFiles.map((file, index) => asBytes(file, `layerFiles[${index}]`));
}

/** Encode a PAPER root container from standalone LAYER files in display order. */
export function encodePaperFile({ layerFiles }: { layerFiles: ByteInput[] }): Uint8Array {
    const files = validateLayerFiles(layerFiles);
    return encodeContainer({
        payloads: [
            encodeJsonPayload({
                layers: files.map((_file, index) => ({ containerIndex: index + 1 })),
            }),
            ...files,
        ],
    });
}

/** Decode and validate a PAPER root, returning LAYER files in descriptor order. */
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

    const orderedFiles = new Array(payloads.length);
    for (const [listIndex, item] of descriptor.layers.entries()) {
        requireFields(item, ['containerIndex'], `descriptor.layers[${listIndex}]`);
        const index = containerIndex(item.containerIndex, `descriptor.layers[${listIndex}].containerIndex`);
        if (index === 0) {
            fail(`descriptor.layers[${listIndex}].containerIndex must not point to the descriptor`);
        }
        if (index >= payloads.length) {
            fail(`descriptor.layers[${listIndex}].containerIndex is out of range`);
        }
        if (orderedFiles[index] !== undefined) {
            fail(`descriptor.layers contains duplicate containerIndex ${index}`);
        }
        orderedFiles[index] = payloads[index];
    }
    if (orderedFiles.slice(1).some((file) => file === undefined)) {
        fail('descriptor.layers must cover every direct child payload');
    }

    return {
        layerFiles: descriptor.layers.map((item, listIndex) => {
            const index = item.containerIndex;
            const file = orderedFiles[index];
            try {
                // Validate each nested container before any App state is touched.
                decodeLayerFile(file);
                return file.slice();
            } catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                throw new RangeError(`Invalid PAPER layer ${listIndex}: ${message}`);
            }
        }),
    };
}
