// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/** Binary container primitives for NOTE and standalone LAYER files. */

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { fatal: true });

export const CONTAINER_VERSION = Object.freeze({ major: 0, minor: 1 });
export const CONTAINER_HEADER_LENGTH = 20;
export const CHUNK_PREFIX_LENGTH = 12;
export const MAX_CONTAINER_LENGTH = 64 * 1024 * 1024;
export const MAX_CHUNK_COUNT = 4096;

function fourCC(text) {
    if (text.length !== 4) {
        throw new TypeError('FourCC must contain exactly four characters');
    }

    return text.charCodeAt(0)
        | (text.charCodeAt(1) << 8)
        | (text.charCodeAt(2) << 16)
        | (text.charCodeAt(3) << 24);
}

export const CHUNK_TYPE = Object.freeze({
    DESCRIPTOR: fourCC('JSON'),
    POINTS: fourCC('PNTS'),
    STROKES: fourCC('STRK'),
    LAYER: fourCC('LAYR'),
});

function eightCC(text) {
    if (text.length !== 8) {
        throw new TypeError('EightCC must contain exactly eight characters');
    }

    return [...text].reduce(
        (value, character, index) => value | (BigInt(character.charCodeAt(0)) << BigInt(index * 8)),
        0n,
    );
}

export const CONTAINER_MAGIC = eightCC('FQWWNOTE');

function fail(message) {
    throw new RangeError(`Invalid note container: ${message}`);
}

function asBytes(value, name) {
    if (value instanceof Uint8Array) {
        return value;
    }
    if (value instanceof ArrayBuffer) {
        return new Uint8Array(value);
    }
    fail(`${name} must be Uint8Array or ArrayBuffer`);
}

function checkedLength(value, name) {
    if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
        fail(`${name} exceeds JavaScript safe integer range`);
    }
    return Number(value);
}

function validateVersion(version) {
    if (version === null || typeof version !== 'object'
        || !Number.isInteger(version.major) || !Number.isInteger(version.minor)
        || version.major < 0 || version.major > 0xffff
        || version.minor < 0 || version.minor > 0xffff) {
        fail('container version must contain u16 major and minor values');
    }
    if (version.major !== CONTAINER_VERSION.major || version.minor !== CONTAINER_VERSION.minor) {
        fail(`unsupported container version ${version.major}.${version.minor}`);
    }
}

/**
 * Encode a container. The descriptor is required to be the first chunk; this
 * module deliberately treats its JSON payload as opaque bytes.
 */
export function encodeContainer({ chunks, version = CONTAINER_VERSION }) {
    validateVersion(version);
    if (!Array.isArray(chunks) || chunks.length === 0 || chunks.length > MAX_CHUNK_COUNT) {
        fail('container must contain between one and maximum chunks');
    }
    if (chunks[0].type !== CHUNK_TYPE.DESCRIPTOR) {
        fail('first chunk must be the descriptor');
    }

    const encodedChunks = chunks.map((chunk) => {
        if (!Number.isInteger(chunk.type) || chunk.type < 0 || chunk.type > 0xffffffff) {
            fail('chunk type must be a u32');
        }
        const payload = asBytes(chunk.payload, 'chunk payload');
        return { type: chunk.type, payload };
    });

    const totalLength = encodedChunks.reduce(
        (length, chunk) => length + CHUNK_PREFIX_LENGTH + chunk.payload.byteLength,
        CONTAINER_HEADER_LENGTH,
    );
    if (totalLength > MAX_CONTAINER_LENGTH) {
        fail('container exceeds maximum length');
    }

    const result = new Uint8Array(totalLength);
    const view = new DataView(result.buffer);
    view.setBigUint64(0, CONTAINER_MAGIC, true);
    view.setUint16(8, version.major, true);
    view.setUint16(10, version.minor, true);
    view.setBigUint64(12, BigInt(totalLength), true);
    let offset = CONTAINER_HEADER_LENGTH;
    for (const chunk of encodedChunks) {
        view.setUint32(offset, chunk.type, true);
        view.setBigUint64(offset + 4, BigInt(chunk.payload.byteLength), true);
        result.set(chunk.payload, offset + CHUNK_PREFIX_LENGTH);
        offset += CHUNK_PREFIX_LENGTH + chunk.payload.byteLength;
    }
    return result;
}

/** Parse and bounds-check a container without interpreting payload semantics. */
export function decodeContainer(input) {
    const bytes = asBytes(input, 'container');
    if (bytes.byteLength < CONTAINER_HEADER_LENGTH) {
        fail('container header is truncated');
    }
    if (bytes.byteLength > MAX_CONTAINER_LENGTH) {
        fail('container exceeds maximum length');
    }

    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (view.getBigUint64(0, true) !== CONTAINER_MAGIC) {
        fail('unexpected container magic');
    }
    const version = { major: view.getUint16(8, true), minor: view.getUint16(10, true) };
    validateVersion(version);
    const totalLength = checkedLength(view.getBigUint64(12, true), 'total length');
    if (totalLength !== bytes.byteLength) {
        fail('total length does not match input length');
    }

    const chunks = [];
    let offset = CONTAINER_HEADER_LENGTH;
    while (offset < totalLength) {
        if (chunks.length === MAX_CHUNK_COUNT) {
            fail('too many chunks');
        }
        if (totalLength - offset < CHUNK_PREFIX_LENGTH) {
            fail('chunk prefix is truncated');
        }
        const type = view.getUint32(offset, true);
        const payloadLength = checkedLength(view.getBigUint64(offset + 4, true), 'payload length');
        const payloadOffset = offset + CHUNK_PREFIX_LENGTH;
        if (payloadLength > totalLength - payloadOffset) {
            fail('chunk payload exceeds container boundary');
        }

        chunks.push({
            type,
            payload: bytes.slice(payloadOffset, payloadOffset + payloadLength),
        });
        offset = payloadOffset + payloadLength;
    }
    if (chunks.length === 0 || chunks[0].type !== CHUNK_TYPE.DESCRIPTOR) {
        fail('first chunk must be the descriptor');
    }
    return { version, chunks };
}

export function encodeJsonPayload(value) {
    return textEncoder.encode(JSON.stringify(value));
}

export function decodeJsonPayload(payload) {
    return JSON.parse(textDecoder.decode(asBytes(payload, 'JSON payload')));
}
