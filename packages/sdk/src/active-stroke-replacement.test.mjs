// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { beforeAll, expect, test, vi } from 'vitest';
import createWasmModule from '../wasm/build/debug/n1paper-core.js';
import wasmUrl from '../wasm/build/debug/n1paper-core.wasm?url';
import { Layer } from './layer.ts';
import { WebGPURenderer } from './webgpu-renderer.ts';
import { readTexture } from './test-support/render-harness.mjs';

let wasmModule;
beforeAll(async () => {
    const core = await createWasmModule({ locateFile: () => wasmUrl });
    const exports = new Proxy(core, {
        get(target, property) { return target[`_${property}`] ?? target[property]; },
    });
    wasmModule = { instance: { exports } };
});

async function setup() {
    const renderer = new WebGPURenderer(document.createElement('canvas'));
    await renderer.init();
    renderer.resize(64, 64);
    const layer = new Layer(renderer, renderer.device, renderer.context, wasmModule);
    const e = wasmModule.instance.exports;
    const bytes = (ctx, kind) => new Uint8Array(e.HEAPU8.buffer,
        e[`sd_get_${kind}s`](ctx), e[`sd_get_${kind}_count`](ctx) * e[`sd_sizeof_${kind}`]()).slice();
    const pixels = async () => {
        renderer.beginFrame();
        expect(layer._renderFullRebuild()).toBe(true);
        renderer.endFrame();
        return readTexture(renderer.device, layer.persistTex, 64, 64);
    };
    return { layer, renderer, e, bytes, pixels };
}

test('replacement commits only new points, preserves history and creates one undo step', async () => {
    const { layer, renderer, e, bytes, pixels } = await setup();
    const ctx = layer._wasmCtx;
    const points = [
        { x: 0.3, y: -0.3, radius: 0.025 },
        { x: 0.4, y: -0.3, radius: 0.03 },
    ];
    try {
        layer.strokeStart(0.1, -0.1, 0.02);
        layer.strokeEnd();
        const historyPoints = bytes(ctx, 'point');
        const historyStrokes = bytes(ctx, 'stroke');
        const timeline = e.sd_timeline_get_pos(ctx);
        const unindexed = layer._unindexedPointCount;
        layer.strokeStart(0.3, -0.3, 0.08);
        layer.strokeDrawing(0.8, -0.3, 0.08);
        await pixels();
        const startCounts = [layer._strokeStartHistoryPointCount, layer._strokeStartHistoryStrokeCount];
        const gpu = layer.renderContext.getStrokesGpuObj();
        const uploads = [];
        const originalUpload = gpu.writePointRange.bind(gpu);
        vi.spyOn(gpu, 'writePointRange').mockImplementation((data, offset) => {
            uploads.push({ data: data.slice(), offset });
            originalUpload(data, offset);
        });
        layer.replaceActiveStroke(points);
        expect(layer._currentDrawingStrokeId).not.toBeNull();
        expect([layer._strokeStartHistoryPointCount, layer._strokeStartHistoryStrokeCount]).toEqual(startCounts);
        expect(uploads).toHaveLength(1);
        expect(uploads[0].offset).toBe(historyPoints.length);
        expect(uploads[0].data.length).toBe(24);
        expect(bytes(ctx, 'point')).toEqual(historyPoints);
        expect(bytes(ctx, 'stroke')).toEqual(historyStrokes);
        expect(e.sd_timeline_get_pos(ctx)).toBe(timeline);
        expect(layer._unindexedPointCount).toBe(unindexed);
        // Final append has no intervening frame: end must upload just the new tail.
        layer.strokeDrawing(0.5, -0.3, 0.035);
        layer.strokeEnd();
        expect(uploads).toHaveLength(2);
        expect(uploads[1].offset).toBe(historyPoints.length + 24);
        expect(uploads[1].data.length).toBe(12);
        expect(e.sd_get_stroke_count(ctx)).toBe(2);
        expect(e.sd_get_point_count(ctx)).toBe(4);
        expect(bytes(ctx, 'point').slice(0, historyPoints.length)).toEqual(historyPoints);
        const actual = new Float32Array(bytes(ctx, 'point').slice(historyPoints.length).buffer);
        expect(actual).toEqual(new Float32Array([0.3, -0.3, 0.025, 0.4, -0.3, 0.03, 0.5, -0.3, 0.035]));
        expect(e.sd_timeline_get_pos(ctx)).toBe(timeline + 1);
        expect(layer._unindexedPointCount).toBe(unindexed + 3);
        expect(layer.undo()).toBe(true);
        expect(e.sd_timeline_get_pos(ctx)).toBe(timeline);
        expect(layer.redo()).toBe(true);
        expect(e.sd_timeline_get_pos(ctx)).toBe(timeline + 1);
    } finally {
        layer.destroy(); renderer.destroy();
    }
});

