// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import {
    decodeContainer,
    decodeJsonPayload,
    encodeContainer,
    encodeJsonPayload,
} from './container.js';
import type { ByteInput } from './container.js';
import { SHADER_API_VERSION, type ShaderParamValue } from '../shader-abi.js';
export interface LayerView { left: number; top: number; zoom: number; }
export interface LayerTimeline { pos: number; end: number; }
export interface BrushMaterialFileData {
    type: 'wgsl';
    version: 4;
    /** Unvalidated saved values; imports recover them against usable shader declarations. */
    parameterValues?: unknown;
    /** The source file's declared Shader API version; it may be legacy on decode. */
    shaderApiVersion: number;
    shaderSource: string;
}
export interface BrushMaterialFileInput {
    type: 'wgsl';
    version: number;
    shaderApiVersion: number;
    shaderSource: string;
    parameterValues?: Readonly<Record<string, ShaderParamValue>>;
}
export interface BrushFileData {
    version: 2;
    baseWidth: number;
}
export interface BrushFileInput {
    version: 2;
    baseWidth: number;
}
export interface LayerFileData {
    view: LayerView;
    timeline: LayerTimeline;
    brush: BrushFileData | null;
    brushMaterial: BrushMaterialFileData;
    pointsData: Uint8Array;
    strokesData: Uint8Array;
}

type JsonObject = Record<string, unknown>;
type DataDescriptor = { chunk: number; version: number };
// PNTS v4 contains only x, y and the final world-space radius (three f32).
// Earlier versions are intentionally rejected.
const POINTS_STRIDE = 12;
const STROKES_STRIDE = 16;
const POINTS_VERSION = 4;
const STROKES_VERSION = 1;
const BRUSH_VERSION = 2;
const BRUSH_MATERIAL_VERSION = 4;

