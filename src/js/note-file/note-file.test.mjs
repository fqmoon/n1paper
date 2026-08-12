// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { describe, expect, test } from 'vitest';
import { decodeContainer, decodeJsonPayload, encodeContainer, encodeJsonPayload } from './container.js';
import { encodeLayerFile } from './layer-file.js';
import { decodeNoteFile, encodeNoteFile } from './note-file.js';

const emptyLayer = (left) => encodeLayerFile({
    view: { left, top: left + 1, zoom: 1.5 },
    timeline: { pos: 0, end: 0 },
    pointsData: new Uint8Array(),
    strokesData: new Uint8Array(),
});

function rewriteDescriptor(input, mutate, payloads = undefined) {
    const container = decodeContainer(input);
    const descriptor = decodeJsonPayload(container.payloads[0]);
    mutate(descriptor);
    return encodeContainer({ payloads: [encodeJsonPayload(descriptor), ...(payloads ?? container.payloads.slice(1))] });
}

describe('NOTE root file', () => {
    test('round-trips layers in descriptor order and physical payload order', () => {
        const first = emptyLayer(1);
        const second = emptyLayer(2);
        const encoded = encodeNoteFile({ layerFiles: [first, second] });

        expect(decodeNoteFile(encoded).layerFiles).toEqual([first, second]);

        const reordered = rewriteDescriptor(encoded, (descriptor) => {
            descriptor.layers = [{ containerIndex: 2 }, { containerIndex: 1 }];
        }, [second, first]);
        expect(decodeNoteFile(reordered).layerFiles).toEqual([first, second]);
    });

    test.each([
        ['missing layer mapping', (descriptor) => { descriptor.layers.pop(); }],
        ['duplicate layer mapping', (descriptor) => { descriptor.layers = [{ containerIndex: 1 }, { containerIndex: 1 }]; }],
        ['descriptor layer mapping', (descriptor) => { descriptor.layers[0].containerIndex = 0; }],
        ['out-of-range layer mapping', (descriptor) => { descriptor.layers[0].containerIndex = 3; }],
    ])('rejects %s', (_name, mutate) => {
        const input = encodeNoteFile({ layerFiles: [emptyLayer(1), emptyLayer(2)] });
        expect(() => decodeNoteFile(rewriteDescriptor(input, mutate))).toThrow(/note file/i);
    });

    test('rejects unmapped payloads and malformed nested layers without type metadata', () => {
        const valid = encodeNoteFile({ layerFiles: [emptyLayer(1), emptyLayer(2)] });
        const container = decodeContainer(valid);
        const withExtraPayload = encodeContainer({ payloads: [container.payloads[0], new Uint8Array(), ...container.payloads.slice(1)] });
        expect(() => decodeNoteFile(withExtraPayload)).toThrow(/map every direct child payload/i);

        const malformed = encodeContainer({
            payloads: [container.payloads[0], new Uint8Array([1, 2, 3]), container.payloads[2]],
        });
        expect(() => decodeNoteFile(malformed)).toThrow(/Invalid NOTE layer/);
    });
});
