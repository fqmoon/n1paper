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

const POINTS_FIELDS = Object.freeze([
    { name: 'x', type: 'f32', offset: 0 },
    { name: 'y', type: 'f32', offset: 4 },
    { name: 'z', type: 'f32', offset: 8 },
    { name: 'width', type: 'f32', offset: 12 },
    { name: 'color', type: 'u32', offset: 16 },
    { name: 'pressure', type: 'f32', offset: 20 },
    { name: 'tilt', type: 'f32', offset: 24 },
    { name: 'ori', type: 'f32', offset: 28 },
    { name: 'time', type: 'u64', offset: 32 },
]);

const STROKES_FIELDS = Object.freeze([
    { name: 'point_idx', type: 'u32', offset: 0 },
    { name: 'point_count', type: 'u32', offset: 4 },
    { name: 'created_at', type: 'u32', offset: 8 },
    { name: 'erased_at', type: 'u32', offset: 12 },
]);

function fail(message) {
    throw new RangeError(`Invalid layer file: ${message}`);
}

function asBytes(value, name) {
    if (value instanceof Uint8Array) return value;
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    fail(`${name} must be Uint8Array or ArrayBuffer`);
}

function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasExactlyKeys(value, keys, name) {
    if (!isPlainObject(value)) fail(`${name} must be an object`);
    const actual = Object.keys(value);
    if (actual.length !== keys.length || keys.some((key) => !Object.hasOwn(value, key))) {
        fail(`${name} has unexpected properties`);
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

function validateView(view) {
    hasExactlyKeys(view, ['left', 'top', 'zoom'], 'view');
    for (const key of ['left', 'top', 'zoom']) {
        if (!Number.isFinite(view[key])) fail(`view.${key} must be finite`);
    }
    if (view.zoom <= 0.01 || view.zoom >= 100) fail('view.zoom is outside the supported range');
    return { left: view.left, top: view.top, zoom: view.zoom };
}

function validateTimeline(timeline) {
    hasExactlyKeys(timeline, ['pos', 'end'], 'timeline');
    const pos = u32(timeline.pos, 'timeline.pos');
    const end = u32(timeline.end, 'timeline.end');
    if (pos > end) fail('timeline.pos must not exceed timeline.end');
    return { pos, end };
}

function sameField(actual, expected, chunkType, index) {
    hasExactlyKeys(actual, ['name', 'type', 'offset'], `${chunkType}.fields[${index}]`);
    if (actual.name !== expected.name || actual.type !== expected.type || actual.offset !== expected.offset) {
        fail(`${chunkType}.fields does not match the fixed layout`);
    }
}

function descriptor(type, payload) {
    const stride = type === 'PNTS' ? POINTS_STRIDE : STROKES_STRIDE;
    const fields = type === 'PNTS' ? POINTS_FIELDS : STROKES_FIELDS;
    if (payload.byteLength % stride !== 0) fail(`${type} payload is not stride-aligned`);
    return {
        type,
        offset: 0,
        byteLength: payload.byteLength,
        count: payload.byteLength / stride,
        stride,
        fields: fields.map((field) => ({ ...field })),
    };
}

function validateDescriptor(value, expectedType, payload) {
    hasExactlyKeys(value, ['type', 'offset', 'byteLength', 'count', 'stride', 'fields'], `${expectedType} descriptor`);
    if (value.type !== expectedType) fail(`expected ${expectedType} descriptor`);
    const offset = nonNegativeSafeInteger(value.offset, `${expectedType}.offset`);
    const byteLength = nonNegativeSafeInteger(value.byteLength, `${expectedType}.byteLength`);
    const count = nonNegativeSafeInteger(value.count, `${expectedType}.count`);
    const stride = nonNegativeSafeInteger(value.stride, `${expectedType}.stride`);
    const expectedStride = expectedType === 'PNTS' ? POINTS_STRIDE : STROKES_STRIDE;
    const fields = expectedType === 'PNTS' ? POINTS_FIELDS : STROKES_FIELDS;
    if (count > Math.floor(Number.MAX_SAFE_INTEGER / stride)) fail(`${expectedType}.count * stride overflows`);
    if (offset !== 0 || stride !== expectedStride || byteLength !== count * stride) {
        fail(`${expectedType} descriptor has an invalid data view`);
    }
    if (byteLength !== payload.byteLength) fail(`${expectedType} descriptor length does not match payload`);
    if (!Array.isArray(value.fields) || value.fields.length !== fields.length) fail(`${expectedType}.fields has an invalid length`);
    value.fields.forEach((field, index) => sameField(field, fields[index], expectedType, index));
}

/** Encode the standalone JSON + PNTS + STRK LAYER container. */
export function encodeLayerFile({ view, timeline, pointsData, strokesData }) {
    const points = asBytes(pointsData, 'pointsData');
    const strokes = asBytes(strokesData, 'strokesData');
    const normalizedView = validateView(view);
    const normalizedTimeline = validateTimeline(timeline);
    const pointsDescriptor = descriptor('PNTS', points);
    const strokesDescriptor = descriptor('STRK', strokes);
    return encodeContainer({
        chunks: [
            {
                type: CHUNK_TYPE.DESCRIPTOR,
                payload: encodeJsonPayload({
                    view: normalizedView,
                    timeline: normalizedTimeline,
                    chunks: [pointsDescriptor, strokesDescriptor],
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
    if (chunks.length !== 3
        || chunks[0].type !== CHUNK_TYPE.DESCRIPTOR
        || chunks[1].type !== CHUNK_TYPE.POINTS
        || chunks[2].type !== CHUNK_TYPE.STROKES) {
        fail('chunks must be exactly JSON, PNTS, STRK in that order');
    }
    const json = decodeJsonPayload(chunks[0].payload);
    if (!isPlainObject(json) || !Object.hasOwn(json, 'view') || !Object.hasOwn(json, 'timeline') || !Object.hasOwn(json, 'chunks')) {
        fail('descriptor must contain view, timeline, and chunks');
    }
    const view = validateView(json.view);
    const timeline = validateTimeline(json.timeline);
    if (!Array.isArray(json.chunks) || json.chunks.length !== 2) fail('descriptor must describe PNTS and STRK');
    validateDescriptor(json.chunks[0], 'PNTS', chunks[1].payload);
    validateDescriptor(json.chunks[1], 'STRK', chunks[2].payload);
    return {
        view,
        timeline,
        pointsData: chunks[1].payload.slice(),
        strokesData: chunks[2].payload.slice(),
    };
}

export const LAYER_FILE_LAYOUT = Object.freeze({
    pointsStride: POINTS_STRIDE,
    strokesStride: STROKES_STRIDE,
});
