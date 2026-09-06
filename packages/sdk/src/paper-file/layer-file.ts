// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import {
    decodeContainer,
    decodeJsonPayload,
    encodeContainer,
    encodeJsonPayload,
} from './container.js';
import type { ByteInput } from './container.js';

export interface LayerView {
    left: number;
    top: number;
    zoom: number;
}

export interface LayerTimeline {
    pos: number;
    end: number;
}

export interface BrushMaterialFileData {
    type: 'wgsl';
    version: 1;
    shaderSource: string;
}

export interface LayerFileData {
    view: LayerView;
    timeline: LayerTimeline;
    brushMaterial: BrushMaterialFileData | null;
    pointsData: Uint8Array;
    strokesData: Uint8Array;
}

type JsonObject = Record<string, unknown>;
type DataDescriptor = { chunk: number; version: number };

const POINTS_STRIDE = 40;
const STROKES_STRIDE = 16;
const POINTS_VERSION = 1;
const STROKES_VERSION = 1;

function fail(message: string): never {
    throw new RangeError(`Invalid layer file: ${message}`);
}

function incompatible(message: string): never {
    throw new RangeError(`Incompatible layer file: ${message}`);
}

function asBytes(value: unknown, name: string): Uint8Array {
    if (value instanceof Uint8Array) return value;
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    fail(`${name} must be Uint8Array or ArrayBuffer`);
}

function isPlainObject(value: unknown): value is JsonObject {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function requireFields(value: unknown, keys: string[], name: string): asserts value is JsonObject {
    if (!isPlainObject(value)) fail(`${name} must be an object`);
    for (const key of keys) {
        if (!Object.prototype.hasOwnProperty.call(value, key)) fail(`${name}.${key} is required`);
    }
}

function nonNegativeSafeInteger(value: unknown, name: string): number {
    if (!Number.isSafeInteger(value) || (value as number) < 0) fail(`${name} must be a non-negative safe integer`);
    return value as number;
}

function u32(value: unknown, name: string): number {
    const result = nonNegativeSafeInteger(value, name);
    if (result > 0xffffffff) fail(`${name} must be a u32`);
    return result;
}

function positiveU32(value: unknown, name: string): number {
    const result = u32(value, name);
    if (result === 0) fail(`${name} must be a positive u32`);
    return result;
}

function validateView(view: unknown): LayerView {
    requireFields(view, ['left', 'top', 'zoom'], 'view');
    for (const key of ['left', 'top', 'zoom']) {
        if (!Number.isFinite(view[key])) fail(`view.${key} must be finite`);
    }
    const { left, top, zoom } = view as unknown as LayerView;
    if (zoom <= 0.01 || zoom >= 100) fail('view.zoom is outside the supported range');
    return { left, top, zoom };
}

function validateTimeline(timeline: unknown): LayerTimeline {
    requireFields(timeline, ['pos', 'end'], 'timeline');
    const pos = u32(timeline.pos, 'timeline.pos');
    const end = u32(timeline.end, 'timeline.end');
    if (pos > end) fail('timeline.pos must not exceed timeline.end');
    return { pos, end };
}

function validateBrushMaterial(value: unknown): BrushMaterialFileData {
    requireFields(value, ['type', 'version', 'shaderSource'], 'brushMaterial');
    if (value.type !== 'wgsl') fail('brushMaterial.type must be wgsl');
    const version = positiveU32(value.version, 'brushMaterial.version');
    if (version > 1) incompatible(`brushMaterial.version ${version} exceeds supported version 1`);
    if (typeof value.shaderSource !== 'string') fail('brushMaterial.shaderSource must be a string');
    if (value.shaderSource.trim() === '') fail('brushMaterial.shaderSource must not be blank');
    return {
        type: 'wgsl',
        version: 1,
        shaderSource: value.shaderSource,
    };
}

function validateDataDescriptor(value: unknown, name: string, supportedVersion: number): DataDescriptor {
    requireFields(value, ['chunk', 'version'], name);
    const chunk = nonNegativeSafeInteger(value.chunk, `${name}.chunk`);
    const version = positiveU32(value.version, `${name}.version`);
    if (version > supportedVersion) {
        incompatible(`${name}.version ${version} exceeds supported version ${supportedVersion}`);
    }
    return { chunk, version };
}

function resolvePayload(payloads: Uint8Array[], descriptor: DataDescriptor, name: string): Uint8Array {
    if (descriptor.chunk === 0) fail(`${name}.chunk must not point to the descriptor`);
    if (descriptor.chunk >= payloads.length) fail(`${name}.chunk is out of range`);
    return payloads[descriptor.chunk];
}

/** Encode the standalone JSON + PNTS + STRK LAYER container. */
export function encodeLayerFile({
    view,
    timeline,
    brushMaterial,
    pointsData,
    strokesData,
}: {
    view: LayerView;
    timeline: LayerTimeline;
    brushMaterial?: BrushMaterialFileData;
    pointsData: ByteInput;
    strokesData: ByteInput;
}): Uint8Array {
    const points = asBytes(pointsData, 'pointsData');
    const strokes = asBytes(strokesData, 'strokesData');
    const normalizedView = validateView(view);
    const normalizedTimeline = validateTimeline(timeline);
    const normalizedMaterial = brushMaterial === undefined
        ? undefined
        : validateBrushMaterial(brushMaterial);
    return encodeContainer({
        payloads: [
            encodeJsonPayload({
                view: normalizedView,
                timeline: normalizedTimeline,
                ...(normalizedMaterial === undefined ? {} : { brushMaterial: normalizedMaterial }),
                points: { chunk: 1, version: POINTS_VERSION },
                strokes: { chunk: 2, version: STROKES_VERSION },
            }),
            points,
            strokes,
        ],
    });
}

/** Decode and validate a standalone LAYER container. */
export function decodeLayerFile(input: unknown): LayerFileData {
    const { payloads } = decodeContainer(input);
    if (payloads.length !== 3) {
        fail('LAYER must contain exactly a descriptor, PNTS, and STRK payload');
    }

    const json = decodeJsonPayload(payloads[0]);
    requireFields(json, ['view', 'timeline', 'points', 'strokes'], 'descriptor');
    const view = validateView(json.view);
    const timeline = validateTimeline(json.timeline);
    const brushMaterial = Object.prototype.hasOwnProperty.call(json, 'brushMaterial')
        ? validateBrushMaterial(json.brushMaterial)
        : null;
    const points = validateDataDescriptor(json.points, 'points', POINTS_VERSION);
    const strokes = validateDataDescriptor(json.strokes, 'strokes', STROKES_VERSION);
    if (points.chunk === strokes.chunk) fail('points.chunk and strokes.chunk must differ');

    const pointsPayload = resolvePayload(payloads, points, 'points');
    const strokesPayload = resolvePayload(payloads, strokes, 'strokes');
    return {
        view,
        timeline,
        brushMaterial,
        pointsData: pointsPayload.slice(),
        strokesData: strokesPayload.slice(),
    };
}

export const LAYER_FILE_LAYOUT = Object.freeze({
    pointsStride: POINTS_STRIDE,
    strokesStride: STROKES_STRIDE,
});
