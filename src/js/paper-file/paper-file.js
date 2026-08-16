// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import {
    decodeContainer,
    decodeJsonPayload,
    encodeContainer,
    encodeJsonPayload,
} from './container.js';
import { decodeLayerFile } from './layer-file.js';

function fail(message) {
    throw new RangeError(`Invalid paper file: ${message}`);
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

/** Encode a PAPER root container from standalone LAYER files in display order. */
export function encodePaperFile({ layerFiles }) {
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
export function decodePaperFile(input) {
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
                throw new RangeError(`Invalid PAPER layer ${listIndex}: ${error.message}`);
            }
        }),
    };
}
