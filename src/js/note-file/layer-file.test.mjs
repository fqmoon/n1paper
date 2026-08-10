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

    test('writes only the known semantic mapping and version fields', () => {
        const descriptor = decodeJsonPayload(decodeContainer(validFile()).chunks[0].payload);
        expect(descriptor.points).toEqual({ chunk: 1, version: 1 });
        expect(descriptor.strokes).toEqual({ chunk: 2, version: 1 });
        expect(descriptor).not.toHaveProperty('chunks');
        expect(descriptor.points).not.toHaveProperty('fields');
        expect(descriptor.strokes).not.toHaveProperty('stride');
    });

    test('ignores unknown fields at every JSON object level', () => {
        const decoded = decodeLayerFile(rewriteDescriptor(validFile(), (json) => {
            json.extra = 'ignored';
            json.view.extra = true;
            json.timeline.extra = true;
            json.points.extra = true;
            json.strokes.extra = true;
            json.chunks = [{ type: 'legacy', preserveIfUnknown: true }];
        }));
        expect(decoded.view).toEqual(view);
        expect(decoded.timeline).toEqual(timeline);
        expect(decoded.pointsData).toEqual(points);
        expect(decoded.strokesData).toEqual(strokes);
    });

    test('imports PNTS and STRK in either physical order using chunk mapping', () => {
        const container = decodeContainer(validFile());
        const descriptor = decodeJsonPayload(container.chunks[0].payload);
        descriptor.points.chunk = 2;
        descriptor.strokes.chunk = 1;
        const reordered = encodeContainer({
            chunks: [
                { type: CHUNK_TYPE.DESCRIPTOR, payload: encodeJsonPayload(descriptor) },
                container.chunks[2],
                container.chunks[1],
            ],
        });
        const decoded = decodeLayerFile(reordered);
        expect(decoded.pointsData).toEqual(points);
        expect(decoded.strokesData).toEqual(strokes);
    });

    test.each([
        ['missing points', (json) => { delete json.points; }],
        ['missing strokes', (json) => { delete json.strokes; }],
        ['missing points chunk', (json) => { delete json.points.chunk; }],
        ['missing strokes version', (json) => { delete json.strokes.version; }],
        ['invalid view', (json) => { json.view.zoom = 100; }],
        ['invalid timeline', (json) => { json.timeline.pos = 3; }],
        ['duplicate chunk', (json) => { json.strokes.chunk = 1; }],
        ['out of range chunk', (json) => { json.points.chunk = 3; }],
        ['type-mismatched chunk', (json) => { json.points.chunk = 2; }],
        ['invalid chunk type', (json) => { json.points.chunk = '1'; }],
        ['invalid version type', (json) => { json.points.version = '1'; }],
        ['zero version', (json) => { json.points.version = 0; }],
    ])('rejects %s', (_name, mutate) => {
        expect(() => decodeLayerFile(rewriteDescriptor(validFile(), mutate))).toThrow(/Invalid layer file/);
    });

    test.each([
        ['points', (json) => { json.points.version = 2; }],
        ['strokes', (json) => { json.strokes.version = 2; }],
    ])('rejects unsupported %s version as incompatible', (_name, mutate) => {
        expect(() => decodeLayerFile(rewriteDescriptor(validFile(), mutate))).toThrow(/Incompatible layer file/);
    });

    test('rejects a legacy chunks-only descriptor', () => {
        const legacy = rewriteDescriptor(validFile(), (json) => {
            delete json.points;
            delete json.strokes;
            json.chunks = [];
        });
        expect(() => decodeLayerFile(legacy)).toThrow(/required/);
    });

    test('rejects extra, missing, and duplicate physical chunks', () => {
        const container = decodeContainer(validFile());
        const extra = encodeContainer({ chunks: [...container.chunks, { type: CHUNK_TYPE.LAYER, payload: new Uint8Array() }] });
        const duplicate = encodeContainer({
            chunks: [container.chunks[0], container.chunks[1], container.chunks[1]],
        });
        expect(() => decodeLayerFile(extra)).toThrow(/chunks/);
        expect(() => decodeLayerFile(duplicate)).toThrow(/chunk/);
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
