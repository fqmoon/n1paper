// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import {
    CHUNK_TYPE,
    decodeContainer,
    decodeJsonPayload,
    encodeContainer,
    encodeJsonPayload,
} from './container.js';
import { decodeLayerFile } from './layer-file.js';

function fail(message) {
    throw new RangeError(`Invalid note file: ${message}`);
}

function asBytes(value, name) {
    if (value instanceof Uint8Array) return value;
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    fail(`${name} must be Uint8Array or ArrayBuffer`);
}

function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function requireFields(value, keys, name) {
    if (!isPlainObject(value)) fail(`${name} must be an object`);
    for (const key of keys) {
        if (!Object.hasOwn(value, key)) fail(`${name}.${key} is required`);
    }
}

function containerIndex(value, name) {
    if (!Number.isSafeInteger(value) || value < 0) {
        fail(`${name} must be a non-negative safe integer`);
    }
    return value;
}

function validateLayerFiles(layerFiles) {
    if (!Array.isArray(layerFiles) || layerFiles.length === 0) {
        fail('layerFiles must contain at least one layer');
    }
    return layerFiles.map((file, index) => asBytes(file, `layerFiles[${index}]`));
}

/** Encode a NOTE root container from standalone LAYER files in display order. */
export function encodeNoteFile({ layerFiles }) {
    const files = validateLayerFiles(layerFiles);
    return encodeContainer({
        chunks: [
            {
                type: CHUNK_TYPE.DESCRIPTOR,
                payload: encodeJsonPayload({
                    layers: files.map((_file, index) => ({ containerIndex: index })),
                }),
            },
            ...files.map((file) => ({ type: CHUNK_TYPE.LAYER, payload: file })),
        ],
    });
}

/** Decode and validate a NOTE root, returning LAYER files in descriptor order. */
export function decodeNoteFile(input) {
    const { chunks } = decodeContainer(input);
    const layerChunks = chunks.slice(1);
    if (layerChunks.some((chunk) => chunk.type !== CHUNK_TYPE.LAYER)) {
        fail('NOTE may only contain LAYER chunks after its descriptor');
    }

    const descriptor = decodeJsonPayload(chunks[0].payload);
    requireFields(descriptor, ['layers'], 'descriptor');
    if (!Array.isArray(descriptor.layers) || descriptor.layers.length === 0) {
        fail('descriptor.layers must contain at least one layer');
    }
    if (descriptor.layers.length !== layerChunks.length) {
        fail('descriptor.layers must map every direct LAYER chunk exactly once');
    }

    const orderedFiles = new Array(layerChunks.length);
    for (const [listIndex, item] of descriptor.layers.entries()) {
        requireFields(item, ['containerIndex'], `descriptor.layers[${listIndex}]`);
        const index = containerIndex(item.containerIndex, `descriptor.layers[${listIndex}].containerIndex`);
        if (index >= layerChunks.length) {
            fail(`descriptor.layers[${listIndex}].containerIndex is out of range`);
        }
        if (orderedFiles[index] !== undefined) {
            fail(`descriptor.layers contains duplicate containerIndex ${index}`);
        }
        orderedFiles[index] = layerChunks[index].payload;
    }
    if (orderedFiles.some((file) => file === undefined)) {
        fail('descriptor.layers must cover every direct LAYER chunk');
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
                throw new RangeError(`Invalid NOTE layer ${listIndex}: ${error.message}`);
            }
        }),
    };
}
