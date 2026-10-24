// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { SHADER_API_VERSION } from '../shader-abi.ts';

import { describe, expect, test } from 'vitest';
import { decodeContainer, decodeJsonPayload, encodeContainer, encodeJsonPayload } from './container.ts';
import { decodeLayerFile, encodeLayerFile } from './layer-file.ts';
import { decodePaperFile, encodePaperFile } from './paper-file.ts';

const material = {
    type: 'wgsl',
    version: 4,
    parameterValues: {},
    shaderApiVersion: SHADER_API_VERSION,
    shaderSource: '@vertex fn vertex() {}',
};

const emptyLayer = (left) => encodeLayerFile({
    view: { left, top: left + 1, zoom: 1.5 },
    timeline: { pos: 0, end: 0 },
    brushMaterial: material,
    pointsData: new Uint8Array(),
    strokesData: new Uint8Array(),
});

function layers(...files) {
    return files.map((file, index) => ({ id: `layer-${index + 1}`, file, enabled: true }));
}

function rewriteDescriptor(input, mutate, payloads = undefined) {
    const container = decodeContainer(input);
    const descriptor = decodeJsonPayload(container.payloads[0]);
    mutate(descriptor);
    return encodeContainer({ payloads: [encodeJsonPayload(descriptor), ...(payloads ?? container.payloads.slice(1))] });
}