function fail(message: string): never { throw new RangeError(`Invalid layer file: ${message}`); }
function incompatible(message: string): never { throw new RangeError(`Incompatible layer file: ${message}`); }
function asBytes(value: unknown, name: string): Uint8Array {
    if (value instanceof Uint8Array) return value;
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    fail(`${name} must be Uint8Array or ArrayBuffer`);
}
function isPlainObject(value: unknown): value is JsonObject {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
}
function requireFields(value: unknown, keys: string[], name: string): asserts value is JsonObject {
    if (!isPlainObject(value)) fail(`${name} must be an object`);
    for (const key of keys) if (!Object.prototype.hasOwnProperty.call(value, key)) fail(`${name}.${key} is required`);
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
    for (const key of ['left', 'top', 'zoom']) if (!Number.isFinite(view[key])) fail(`view.${key} must be finite`);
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
function validateBrush(value: unknown): BrushFileData {
    requireFields(value, ['version', 'baseWidth'], 'brush');
    const version = positiveU32(value.version, 'brush.version');
    if (version !== BRUSH_VERSION) incompatible(`brush.version ${version} is not supported; version ${BRUSH_VERSION} is required`);
    if (typeof value.baseWidth !== 'number' || !Number.isFinite(value.baseWidth) || value.baseWidth <= 0) {
        fail('brush.baseWidth must be a finite number greater than zero');
    }
    return { version: BRUSH_VERSION, baseWidth: value.baseWidth };
}
function validatePersistedParameterValues(value: unknown): Readonly<Record<string, ShaderParamValue>> {
    if (!isPlainObject(value)) fail('parameterValues must be an object');
    const values: Record<string, ShaderParamValue> = {};
    for (const [name, item] of Object.entries(value)) {
        if (!/^n1_param_[\p{XID_Continue}]+$/u.test(name)) fail(`parameterValues has invalid name ${name}`);
        if (typeof item === 'number' ? !Number.isFinite(item) : typeof item === 'string' ? !/^#[0-9a-fA-F]{8}$/.test(item) : typeof item !== 'boolean') fail(`parameterValues.${name} is invalid`);
        values[name] = item as ShaderParamValue;
    }
    return Object.freeze(values);
}
function validateBrushMaterial(value: unknown, allowLegacyShaderApiVersion = false): BrushMaterialFileData {
    requireFields(value, ['type', 'version', 'shaderApiVersion', 'shaderSource'], 'brushMaterial');
    if (value.type !== 'wgsl') fail('brushMaterial.type must be wgsl');
    const version = positiveU32(value.version, 'brushMaterial.version');
    if (version !== BRUSH_MATERIAL_VERSION) incompatible(`brushMaterial.version ${version} is not supported; version ${BRUSH_MATERIAL_VERSION} is required`);
    const shaderApiVersion = positiveU32(value.shaderApiVersion, 'brushMaterial.shaderApiVersion');
    if (!allowLegacyShaderApiVersion && shaderApiVersion !== SHADER_API_VERSION) {
        incompatible(`brushMaterial.shaderApiVersion ${shaderApiVersion} is not supported for encoding; version ${SHADER_API_VERSION} is required`);
    }
    if (typeof value.shaderSource !== 'string' || value.shaderSource.trim() === '') fail('brushMaterial.shaderSource must be a non-blank string');
    return { type: 'wgsl', version: BRUSH_MATERIAL_VERSION, shaderApiVersion, shaderSource: value.shaderSource, ...(value.parameterValues === undefined ? {} : { parameterValues: value.parameterValues }) };
}
function validateDataDescriptor(value: unknown, name: string, supportedVersion: number, exactVersion = false): DataDescriptor {
    requireFields(value, ['chunk', 'version'], name);
    const chunk = nonNegativeSafeInteger(value.chunk, `${name}.chunk`);
    const version = positiveU32(value.version, `${name}.version`);
    if (exactVersion ? version !== supportedVersion : version > supportedVersion) {
        incompatible(`${name}.version ${version} is not supported; version ${supportedVersion} is required`);
    }
    return { chunk, version };
}
function validatePayloadLayout(payload: Uint8Array, name: string, stride: number): Uint8Array {
    if (payload.byteLength % stride !== 0) fail(`${name} byte length must be a multiple of ${stride}`);
    return payload;
}
function resolvePayload(payloads: Uint8Array[], descriptor: DataDescriptor, name: string): Uint8Array {
    if (descriptor.chunk === 0) fail(`${name}.chunk must not point to the descriptor`);
    if (descriptor.chunk >= payloads.length) fail(`${name}.chunk is out of range`);
    return payloads[descriptor.chunk];
}

/** Encode the standalone JSON + PNTS + STRK LAYER container. */
export function encodeLayerFile({ view, timeline, brush, brushMaterial, pointsData, strokesData }: {
    view: LayerView;
    timeline: LayerTimeline;
    brush?: BrushFileInput;
    brushMaterial: BrushMaterialFileInput;
    pointsData: ByteInput;
    strokesData: ByteInput;
}): Uint8Array {
    const points = validatePayloadLayout(asBytes(pointsData, 'pointsData'), 'pointsData', POINTS_STRIDE);
    const strokes = validatePayloadLayout(asBytes(strokesData, 'strokesData'), 'strokesData', STROKES_STRIDE);
    const normalizedView = validateView(view);
    const normalizedTimeline = validateTimeline(timeline);
    const normalizedBrush = brush === undefined ? undefined : validateBrush(brush);
    const material = validateBrushMaterial(brushMaterial);
    // Encoding remains strict; only the file import path tolerates unusable saved values.
    const normalizedMaterial = {
        ...material,
        ...(material.parameterValues === undefined ? {} : { parameterValues: validatePersistedParameterValues(material.parameterValues) }),
    };
    return encodeContainer({ payloads: [
        encodeJsonPayload({ view: normalizedView, timeline: normalizedTimeline, ...(normalizedBrush === undefined ? {} : { brush: normalizedBrush }), brushMaterial: normalizedMaterial, points: { chunk: 1, version: POINTS_VERSION }, strokes: { chunk: 2, version: STROKES_VERSION } }),
        points,
        strokes,
    ] });
}

/** Decode a structurally valid LAYER; saved parameter values are recovered by Layer import. */
export function decodeLayerFile(input: unknown): LayerFileData {
    const { payloads } = decodeContainer(input);
    if (payloads.length !== 3) fail('LAYER must contain exactly a descriptor, PNTS, and STRK payload');
    const json = decodeJsonPayload(payloads[0]);
    requireFields(json, ['view', 'timeline', 'brushMaterial', 'points', 'strokes'], 'descriptor');
    const view = validateView(json.view);
    const timeline = validateTimeline(json.timeline);
    const brush = Object.prototype.hasOwnProperty.call(json, 'brush') ? validateBrush(json.brush) : null;
    // Shader API mismatches are recoverable compatibility warnings. Keep saved
    // parameter values unvalidated until import has usable shader declarations.
    const brushMaterial = validateBrushMaterial(json.brushMaterial, true);
    const points = validateDataDescriptor(json.points, 'points', POINTS_VERSION, true);
    const strokes = validateDataDescriptor(json.strokes, 'strokes', STROKES_VERSION);
    if (points.chunk === strokes.chunk) fail('points.chunk and strokes.chunk must differ');
    const pointsData = validatePayloadLayout(resolvePayload(payloads, points, 'points'), 'points', POINTS_STRIDE);
    const strokesData = validatePayloadLayout(resolvePayload(payloads, strokes, 'strokes'), 'strokes', STROKES_STRIDE);
    return { brush, view, timeline, brushMaterial: { ...brushMaterial, parameterValues: brushMaterial.parameterValues === undefined ? Object.freeze({}) : brushMaterial.parameterValues }, pointsData: pointsData.slice(), strokesData: strokesData.slice() };
}

export const LAYER_FILE_LAYOUT = Object.freeze({ pointsStride: POINTS_STRIDE, strokesStride: STROKES_STRIDE });