test.each([false, true])('shorter replacement removes old GPU tail and bounds (BVH=%s)', async (indexed) => {
    const { layer, renderer, e, bytes, pixels } = await setup();
    const ctx = layer._wasmCtx;
    try {
        layer.strokeStart(0.1, -0.1, 0.025);
        layer.strokeEnd();
        // Preserve an existing redo branch throughout replacement and cancellation.
        layer.strokeStart(0.1, -0.2, 0.025);
        layer.strokeEnd();
        layer.undo();
        if (indexed) {
            expect(e.sd_spatial_rebuild(ctx)).toBe(1);
            layer._syncSpatialIndex();
        }
        const before = await pixels();
        const history = bytes(ctx, 'stroke');
        const indexedCount = e.sd_spatial_get_indexed_stroke_count(ctx);
        const unindexed = layer._unindexedPointCount;
        layer.strokeStart(0.3, -0.5, 0.07);
        layer.strokeDrawing(0.6, -0.5, 0.07);
        layer.strokeDrawing(0.85, -0.5, 0.07);
        const long = await pixels();
        const alphaAt = (image, x, y) => image[(y * 64 + x) * 4 + 3];
        expect(alphaAt(long, 54, 32)).toBeGreaterThan(0);
        const gpu = layer.renderContext.getStrokesGpuObj();
        const metadata = vi.spyOn(gpu, 'writeAllStrokes');
        const bounds = vi.spyOn(gpu, 'writeAabb');
        layer.replaceActiveStroke([{ x: 0.3, y: -0.5, radius: 0.025 }]);
        const [data, count] = metadata.mock.calls.at(-1);
        expect(count).toBe(3);
        const active = new DataView(data.buffer, data.byteOffset + 64, 32);
        expect(active.getUint32(0, true)).toBe(2);
        expect(active.getUint32(4, true)).toBe(1);
        expect(bounds.mock.calls.at(-1)[0][2]).toBeCloseTo(0.325);
        const short = await pixels();
        expect(alphaAt(short, 54, 32)).toBe(0);
        expect(alphaAt(short, 19, 32)).toBeGreaterThan(0);
        expect(bytes(ctx, 'stroke')).toEqual(history);
        expect(e.sd_spatial_get_indexed_stroke_count(ctx)).toBe(indexedCount);
        expect(layer._unindexedPointCount).toBe(unindexed);
        expect(layer.canRedo).toBe(true);
        layer.strokeCancel();
        expect(await pixels()).toEqual(before);
        expect(layer.canRedo).toBe(true);
    } finally {
        layer.destroy(); renderer.destroy();
    }
});

test('Layer validates the entire replacement before clearing active data', async () => {
    const { layer, renderer, bytes } = await setup();
    try {
        const point = { x: 0.3, y: -0.5, radius: 0.025 };
        expect(() => layer.replaceActiveStroke([point])).toThrow(/active drawing/);
        layer.strokeStart(point.x, point.y, point.radius);
        const before = bytes(layer._wasmDrawingCtx, 'point');
        for (const samples of [[], [point, { ...point, radius: 0 }], [point, null]]) {
            expect(() => layer.replaceActiveStroke(samples)).toThrow();
            expect(bytes(layer._wasmDrawingCtx, 'point')).toEqual(before);
        }
    } finally {
        layer.destroy(); renderer.destroy();
    }
});
