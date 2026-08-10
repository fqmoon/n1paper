// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import {
    CHUNK_TYPE,
    decodeContainer,
    decodeJsonPayload,
    encodeContainer,
    encodeJsonPayload,
} from './container.js';

const POINTS_STRIDE = 40;
const STROKES_STRIDE = 16;
const POINTS_VERSION = 1;
const STROKES_VERSION = 1;

function fail(message) {
    throw new RangeError(`Invalid layer file: ${message}`);
}

function incompatible(message) {
    throw new RangeError(`Incompatible layer file: ${message}`);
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

function nonNegativeSafeInteger(value, name) {
    if (!Number.isSafeInteger(value) || value < 0) fail(`${name} must be a non-negative safe integer`);
    return value;
}

function u32(value, name) {
    nonNegativeSafeInteger(value, name);
    if (value > 0xffffffff) fail(`${name} must be a u32`);
    return value;
}

function positiveU32(value, name) {
    const result = u32(value, name);
    if (result === 0) fail(`${name} must be a positive u32`);
    return result;
}

function validateView(view) {
    requireFields(view, ['left', 'top', 'zoom'], 'view');
    for (const key of ['left', 'top', 'zoom']) {
        if (!Number.isFinite(view[key])) fail(`view.${key} must be finite`);
    }
    if (view.zoom <= 0.01 || view.zoom >= 100) fail('view.zoom is outside the supported range');
    return { left: view.left, top: view.top, zoom: view.zoom };
}

function validateTimeline(timeline) {
    requireFields(timeline, ['pos', 'end'], 'timeline');
    const pos = u32(timeline.pos, 'timeline.pos');
    const end = u32(timeline.end, 'timeline.end');
    if (pos > end) fail('timeline.pos must not exceed timeline.end');
    return { pos, end };
}

function validateDataDescriptor(value, name, supportedVersion) {
    requireFields(value, ['chunk', 'version'], name);
    const chunk = nonNegativeSafeInteger(value.chunk, `${name}.chunk`);
    const version = positiveU32(value.version, `${name}.version`);
    if (version > supportedVersion) {
        incompatible(`${name}.version ${version} exceeds supported version ${supportedVersion}`);
    }
    return { chunk, version };
}

function resolvePayload(chunks, descriptor, expectedType, name) {
    if (descriptor.chunk >= chunks.length) fail(`${name}.chunk is out of range`);
    const chunk = chunks[descriptor.chunk];
    if (chunk.type !== expectedType) fail(`${name}.chunk does not point to ${expectedType}`);
    return chunk.payload;
}

/** Encode the standalone JSON + PNTS + STRK LAYER container. */
export function encodeLayerFile({ view, timeline, pointsData, strokesData }) {
    const points = asBytes(pointsData, 'pointsData');
    const strokes = asBytes(strokesData, 'strokesData');
    const normalizedView = validateView(view);
    const normalizedTimeline = validateTimeline(timeline);
    return encodeContainer({
        chunks: [
            {
                type: CHUNK_TYPE.DESCRIPTOR,
                payload: encodeJsonPayload({
                    view: normalizedView,
                    timeline: normalizedTimeline,
                    points: { chunk: 1, version: POINTS_VERSION },
                    strokes: { chunk: 2, version: STROKES_VERSION },
                }),
            },
            { type: CHUNK_TYPE.POINTS, payload: points },
            { type: CHUNK_TYPE.STROKES, payload: strokes },
        ],
    });
}

/** Decode and validate a standalone LAYER container. */
export function decodeLayerFile(input) {
    const { chunks } = decodeContainer(input);
    if (chunks.length !== 3 || chunks[0].type !== CHUNK_TYPE.DESCRIPTOR) {
        fail('LAYER must contain exactly JSON, PNTS, and STRK chunks');
    }
    const dataTypes = chunks.slice(1).map((chunk) => chunk.type);
    if (dataTypes.sort((a, b) => a - b).join(',')
        !== [CHUNK_TYPE.POINTS, CHUNK_TYPE.STROKES].sort((a, b) => a - b).join(',')) {
        fail('LAYER must contain exactly one PNTS and one STRK chunk');
    }

    const json = decodeJsonPayload(chunks[0].payload);
    requireFields(json, ['view', 'timeline', 'points', 'strokes'], 'descriptor');
    const view = validateView(json.view);
    const timeline = validateTimeline(json.timeline);
    const points = validateDataDescriptor(json.points, 'points', POINTS_VERSION);
    const strokes = validateDataDescriptor(json.strokes, 'strokes', STROKES_VERSION);
    if (points.chunk === strokes.chunk) fail('points.chunk and strokes.chunk must differ');

    const pointsPayload = resolvePayload(chunks, points, CHUNK_TYPE.POINTS, 'points');
    const strokesPayload = resolvePayload(chunks, strokes, CHUNK_TYPE.STROKES, 'strokes');
    return {
        view,
        timeline,
        pointsData: pointsPayload.slice(),
        strokesData: strokesPayload.slice(),
    };
}

export const LAYER_FILE_LAYOUT = Object.freeze({
    pointsStride: POINTS_STRIDE,
    strokesStride: STROKES_STRIDE,
});
