// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/** Binary container primitives for PAPER and standalone LAYER files. */

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { fatal: true });

export const CONTAINER_VERSION = Object.freeze({ major: 0, minor: 1 });
export const CONTAINER_HEADER_LENGTH = 20;
export const CHUNK_PREFIX_LENGTH = 8;
export const MAX_CONTAINER_LENGTH = 64 * 1024 * 1024;
export const MAX_CHUNK_COUNT = 4096;

function eightCC(text) {
    if (text.length !== 8) {
        throw new TypeError('EightCC must contain exactly eight characters');
    }

    return [...text].reduce(
        (value, character, index) => value | (BigInt(character.charCodeAt(0)) << BigInt(index * 8)),
        0n,
    );
}

export const CONTAINER_MAGIC = eightCC('-1paper\0');

function fail(message) {
    throw new RangeError(`Invalid paper container: ${message}`);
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
 * Encode a container. Payload 0 is reserved for the JSON descriptor; its
 * schema is owned by the PAPER or LAYER codec.
 */
export function encodeContainer({ payloads, version = CONTAINER_VERSION }) {
    validateVersion(version);
    if (!Array.isArray(payloads) || payloads.length === 0 || payloads.length > MAX_CHUNK_COUNT) {
        fail('container must contain between one and maximum payloads');
    }
    const encodedPayloads = payloads.map((payload, index) => asBytes(payload, `payloads[${index}]`));

    const totalLength = encodedPayloads.reduce(
        (length, payload) => length + CHUNK_PREFIX_LENGTH + payload.byteLength,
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
    for (const payload of encodedPayloads) {
        view.setBigUint64(offset, BigInt(payload.byteLength), true);
        result.set(payload, offset + CHUNK_PREFIX_LENGTH);
        offset += CHUNK_PREFIX_LENGTH + payload.byteLength;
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

    const payloads = [];
    let offset = CONTAINER_HEADER_LENGTH;
    while (offset < totalLength) {
        if (payloads.length === MAX_CHUNK_COUNT) {
            fail('too many payloads');
        }
        if (totalLength - offset < CHUNK_PREFIX_LENGTH) {
            fail('payload length prefix is truncated');
        }
        const payloadLength = checkedLength(view.getBigUint64(offset, true), 'payload length');
        const payloadOffset = offset + CHUNK_PREFIX_LENGTH;
        if (payloadLength > totalLength - payloadOffset) {
            fail('payload exceeds container boundary');
        }

        payloads.push(bytes.slice(payloadOffset, payloadOffset + payloadLength));
        offset = payloadOffset + payloadLength;
    }
    if (payloads.length === 0) {
        fail('container must contain a descriptor payload');
    }
    try {
        decodeJsonPayload(payloads[0]);
    } catch (error) {
        fail(`descriptor payload must be valid JSON: ${error.message}`);
    }
    return { version, payloads };
}

export function encodeJsonPayload(value) {
    return textEncoder.encode(JSON.stringify(value));
}

export function decodeJsonPayload(payload) {
    return JSON.parse(textDecoder.decode(asBytes(payload, 'JSON payload')));
}
