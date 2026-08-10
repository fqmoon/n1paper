// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { describe, expect, test } from 'vitest';
import {
    CHUNK_TYPE,
    decodeContainer,
    decodeJsonPayload,
    encodeContainer,
    encodeJsonPayload,
} from './container.js';
import { encodeLayerFile } from './layer-file.js';
import { decodeNoteFile, encodeNoteFile } from './note-file.js';

const emptyLayer = (left) => encodeLayerFile({
    view: { left, top: left + 1, zoom: 1.5 },
    timeline: { pos: 0, end: 0 },
    pointsData: new Uint8Array(),
    strokesData: new Uint8Array(),
});

function rewriteDescriptor(input, mutate) {
    const container = decodeContainer(input);
    const descriptor = decodeJsonPayload(container.chunks[0].payload);
    mutate(descriptor);
    return encodeContainer({
        chunks: [
            { type: CHUNK_TYPE.DESCRIPTOR, payload: encodeJsonPayload(descriptor) },
            ...container.chunks.slice(1),
        ],
    });
}

describe('NOTE root file', () => {
    test('round-trips layers in descriptor order', () => {
        const first = emptyLayer(1);
        const second = emptyLayer(2);
        const encoded = encodeNoteFile({ layerFiles: [first, second] });

        expect(decodeNoteFile(encoded).layerFiles).toEqual([first, second]);

        const reordered = rewriteDescriptor(encoded, (descriptor) => {
            descriptor.layers = [{ containerIndex: 1 }, { containerIndex: 0 }];
        });
        expect(decodeNoteFile(reordered).layerFiles).toEqual([second, first]);
    });

    test.each([
        ['missing layer mapping', (descriptor) => { descriptor.layers.pop(); }],
        ['duplicate layer mapping', (descriptor) => {
            descriptor.layers = [{ containerIndex: 0 }, { containerIndex: 0 }];
        }],
        ['out-of-range layer mapping', (descriptor) => {
            descriptor.layers[0].containerIndex = 2;
        }],
    ])('rejects %s', (_name, mutate) => {
        const input = encodeNoteFile({ layerFiles: [emptyLayer(1), emptyLayer(2)] });
        expect(() => decodeNoteFile(rewriteDescriptor(input, mutate))).toThrow(/note file/i);
    });

    test('rejects non-LAYER root chunks and malformed nested layers', () => {
        const valid = encodeNoteFile({ layerFiles: [emptyLayer(1), emptyLayer(2)] });
        const container = decodeContainer(valid);
        const withUnknownChunk = encodeContainer({
            chunks: [container.chunks[0], { type: CHUNK_TYPE.POINTS, payload: new Uint8Array() }, ...container.chunks.slice(1)],
        });
        expect(() => decodeNoteFile(withUnknownChunk)).toThrow(/only contain LAYER/i);

        const malformed = encodeContainer({
            chunks: [
                container.chunks[0],
                { type: CHUNK_TYPE.LAYER, payload: new Uint8Array([1, 2, 3]) },
                container.chunks[2],
            ],
        });
        expect(() => decodeNoteFile(malformed)).toThrow(/Invalid NOTE layer/);
    });
});