describe('PAPER root file', () => {
    test('keeps exact v2 Brush parameters inside nested Layer containers', () => {
        const brush = { version: 2, baseWidth: 0.02 };
        const layer = encodeLayerFile({
            view: { left: 1, top: 2, zoom: 1.5 },
            timeline: { pos: 0, end: 0 },
            brush,
            brushMaterial: material,
            pointsData: new Uint8Array(),
            strokesData: new Uint8Array(),
        });
        const paper = encodePaperFile({ layers: [{ id: 'layer-1', file: layer }] });
        const decoded = decodePaperFile(paper);
        const nestedLayer = decodeLayerFile(decoded.layers[0].file);
        expect(nestedLayer.brush).toEqual(brush);
        const nestedDescriptor = decodeJsonPayload(decodeContainer(decoded.layers[0].file).payloads[0]);
        expect(nestedDescriptor.brush).toEqual({ version: 2, baseWidth: 0.02 });
        expect(Object.keys(nestedDescriptor.brush)).toEqual(['version', 'baseWidth']);
    });

    test('rejects nested LAYER Brush v1 as incompatible', () => {
        const layer = encodeLayerFile({
            view: { left: 1, top: 2, zoom: 1.5 },
            timeline: { pos: 0, end: 0 },
            brush: { version: 2, baseWidth: 0.02 },
            brushMaterial: material,
            pointsData: new Uint8Array(),
            strokesData: new Uint8Array(),
        });
        const paper = encodePaperFile({ layers: [{ id: 'layer-1', file: layer }] });
        const root = decodeContainer(paper);
        const nested = decodeContainer(root.payloads[1]);
        const nestedDescriptor = decodeJsonPayload(nested.payloads[0]);
        nestedDescriptor.brush.version = 1;
        const malformedLayer = encodeContainer({
            payloads: [encodeJsonPayload(nestedDescriptor), ...nested.payloads.slice(1)],
        });
        const malformedPaper = encodeContainer({
            payloads: [root.payloads[0], malformedLayer, ...root.payloads.slice(2)],
        });

        expect(() => decodePaperFile(malformedPaper)).toThrow(/Incompatible layer file/);
    });

    test.each([SHADER_API_VERSION, SHADER_API_VERSION - 1])('rejects an entire PAPER containing Material v3 with Shader API v%s', (shaderApiVersion) => {
        const legacyLayer = rewriteDescriptor(emptyLayer(2), (json) => {
            json.brushMaterial.version = 3;
            json.brushMaterial.shaderApiVersion = shaderApiVersion;
        });
        const paper = encodePaperFile({ layers: layers(emptyLayer(1), legacyLayer) });
        expect(() => decodePaperFile(paper)).toThrow(/Invalid PAPER layer 1: Incompatible layer file: brushMaterial\.version 3/);
    });

    // A stale Shader API is compatibility metadata, not an unsupported file format: the whole
    // PAPER stays decodable so the caller can import it and fall back per Layer.
    test.each([2, 13, 15])('keeps a nested Shader API v%s layer decodable', (shaderApiVersion) => {
        const legacyLayer = rewriteDescriptor(emptyLayer(2), (json) => {
            json.brushMaterial.shaderApiVersion = shaderApiVersion;
        });
        const decoded = decodePaperFile(encodePaperFile({ layers: layers(emptyLayer(1), legacyLayer) }));

        expect(decoded.layers).toHaveLength(2);
        expect(decodeLayerFile(decoded.layers[1].file).brushMaterial.shaderApiVersion).toBe(shaderApiVersion);
    });

    test('round-trips stable IDs, enabled state, active layer, and physical payload order', () => {
        const first = emptyLayer(1);
        const second = emptyLayer(2);
        const expectedLayers = layers(first, second);
        expectedLayers[0].enabled = false;
        const encoded = encodePaperFile({ layers: expectedLayers, activeLayerId: 'layer-2' });
        const descriptor = decodeJsonPayload(decodeContainer(encoded).payloads[0]);

        expect(descriptor.activeLayerId).toBe('layer-2');
        expect(descriptor.layers.map((layer) => layer.enabled)).toEqual([false, true]);
        expect(decodePaperFile(encoded)).toEqual({ layers: expectedLayers, activeLayerId: 'layer-2' });

        const reordered = rewriteDescriptor(encoded, (nextDescriptor) => {
            nextDescriptor.layers = [
                { id: 'layer-1', containerIndex: 2, enabled: false },
                { id: 'layer-2', containerIndex: 1, enabled: true },
            ];
        }, [second, first]);
        expect(decodePaperFile(reordered)).toEqual({ layers: expectedLayers, activeLayerId: 'layer-2' });
    });

    test('defaults enabled to true when encoding and decoding legacy descriptors', () => {
        const encoded = encodePaperFile({ layers: [{ id: 'layer-1', file: emptyLayer(1) }] });
        const descriptor = decodeJsonPayload(decodeContainer(encoded).payloads[0]);
        expect(descriptor.layers[0].enabled).toBe(true);

        const legacy = rewriteDescriptor(encoded, (value) => { delete value.layers[0].enabled; });
        expect(decodePaperFile(legacy).layers[0].enabled).toBe(true);
    });

    test.each([null, 0, 'false'])('rejects non-boolean enabled value %s while encoding', (enabled) => {
        expect(() => encodePaperFile({ layers: [{ id: 'layer-1', file: emptyLayer(1), enabled }] })).toThrow(/enabled.*boolean/i);
    });

    test.each([null, 0, 'false'])('rejects non-boolean enabled value %s while decoding', (enabled) => {
        const encoded = encodePaperFile({ layers: layers(emptyLayer(1)) });
        const malformed = rewriteDescriptor(encoded, (descriptor) => { descriptor.layers[0].enabled = enabled; });
        expect(() => decodePaperFile(malformed)).toThrow(/enabled.*boolean/i);
    });

    test.each([undefined, null])('accepts legacy PAPER files with %s activeLayerId', (activeLayerId) => {
        const encoded = encodePaperFile({ layers: layers(emptyLayer(1), emptyLayer(2)) });
        const legacy = rewriteDescriptor(encoded, (descriptor) => {
            if (activeLayerId === undefined) delete descriptor.activeLayerId;
            else descriptor.activeLayerId = activeLayerId;
        });

        expect(decodePaperFile(legacy).activeLayerId).toBeNull();
    });

    test.each([
        ['empty string', ''],
        ['non-string', 1],
        ['unknown layer', 'missing'],
    ])('rejects invalid active layer IDs (%s)', (_name, activeLayerId) => {
        const encoded = encodePaperFile({ layers: layers(emptyLayer(1), emptyLayer(2)) });
        const malformed = rewriteDescriptor(encoded, (descriptor) => { descriptor.activeLayerId = activeLayerId; });

        expect(() => decodePaperFile(malformed)).toThrow(/activeLayerId/);
    });

    test('rejects an invalid active layer ID while encoding', () => {
        expect(() => encodePaperFile({ layers: layers(emptyLayer(1)), activeLayerId: 'missing' })).toThrow(/activeLayerId/);
    });

    test.each([
        ['missing layer mapping', (descriptor) => { descriptor.layers.pop(); }],
        ['duplicate layer mapping', (descriptor) => { descriptor.layers = [{ id: 'layer-1', containerIndex: 1 }, { id: 'layer-2', containerIndex: 1 }]; }],
        ['descriptor layer mapping', (descriptor) => { descriptor.layers[0].containerIndex = 0; }],
        ['out-of-range layer mapping', (descriptor) => { descriptor.layers[0].containerIndex = 3; }],
        ['empty layer ID', (descriptor) => { descriptor.layers[0].id = ''; }],
        ['non-string layer ID', (descriptor) => { descriptor.layers[0].id = 1; }],
        ['duplicate layer ID', (descriptor) => { descriptor.layers[1].id = descriptor.layers[0].id; }],
    ])('rejects %s', (_name, mutate) => {
        const input = encodePaperFile({ layers: layers(emptyLayer(1), emptyLayer(2)) });
        expect(() => decodePaperFile(rewriteDescriptor(input, mutate))).toThrow(/paper file/i);
    });

    test('为缺失或 null ID 的图层生成 ID，并在下次导出时写入', () => {
        const first = emptyLayer(1);
        const second = emptyLayer(2);
        const third = emptyLayer(3);
        const legacy = rewriteDescriptor(encodePaperFile({ layers: layers(first, second, third) }), (descriptor) => {
            delete descriptor.layers[0].id;
            descriptor.layers[1].id = null;
        });

        const decoded = decodePaperFile(legacy);
        expect(decoded.layers.map((layer) => layer.file)).toEqual([first, second, third]);
        expect(new Set(decoded.layers.map((layer) => layer.id)).size).toBe(3);
        expect(decoded.layers.every((layer) => layer.id !== '')).toBe(true);
        expect(decoded.layers[2].id).toBe('layer-3');

        const upgraded = decodeJsonPayload(decodeContainer(encodePaperFile({ layers: decoded.layers })).payloads[0]);
        expect(upgraded.layers.map((layer) => layer.id)).toEqual(decoded.layers.map((layer) => layer.id));
    });

    // The PAPER precheck validates every nested LAYER structure, but saved parameter
    // values stay unvalidated there so a single Layer can recover them on import.
    test.each([
        ['undeclared and invalid names', { n1_param_ghost: 1, 'not a param': true }],
        ['invalid values', { n1_param_ink: '#123456', n1_param_gain: 3.5e38 }],
        ['null collection', null],
        ['array collection', [{ n1_param_ink: '#12345678' }]],
    ])('keeps a nested Layer with %s decodable', (_name, parameterValues) => {
        const unusableLayer = rewriteDescriptor(emptyLayer(2), (json) => {
            json.brushMaterial.parameterValues = parameterValues;
        });
        const paper = encodePaperFile({ layers: layers(emptyLayer(1), unusableLayer) });

        const decoded = decodePaperFile(paper);
        expect(decoded.layers).toHaveLength(2);
        expect(decodeLayerFile(decoded.layers[1].file).brushMaterial.parameterValues).toEqual(parameterValues);
    });

    test.each([
        ['shader source', (json) => { json.brushMaterial.shaderSource = 1; }],
        ['material version', (json) => { json.brushMaterial.version = 3; }],
        ['material type', (json) => { json.brushMaterial.type = 'glsl'; }],
        ['view zoom', (json) => { json.view.zoom = 100; }],
        ['timeline range', (json) => { json.timeline.pos = 1; json.timeline.end = 0; }],
    ])('still rejects a nested Layer with an invalid %s', (_name, mutate) => {
        const malformedLayer = rewriteDescriptor(emptyLayer(2), (json) => {
            json.brushMaterial.parameterValues = { n1_param_ghost: 1 };
            mutate(json);
        });
        const paper = encodePaperFile({ layers: layers(emptyLayer(1), malformedLayer) });

        expect(() => decodePaperFile(paper)).toThrow(/Invalid PAPER layer 1/);
    });

    test('rejects unmapped payloads and malformed nested layers without type metadata', () => {
        const valid = encodePaperFile({ layers: layers(emptyLayer(1), emptyLayer(2)) });
        const container = decodeContainer(valid);
        const withExtraPayload = encodeContainer({ payloads: [container.payloads[0], new Uint8Array(), ...container.payloads.slice(1)] });
        expect(() => decodePaperFile(withExtraPayload)).toThrow(/map every direct child payload/i);

        const malformed = encodeContainer({
            payloads: [container.payloads[0], new Uint8Array([1, 2, 3]), container.payloads[2]],
        });
        expect(() => decodePaperFile(malformed)).toThrow(/Invalid PAPER layer/);
    });
});
