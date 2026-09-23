// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { describe, expect, test } from 'vitest';
import { decodeContainer, decodeJsonPayload, encodeContainer, encodeJsonPayload } from './container.ts';
import { decodeLayerFile, encodeLayerFile } from './layer-file.ts';

const view = { left: 1.25, top: -2.5, zoom: 1.5 };
const timeline = { pos: 1, end: 2 };
const points = new Uint8Array(12).fill(3);
const strokes = new Uint8Array(32).fill(4);
const material = {
    type: 'wgsl',
    version: 3,
    shaderApiVersion: 5,
    shaderSource: '\n\tlet source = "kept exactly";  \n',
};
const brush = {
    name: 'Ink',
    type: 'brush',
    version: 1,
    baseWidth: 0.025,
    color: 0x12345678,
};

function validFile(brushMaterial = material, brushData, color = 0x000000ff) {
    return encodeLayerFile({
        view,
        timeline,
        color,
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
    test('round-trips view, timeline, Layer color, material, and independent data copies', () => {
        const encoded = validFile(material, undefined, 0x12345678);
        const decoded = decodeLayerFile(encoded);
        expect(decoded.view).toEqual(view);
        expect(decoded.timeline).toEqual(timeline);
        expect(decoded.color).toBe(0x12345678);
        expect(decoded.brushMaterial).toEqual(material);
        expect(decoded.pointsData).toEqual(points);
        expect(decoded.strokesData).toEqual(strokes);
        encoded.fill(0);
        expect(decoded.pointsData).toEqual(points);
    });

    test('round-trips versioned Layer brush parameters', () => {
        const encoded = validFile(undefined, brush);
        const descriptor = decodeJsonPayload(decodeContainer(encoded).payloads[0]);
        expect(descriptor.brush).toEqual(brush);
        expect(decodeLayerFile(encoded).brush).toEqual(brush);
    });

    test('writes complete material data inline without a reference', () => {
        const descriptor = decodeJsonPayload(decodeContainer(validFile(material)).payloads[0]);
        expect(descriptor.brushMaterial).toEqual(material);
        expect(descriptor).not.toHaveProperty('materialId');
        expect(descriptor).not.toHaveProperty('brushMaterialId');
    });

    test('writes only the known semantic mapping and version fields', () => {
        const descriptor = decodeJsonPayload(decodeContainer(validFile()).payloads[0]);
        expect(descriptor.color).toBe(0x000000ff);
        expect(descriptor.points).toEqual({ chunk: 1, version: 4 });
        expect(descriptor.strokes).toEqual({ chunk: 2, version: 1 });
        expect(descriptor).not.toHaveProperty('chunks');
        expect(descriptor.points).not.toHaveProperty('fields');
        expect(descriptor.strokes).not.toHaveProperty('stride');
    });

    test('uses default black when a legacy Layer descriptor has no color', () => {
        const legacy = rewriteDescriptor(validFile(), (json) => { delete json.color; });
        expect(decodeLayerFile(legacy).color).toBe(0x000000ff);
    });

    test.each([-1, 0x1_0000_0000, 1.5, '255'])('rejects invalid Layer color %s', (color) => {
        expect(() => encodeLayerFile({ view, timeline, color, brushMaterial: material, pointsData: points, strokesData: strokes }))
            .toThrow(/Invalid layer file/);
        expect(() => decodeLayerFile(rewriteDescriptor(validFile(), (json) => { json.color = color; })))
            .toThrow(/Invalid layer file/);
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
        ['invalid name type', (json) => { json.brush.name = 1; }],
        ['blank name', (json) => { json.brush.name = '  '; }],
        ['missing type', (json) => { delete json.brush.type; }],
        ['missing version', (json) => { delete json.brush.version; }],
        ['missing base width', (json) => { delete json.brush.baseWidth; }],
        ['missing color', (json) => { delete json.brush.color; }],
        ['null brush', (json) => { json.brush = null; }],
        ['invalid type', (json) => { json.brush.type = 1; }],
        ['unsupported type', (json) => { json.brush.type = 'marker'; }],
        ['blank type', (json) => { json.brush.type = '  '; }],
        ['invalid base width type', (json) => { json.brush.baseWidth = '0.025'; }],
        ['zero base width', (json) => { json.brush.baseWidth = 0; }],
        ['negative base width', (json) => { json.brush.baseWidth = -1; }],
        ['non-finite base width', (json) => { json.brush.baseWidth = null; }],
        ['invalid color type', (json) => { json.brush.color = '123'; }],
        ['negative color', (json) => { json.brush.color = -1; }],
        ['color outside u32', (json) => { json.brush.color = 0x100000000; }],
    ])('rejects %s brush parameter data on decode', (_name, mutate) => {
        expect(() => decodeLayerFile(rewriteDescriptor(validFile(undefined, brush), mutate)))
            .toThrow(/Invalid layer file/);
    });

    test.each([1, 2, 3])('rejects PNTS v%s as incompatible', (version) => {
        expect(() => decodeLayerFile(rewriteDescriptor(validFile(), (json) => {
            json.points.version = version;
        }))).toThrow(/Incompatible layer file/);
    });

    test('rejects an unsupported brush version as incompatible', () => {
        expect(() => decodeLayerFile(rewriteDescriptor(validFile(undefined, brush), (json) => {
            json.brush.version = 2;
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

    test.each([1, 2, 4])('rejects material schema v%s as incompatible', (version) => {
        expect(() => decodeLayerFile(rewriteDescriptor(validFile(material), (json) => {
            json.brushMaterial.version = version;
        }))).toThrow(/Incompatible layer file/);
    });

    test('accepts a legacy Shader API version as decode metadata', () => {
        const decoded = decodeLayerFile(rewriteDescriptor(validFile(material), (json) => {
            json.brushMaterial.shaderApiVersion = 2;
        }));
        expect(decoded.brushMaterial.shaderApiVersion).toBe(2);
    });

    test.each([
        ['invalid name', { ...brush, name: ' ' }],
        ['missing type', { ...brush, type: undefined }],
        ['missing version', { ...brush, version: undefined }],
        ['zero version', { ...brush, version: 0 }],
        ['missing base width', { ...brush, baseWidth: undefined }],
        ['missing color', { ...brush, color: undefined }],
        ['invalid type', { ...brush, type: 1 }],
        ['unsupported type', { ...brush, type: 'marker' }],
        ['blank type', { ...brush, type: ' ' }],
        ['invalid base width', { ...brush, baseWidth: 0 }],
        ['non-finite base width', { ...brush, baseWidth: Infinity }],
        ['invalid color', { ...brush, color: -1 }],
        ['color outside u32', { ...brush, color: 0x100000000 }],
    ])('rejects %s brush parameter data on encode', (_name, invalidBrush) => {
        expect(() => encodeLayerFile({
            view,
            timeline,
            brush: invalidBrush,
            pointsData: points,
            strokesData: strokes,
        })).toThrow(/Invalid layer file/);
    });

    test('rejects an unsupported brush version as incompatible on encode', () => {
        expect(() => encodeLayerFile({
            view,
            timeline,
            brush: { ...brush, version: 2 },
            pointsData: points,
            strokesData: strokes,
        })).toThrow(/Incompatible layer file/);
    });

    test('rejects a legacy Shader API version on encode', () => {
        expect(() => encodeLayerFile({
            view,
            timeline,
            brushMaterial: { ...material, shaderApiVersion: 2 },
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

    test('normalizes a pre-name brush descriptor to the default name', () => {
        const decoded = decodeLayerFile(rewriteDescriptor(validFile(undefined, brush), (json) => {
            delete json.brush.name;
        }));
        expect(decoded.brush).toEqual({ ...brush, name: 'Default Brush' });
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
