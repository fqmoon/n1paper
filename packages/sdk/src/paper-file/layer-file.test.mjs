// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { SHADER_API_VERSION } from '../shader-abi.ts';

import { describe, expect, test } from 'vitest';
import { decodeContainer, decodeJsonPayload, encodeContainer, encodeJsonPayload } from './container.ts';
import { decodeLayerFile, encodeLayerFile } from './layer-file.ts';

const view = { left: 1.25, top: -2.5, zoom: 1.5 };
const timeline = { pos: 1, end: 2 };
const points = new Uint8Array(12).fill(3);
const strokes = new Uint8Array(32).fill(4);
const material = {
    type: 'wgsl',
    version: 4,
    parameterValues: {},
    shaderApiVersion: SHADER_API_VERSION,
    shaderSource: '\n\tlet source = "kept exactly";  \n',
};
const brush = {
    version: 2,
    baseWidth: 0.025,
};

function validFile(brushMaterial = material, brushData) {
    return encodeLayerFile({
        view,
        timeline,
        ...(brushData === undefined ? {} : { brush: brushData }),
        brushMaterial,
        pointsData: points,
        strokesData: strokes,
    });
}

function rewriteDescriptor(input, mutate) {
    const container = decodeContainer(input);
    const descriptor = decodeJsonPayload(container.payloads[0]);
    mutate(descriptor);
    return encodeContainer({
        payloads: [encodeJsonPayload(descriptor), ...container.payloads.slice(1)],
    });
}

