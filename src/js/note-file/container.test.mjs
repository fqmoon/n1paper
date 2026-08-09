// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { describe, expect, test } from 'vitest';
import {
    CHUNK_TYPE,
    CONTAINER_MAGIC,
    decodeContainer,
    decodeJsonPayload,
    encodeContainer,
    encodeJsonPayload,
} from './container.js';

const bytes = (...values) => new Uint8Array(values);

describe('note-file container', () => {
    test('writes the fixed FQWWNOTE header and type-first chunk prefix', () => {
        const encoded = encodeContainer({
            chunks: [{ type: CHUNK_TYPE.DESCRIPTOR, payload: bytes(1, 2, 3) }],
        });
        const view = new DataView(encoded.buffer);

        expect(view.getBigUint64(0, true)).toBe(CONTAINER_MAGIC);
        expect(view.getUint16(8, true)).toBe(0);
        expect(view.getUint16(10, true)).toBe(1);
        expect(view.getBigUint64(12, true)).toBe(BigInt(encoded.byteLength));
        expect(view.getUint32(20, true)).toBe(CHUNK_TYPE.DESCRIPTOR);
        expect(view.getBigUint64(24, true)).toBe(3n);
    });

    test('round-trips a descriptor, PNTS, STRK and nested LAYER container', () => {
        const json = encodeJsonPayload({
            view: { left: 1, top: 2, zoom: 1 },
            timeline: { pos: 0, end: 0 },
            chunks: [
                { type: 'PNTS', offset: 0, byteLength: 3, count: 0, stride: 40 },
                { type: 'STRK', offset: 0, byteLength: 3, count: 0, stride: 16 },
            ],
        });
        const nestedLayer = encodeContainer({
            chunks: [{
                type: CHUNK_TYPE.DESCRIPTOR,
                payload: encodeJsonPayload({ timeline: { pos: 0, end: 0 } }),
            }],
        });
        const encoded = encodeContainer({
            chunks: [
                { type: CHUNK_TYPE.DESCRIPTOR, payload: json },
                { type: CHUNK_TYPE.POINTS, payload: bytes(1, 2, 3) },
                { type: CHUNK_TYPE.STROKES, payload: bytes(4, 5, 6) },
                { type: CHUNK_TYPE.LAYER, payload: nestedLayer },
            ],
        });

        const decoded = decodeContainer(encoded);
        expect(decoded.version).toEqual({ major: 0, minor: 1 });
        expect(decodeJsonPayload(decoded.chunks[0].payload).view).toEqual({ left: 1, top: 2, zoom: 1 });
        expect(decodeJsonPayload(decoded.chunks[0].payload).timeline).toEqual({ pos: 0, end: 0 });
        expect(decoded.chunks[1].payload).toEqual(bytes(1, 2, 3));
        expect(decoded.chunks[2].payload).toEqual(bytes(4, 5, 6));
        expect(decodeContainer(decoded.chunks[3].payload).chunks).toHaveLength(1);
    });

    test('round-trips an empty descriptor payload', () => {
        const encoded = encodeContainer({
            chunks: [{
                type: CHUNK_TYPE.DESCRIPTOR,
                payload: new Uint8Array(),
            }],
        });

        const decoded = decodeContainer(encoded);
        expect(decoded.chunks[0].payload).toEqual(new Uint8Array());
    });

    test.each([
        ['wrong magic', (data) => new DataView(data.buffer).setBigUint64(0, 0n, true), /magic/],
        ['unsupported version', (data) => new DataView(data.buffer).setUint16(8, 2, true), /version/],
        ['wrong total length', (data) => new DataView(data.buffer).setBigUint64(12, 999n, true), /total length/],
        ['payload out of bounds', (data) => new DataView(data.buffer).setBigUint64(24, 100n, true), /payload exceeds/],
        ['missing descriptor', (data) => new DataView(data.buffer).setUint32(20, CHUNK_TYPE.POINTS, true), /descriptor/],
    ])('rejects %s', (_name, mutate, error) => {
        const encoded = encodeContainer({
            chunks: [{ type: CHUNK_TYPE.DESCRIPTOR, payload: bytes(1) }],
        });
        mutate(encoded);
        expect(() => decodeContainer(encoded)).toThrow(error);
    });
});
