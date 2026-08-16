// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { describe, expect, test } from 'vitest';
import {
    CONTAINER_MAGIC,
    decodeContainer,
    decodeJsonPayload,
    encodeContainer,
    encodeJsonPayload,
} from './container.js';

const bytes = (...values) => new Uint8Array(values);
const descriptor = () => encodeJsonPayload({ kind: 'test' });

describe('paper-file container', () => {
    test('writes the fixed -1paper\\0 header and length-only payload prefix', () => {
        const encoded = encodeContainer({ payloads: [descriptor(), bytes(1, 2, 3)] });
        const view = new DataView(encoded.buffer);

        expect(view.getBigUint64(0, true)).toBe(CONTAINER_MAGIC);
        expect(encoded.slice(0, 8)).toEqual(bytes(0x2d, 0x31, 0x70, 0x61, 0x70, 0x65, 0x72, 0));
        expect(view.getUint16(8, true)).toBe(0);
        expect(view.getUint16(10, true)).toBe(1);
        expect(view.getBigUint64(12, true)).toBe(BigInt(encoded.byteLength));
        expect(view.getBigUint64(20, true)).toBe(BigInt(descriptor().byteLength));
        expect(encoded.slice(28, 28 + descriptor().byteLength)).toEqual(descriptor());
    });

    test('round-trips descriptor and opaque payloads without type metadata', () => {
        const nestedLayer = encodeContainer({ payloads: [descriptor()] });
        const encoded = encodeContainer({
            payloads: [
                encodeJsonPayload({ view: { left: 1, top: 2, zoom: 1 } }),
                bytes(1, 2, 3),
                bytes(4, 5, 6),
                nestedLayer,
            ],
        });

        const decoded = decodeContainer(encoded);
        expect(decoded.version).toEqual({ major: 0, minor: 1 });
        expect(decodeJsonPayload(decoded.payloads[0]).view).toEqual({ left: 1, top: 2, zoom: 1 });
        expect(decoded.payloads[1]).toEqual(bytes(1, 2, 3));
        expect(decoded.payloads[2]).toEqual(bytes(4, 5, 6));
        expect(decodeContainer(decoded.payloads[3]).payloads).toHaveLength(1);
    });

    test.each([
        ['wrong magic', (data) => new DataView(data.buffer).setBigUint64(0, 0n, true), /magic/],
        ['legacy magic', (data) => data.set(bytes(0x46, 0x51, 0x57, 0x57, 0x4e, 0x4f, 0x54, 0x45)), /magic/],
        ['unsupported version', (data) => new DataView(data.buffer).setUint16(8, 2, true), /version/],
        ['wrong total length', (data) => new DataView(data.buffer).setBigUint64(12, 999n, true), /total length/],
        ['payload out of bounds', (data) => new DataView(data.buffer).setBigUint64(20, 100n, true), /payload exceeds/],
        ['invalid JSON descriptor', (data) => data[28] = 0xff, /descriptor payload/],
    ])('rejects %s', (_name, mutate, error) => {
        const encoded = encodeContainer({ payloads: [descriptor()] });
        mutate(encoded);
        expect(() => decodeContainer(encoded)).toThrow(error);
    });

    test('rejects the unpublished legacy type-prefixed layout', () => {
        const legacy = new Uint8Array(34);
        const view = new DataView(legacy.buffer);
        view.setBigUint64(0, CONTAINER_MAGIC, true);
        view.setUint16(8, 0, true);
        view.setUint16(10, 1, true);
        view.setBigUint64(12, 34n, true);
        view.setUint32(20, 0x4e4f534a, true); // Legacy "JSON" FourCC.
        view.setBigUint64(24, 2n, true);
        legacy.set(encodeJsonPayload({}), 32);

        expect(() => decodeContainer(legacy)).toThrow(/payload exceeds/);
    });
});
