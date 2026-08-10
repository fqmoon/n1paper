// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { describe, expect, test } from 'vitest';
import { CHUNK_TYPE, decodeContainer, decodeJsonPayload, encodeContainer, encodeJsonPayload } from './container.js';
import { decodeLayerFile, encodeLayerFile } from './layer-file.js';

const view = { left: 1.25, top: -2.5, zoom: 1.5 };
const timeline = { pos: 1, end: 2 };
const points = new Uint8Array(40).fill(3);
const strokes = new Uint8Array(32).fill(4);

function validFile() {
    return encodeLayerFile({ view, timeline, pointsData: points, strokesData: strokes });
}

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

describe('standalone layer file', () => {
    test('round-trips view, timeline, and independent data copies', () => {
        const encoded = validFile();
        const decoded = decodeLayerFile(encoded);
        expect(decoded.view).toEqual(view);
        expect(decoded.timeline).toEqual(timeline);
        expect(decoded.pointsData).toEqual(points);
        expect(decoded.strokesData).toEqual(strokes);
        encoded.fill(0);
        expect(decoded.pointsData).toEqual(points);
    });

    test('writes the required fixed data descriptors', () => {
        const descriptor = decodeJsonPayload(decodeContainer(validFile()).chunks[0].payload);
        expect(descriptor.chunks.map((chunk) => chunk.type)).toEqual(['PNTS', 'STRK']);
        expect(descriptor.chunks[0]).toMatchObject({ offset: 0, byteLength: 40, count: 1, stride: 40 });
        expect(descriptor.chunks[1]).toMatchObject({ offset: 0, byteLength: 32, count: 2, stride: 16 });
        expect(descriptor.chunks[0].fields).toHaveLength(9);
        expect(descriptor.chunks[1].fields).toHaveLength(4);
    });

    test.each([
        ['invalid view', (json) => { json.view.zoom = 100; }],
        ['invalid timeline', (json) => { json.timeline.pos = 3; }],
        ['invalid offset', (json) => { json.chunks[0].offset = 1; }],
        ['invalid byte length', (json) => { json.chunks[0].byteLength = 0; }],
        ['invalid count', (json) => { json.chunks[0].count = Number.MAX_SAFE_INTEGER; }],
        ['invalid stride', (json) => { json.chunks[1].stride = 15; }],
        ['invalid field', (json) => { json.chunks[0].fields[0].name = 'bad'; }],
        ['reordered fields', (json) => { [json.chunks[0].fields[0], json.chunks[0].fields[1]] = [json.chunks[0].fields[1], json.chunks[0].fields[0]]; }],
    ])('rejects %s descriptor data', (_name, mutate) => {
        expect(() => decodeLayerFile(rewriteDescriptor(validFile(), mutate))).toThrow(/Invalid layer file/);
    });

    test('rejects extra, missing, and reordered physical chunks', () => {
        const container = decodeContainer(validFile());
        const extra = encodeContainer({ chunks: [...container.chunks, { type: CHUNK_TYPE.LAYER, payload: new Uint8Array() }] });
        const reordered = encodeContainer({ chunks: [container.chunks[0], container.chunks[2], container.chunks[1]] });
        expect(() => decodeLayerFile(extra)).toThrow(/chunks/);
        expect(() => decodeLayerFile(reordered)).toThrow(/chunks/);
    });

    test('rejects malformed UTF-8 descriptor data', () => {
        const encoded = encodeContainer({
            chunks: [
                { type: CHUNK_TYPE.DESCRIPTOR, payload: new Uint8Array([0xc3, 0x28]) },
                { type: CHUNK_TYPE.POINTS, payload: new Uint8Array() },
                { type: CHUNK_TYPE.STROKES, payload: new Uint8Array() },
            ],
        });
        expect(() => decodeLayerFile(encoded)).toThrow();
    });
});