describe('standalone layer file', () => {
    test('round-trips view, timeline, material, and independent data copies', () => {
        const encoded = validFile(material);
        const decoded = decodeLayerFile(encoded);
        expect(decoded.view).toEqual(view);
        expect(decoded.timeline).toEqual(timeline);
        expect(decoded.brushMaterial).toEqual(material);
        expect(decoded.pointsData).toEqual(points);
        expect(decoded.strokesData).toEqual(strokes);
        encoded.fill(0);
        expect(decoded.pointsData).toEqual(points);
    });

    test('round-trips version 2 Brush parameters with exactly two fields', () => {
        const encoded = validFile(undefined, brush);
        const descriptor = decodeJsonPayload(decodeContainer(encoded).payloads[0]);
        expect(descriptor.brush).toEqual({ version: 2, baseWidth: 0.025 });
        expect(decodeLayerFile(encoded).brush).toEqual(brush);
    });

    test('ignores legacy and unknown Brush fields on decode and encode', () => {
        const polluted = rewriteDescriptor(validFile(material, brush), (json) => {
            Object.assign(json.brush, {
                name: 1,
                type: { obsolete: true },
                color: -1,
                extra: 'ignored',
            });
        });
        const decoded = decodeLayerFile(polluted);
        expect(decoded.brush).toEqual(brush);

        const encoded = validFile(material, {
            ...decoded.brush,
            name: null,
            type: 'eraser',
            color: 0x12345678,
            extra: { ignored: true },
        });
        const descriptor = decodeJsonPayload(decodeContainer(encoded).payloads[0]);
        expect(descriptor.brush).toEqual({ version: 2, baseWidth: 0.025 });
        expect(Object.keys(descriptor.brush)).toEqual(['version', 'baseWidth']);
    });

    test('writes complete material data inline without a reference', () => {
        const descriptor = decodeJsonPayload(decodeContainer(validFile(material)).payloads[0]);
        expect(descriptor.brushMaterial).toEqual(material);
        expect(descriptor).not.toHaveProperty('materialId');
        expect(descriptor).not.toHaveProperty('brushMaterialId');
    });

    test('writes only the known semantic mapping and version fields', () => {
        const descriptor = decodeJsonPayload(decodeContainer(validFile()).payloads[0]);
        expect(descriptor.points).toEqual({ chunk: 1, version: 4 });
        expect(descriptor.strokes).toEqual({ chunk: 2, version: 1 });
        expect(descriptor).not.toHaveProperty('chunks');
        expect(descriptor.points).not.toHaveProperty('fields');
        expect(descriptor.strokes).not.toHaveProperty('stride');
    });

    test.each([null, -1, 0x1_0000_0000, 1.5, 'not a color', { malformed: true }])('ignores legacy top-level color %s without persisting it', (color) => {
        const legacy = rewriteDescriptor(validFile(), (json) => { json.color = color; });
        const decoded = decodeLayerFile(legacy);
        expect(decoded).not.toHaveProperty('color');
        const reencoded = encodeLayerFile({
            view: decoded.view,
            timeline: decoded.timeline,
            brushMaterial: decoded.brushMaterial,
            pointsData: decoded.pointsData,
            strokesData: decoded.strokesData,
            color,
        });
        expect(decodeJsonPayload(decodeContainer(reencoded).payloads[0])).not.toHaveProperty('color');
    });

    test('ignores unknown fields at every JSON object level', () => {
        const decoded = decodeLayerFile(rewriteDescriptor(validFile(material, brush), (json) => {
            json.extra = 'ignored';
            json.view.extra = true;
            json.timeline.extra = true;
            json.brush.extra = true;
            json.brushMaterial.extra = true;
            json.points.extra = true;
            json.strokes.extra = true;
            json.chunks = [{ preserveIfUnknown: true }];
            json.materialId = 'not semantic';
            json.brushMaterialId = 'not semantic';
        }));
        expect(decoded.view).toEqual(view);
        expect(decoded.timeline).toEqual(timeline);
        expect(decoded.brush).toEqual(brush);
        expect(decoded.brushMaterial).toEqual(material);
        expect(decoded.pointsData).toEqual(points);
        expect(decoded.strokesData).toEqual(strokes);
    });

    test('imports PNTS and STRK in either physical order using chunk mapping', () => {
        const container = decodeContainer(validFile());
        const descriptor = decodeJsonPayload(container.payloads[0]);
        descriptor.points.chunk = 2;
        descriptor.strokes.chunk = 1;
        const reordered = encodeContainer({
            payloads: [
                encodeJsonPayload(descriptor),
                container.payloads[2],
                container.payloads[1],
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
        ['descriptor chunk', (json) => { json.points.chunk = 0; }],
        ['out of range chunk', (json) => { json.points.chunk = 3; }],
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

    test.each([
        ['missing version', (json) => { delete json.brush.version; }],
        ['null version', (json) => { json.brush.version = null; }],
        ['zero version', (json) => { json.brush.version = 0; }],
        ['negative version', (json) => { json.brush.version = -1; }],
        ['fractional version', (json) => { json.brush.version = 1.5; }],
        ['string version', (json) => { json.brush.version = '2'; }],
        ['oversized version', (json) => { json.brush.version = 0x1_0000_0000; }],
        ['missing base width', (json) => { delete json.brush.baseWidth; }],
        ['invalid base width type', (json) => { json.brush.baseWidth = '0.025'; }],
        ['zero base width', (json) => { json.brush.baseWidth = 0; }],
        ['negative base width', (json) => { json.brush.baseWidth = -1; }],
        ['non-finite base width', (json) => { json.brush.baseWidth = Infinity; }],
        ['null brush', (json) => { json.brush = null; }],
    ])('rejects %s Brush data on decode', (_name, mutate) => {
        expect(() => decodeLayerFile(rewriteDescriptor(validFile(material, brush), mutate)))
            .toThrow(/Invalid layer file/);
    });

    test.each([1, 2, 3])('rejects PNTS v%s as incompatible', (version) => {
        expect(() => decodeLayerFile(rewriteDescriptor(validFile(), (json) => {
            json.points.version = version;
        }))).toThrow(/Incompatible layer file/);
    });

    test.each([1, 3])('rejects Brush v%s as incompatible', (version) => {
        expect(() => decodeLayerFile(rewriteDescriptor(validFile(material, brush), (json) => {
            json.brush.version = version;
        }))).toThrow(/Incompatible layer file/);
    });

    test.each([
        ['missing type', (json) => { delete json.brushMaterial.type; }],
        ['missing version', (json) => { delete json.brushMaterial.version; }],
        ['missing Shader API version', (json) => { delete json.brushMaterial.shaderApiVersion; }],
        ['invalid Shader API version type', (json) => { json.brushMaterial.shaderApiVersion = '1'; }],
        ['missing shader source', (json) => { delete json.brushMaterial.shaderSource; }],
        ['null material', (json) => { json.brushMaterial = null; }],
        ['invalid type', (json) => { json.brushMaterial.type = 'glsl'; }],
        ['invalid version type', (json) => { json.brushMaterial.version = '1'; }],
        ['zero version', (json) => { json.brushMaterial.version = 0; }],
        ['invalid shader source type', (json) => { json.brushMaterial.shaderSource = 1; }],
        ['blank shader source', (json) => { json.brushMaterial.shaderSource = ' \n\t'; }],
    ])('rejects %s material on decode', (_name, mutate) => {
        expect(() => decodeLayerFile(rewriteDescriptor(validFile(material), mutate)))
            .toThrow(/Invalid layer file/);
    });

    test.each([1, 2, 3, 5])('rejects material schema v%s as incompatible', (version) => {
        expect(() => decodeLayerFile(rewriteDescriptor(validFile(material), (json) => {
            json.brushMaterial.version = version;
        }))).toThrow(/Incompatible layer file/);
    });

    test.each([SHADER_API_VERSION, SHADER_API_VERSION - 1])('rejects Material v3 even with Shader API v%s and valid parameter values', (shaderApiVersion) => {
        const file = rewriteDescriptor(validFile(), (json) => {
            json.brushMaterial.version = 3;
            json.brushMaterial.shaderApiVersion = shaderApiVersion;
            json.brushMaterial.parameterValues = { n1_param_ink: '#123456FF' };
        });
        expect(() => decodeLayerFile(file)).toThrow(/Incompatible layer file: brushMaterial\.version 3 is not supported; version 4 is required/);
    });

    // A stale declaration is transport-level metadata on decode: the source is kept for
    // the caller to fall back on, so it must never fail the whole file.
    test.each([2, 13, 14, 15, 20])('accepts Shader API v%s as decode metadata', (shaderApiVersion) => {
        const decoded = decodeLayerFile(rewriteDescriptor(validFile(material), (json) => {
            json.brushMaterial.shaderApiVersion = shaderApiVersion;
        }));
        expect(decoded.brushMaterial.shaderApiVersion).toBe(shaderApiVersion);
    });

    test.each([
        ['missing version', { ...brush, version: undefined }],
        ['zero version', { ...brush, version: 0 }],
        ['negative version', { ...brush, version: -1 }],
        ['fractional version', { ...brush, version: 1.5 }],
        ['string version', { ...brush, version: '2' }],
        ['oversized version', { ...brush, version: 0x1_0000_0000 }],
        ['missing base width', { ...brush, baseWidth: undefined }],
        ['invalid base width type', { ...brush, baseWidth: '0.025' }],
        ['zero base width', { ...brush, baseWidth: 0 }],
        ['negative base width', { ...brush, baseWidth: -1 }],
        ['non-finite base width', { ...brush, baseWidth: Infinity }],
    ])('rejects %s Brush data on encode', (_name, invalidBrush) => {
        expect(() => encodeLayerFile({
            view,
            timeline,
            brush: invalidBrush,
            brushMaterial: material,
            pointsData: points,
            strokesData: strokes,
        })).toThrow(/Invalid layer file/);
    });

    test.each([1, 3])('rejects Brush v%s as incompatible on encode', (version) => {
        expect(() => encodeLayerFile({
            view,
            timeline,
            brush: { ...brush, version },
            brushMaterial: material,
            pointsData: points,
            strokesData: strokes,
        })).toThrow(/Incompatible layer file/);
    });

    test.each([1, 2, 3, 5])('rejects material schema v%s as incompatible on encode', (version) => {
        expect(() => validFile({ ...material, version }))
            .toThrow(/Incompatible layer file: brushMaterial\.version/);
    });

    test.each([2, 13, 15])('rejects a non-current Shader API version v%s on encode', (shaderApiVersion) => {
        expect(() => encodeLayerFile({
            view,
            timeline,
            brushMaterial: { ...material, shaderApiVersion },
            pointsData: points,
            strokesData: strokes,
        })).toThrow(/Incompatible layer file/);
    });

    test.each([
        ['missing type', { ...material, type: undefined }],
        ['missing version', { ...material, version: undefined }],
        ['missing Shader API version', { ...material, shaderApiVersion: undefined }],
        ['invalid Shader API version', { ...material, shaderApiVersion: 0 }],
        ['missing shader source', { ...material, shaderSource: undefined }],
        ['null material', null],
        ['invalid type', { ...material, type: 'glsl' }],
        ['invalid version', { ...material, version: 0 }],
        ['invalid shader source', { ...material, shaderSource: 1 }],
        ['blank shader source', { ...material, shaderSource: ' ' }],
    ])('rejects %s material on encode', (_name, invalidMaterial) => {
        expect(() => encodeLayerFile({
            view,
            timeline,
            brushMaterial: invalidMaterial,
            pointsData: points,
            strokesData: strokes,
        })).toThrow(/Invalid layer file/);
    });

    test('decodes a Layer file without Brush as null', () => {
        expect(decodeLayerFile(validFile()).brush).toBeNull();
    });

    test('rejects a descriptor without the required BrushMaterial', () => {
        const legacy = rewriteDescriptor(validFile(), (json) => {
            delete json.brushMaterial;
        });
        expect(() => decodeLayerFile(legacy)).toThrow(/required/);
    });

    test('rejects a legacy chunks-only descriptor', () => {
        const legacy = rewriteDescriptor(validFile(), (json) => {
            delete json.points;
            delete json.strokes;
            json.chunks = [];
        });
        expect(() => decodeLayerFile(legacy)).toThrow(/required/);
    });

    test('rejects extra and missing physical payloads', () => {
        const container = decodeContainer(validFile());
        const extra = encodeContainer({ payloads: [...container.payloads, new Uint8Array()] });
        const missing = encodeContainer({ payloads: container.payloads.slice(0, 2) });
        expect(() => decodeLayerFile(extra)).toThrow(/payload/);
        expect(() => decodeLayerFile(missing)).toThrow(/payload/);
    });

    test('rejects malformed UTF-8 descriptor data', () => {
        const encoded = validFile();
        encoded[28] = 0xc3;
        expect(() => decodeLayerFile(encoded)).toThrow();
    });
});

// Saved parameter values are unvalidated input on read: only the declaring shader can
// judge them, and an unusable value must not stop the whole file from loading.
describe('persisted shader parameter values on read', () => {
    const withParameters = (parameterValues) => rewriteDescriptor(validFile(), (json) => {
        if (parameterValues === undefined) delete json.brushMaterial.parameterValues;
        else json.brushMaterial.parameterValues = parameterValues;
    });
    const decodedParameters = (parameterValues) => decodeLayerFile(withParameters(parameterValues)).brushMaterial.parameterValues;

    test.each([
        ['valid values', { n1_param_ink: '#12345678', n1_param_gain: 0.5 }],
        ['undeclared name', { n1_param_ghost: true }],
        ['invalid name', { 'not a param': 1, '': 2 }],
        ['lowercase color', { n1_param_ink: '#abcdef80' }],
        ['f32 overflow', { n1_param_gain: 3.5e38 }],
        ['f32 underflow', { n1_param_gain: 1e-50 }],
        ['fractional i32', { n1_param_count: 1.5 }],
        ['type mismatch', { n1_param_enabled: 'true' }],
        ['null value', { n1_param_ink: null }],
        ['array value', { n1_param_ink: [1, 2] }],
        ['object value', { n1_param_ink: { nested: true } }],
        ['null collection', null],
        ['array collection', [{ n1_param_ink: '#12345678' }]],
        ['scalar collection', 'garbage'],
        ['number collection', 42],
        ['boolean collection', true],
    ])('decodes %s without judging its content', (_name, parameterValues) => {
        expect(decodedParameters(parameterValues)).toEqual(parameterValues);
    });

    test('keeps a missing collection distinct from an explicit null one', () => {
        expect(decodedParameters(undefined)).toEqual({});
        expect(decodedParameters(null)).toBeNull();
    });

    test('keeps the stored collection and does not normalize it', () => {
        const stored = { n1_param_ink: '#abcdef80', n1_param_ghost: 1 };
        expect(decodedParameters(stored)).toEqual(stored);
        expect(decodeLayerFile(validFile({ ...material, parameterValues: stored })).brushMaterial.parameterValues).toEqual(stored);
    });

    test('rejects re-encoding an unusable collection that was tolerated on read', () => {
        const decoded = decodeLayerFile(withParameters(null));
        expect(() => encodeLayerFile({
            view: decoded.view,
            timeline: decoded.timeline,
            brushMaterial: decoded.brushMaterial,
            pointsData: decoded.pointsData,
            strokesData: decoded.strokesData,
        })).toThrow(/Invalid layer file: parameterValues must be an object/);
    });

    test.each([
        ['null collection', null],
        ['array collection', [{ n1_param_ink: '#12345678' }]],
        ['scalar collection', 'garbage'],
        ['invalid name', { 'not a param': 1 }],
        ['undeclared prefix', { n1_unknown: 1 }],
        ['empty parameter name', { n1_param_: 1 }],
        ['null value', { n1_param_ink: null }],
        ['object value', { n1_param_ink: {} }],
        ['array value', { n1_param_ink: [] }],
        ['short color', { n1_param_ink: '#123456' }],
        ['named color', { n1_param_ink: 'red' }],
        ['infinite number', { n1_param_gain: Infinity }],
        ['not-a-number value', { n1_param_gain: NaN }],
    ])('rejects %s on encode', (_name, parameterValues) => {
        expect(() => encodeLayerFile({
            view,
            timeline,
            brushMaterial: { ...material, parameterValues },
            pointsData: points,
            strokesData: strokes,
        })).toThrow(/Invalid layer file/);
    });
});
