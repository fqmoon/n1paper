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
    const points = ctx => new Float32Array(bytes(ctx, 'point').buffer);
    const bounds = ctx => new Float32Array(e.HEAPU8.buffer, e.sd_get_aabb(ctx), 4).slice();
    const pixels = async () => {
        renderer.beginFrame();
        expect(layer._renderFullRebuild()).toBe(true);
        renderer.endFrame();
        return readTexture(renderer.device, layer.persistTex, 64, 64);
    };
    const uploads = [];
    const gpu = layer.renderContext.getStrokesGpuObj();
    const write = gpu.writePointRange.bind(gpu);
    vi.spyOn(gpu, 'writePointRange').mockImplementation((data, offset) => {
        uploads.push({ data: data.slice(), offset });
        write(data, offset);
    });
    return { layer, renderer, e, bytes, points, bounds, pixels, uploads };
}

const sample = (x, y = -0.3, radius = 0.02) => ({ x, y, radius });
const append = (layer, point) => layer.strokeDrawing(point.x, point.y, point.radius);

test('range overwrite is local, atomic and rejects invalid input without changing geometry', async () => {
    const { layer, renderer, e, bytes, points, bounds, uploads } = await setup();
    try {
        expect(() => layer.updateActiveStrokeRange(0, [sample(0.1)])).toThrow(/active drawing/);
        layer.strokeStart(0.1, -0.3, 0.02);
        for (const x of [0.2, 0.3, 0.4, 0.5]) append(layer, sample(x));
        const ctx = layer._wasmDrawingCtx;
        const before = bytes(ctx, 'point');
        const beforeStrokes = bytes(ctx, 'stroke');
        const beforeBounds = bounds(ctx);
        const uploaded = layer._uploadedActivePointCount;
        uploads.length = 0;
        const invalid = [
            [-1, [sample(0.1)]], [0.5, [sample(0.1)]], [NaN, [sample(0.1)]],
            [Infinity, [sample(0.1)]], [Number.MAX_SAFE_INTEGER + 1, [sample(0.1)]],
            [0, []], [0, null], [5, [sample(0.1)]], [4, [sample(0.1), sample(0.2)]],
            [Number.MAX_SAFE_INTEGER, [sample(0.1)]], [0, [sample(0.1), null]],
            ...[0, -1, NaN, Infinity, 1e-100, 1e100].map(radius => [0, [sample(0.1), sample(0.2, -0.3, radius)]]),
            [0, [sample(0.1), sample(NaN)]], [0, [sample(0.1), sample(0.2, Infinity)]],
            // Finite public coordinate that cannot be encoded as f32 after conversion.
            [0, [sample(0.1), sample(1e100)]],
        ];
        for (const [start, data] of invalid) {
            expect(() => layer.updateActiveStrokeRange(start, data)).toThrow();
            expect(bytes(ctx, 'point')).toEqual(before);
            expect(bytes(ctx, 'stroke')).toEqual(beforeStrokes);
            expect(bounds(ctx)).toEqual(beforeBounds);
            expect(layer._uploadedActivePointCount).toBe(uploaded);
        }
        expect(uploads).toEqual([]);
        layer.updateActiveStrokeRange(1, [sample(0.25), sample(0.35, -0.4, 0.03)]);
        expect(points(ctx)).toEqual(new Float32Array([
            0.1, -0.3, 0.02, 0.25, -0.3, 0.02, 0.35, -0.4, 0.03, 0.4, -0.3, 0.02, 0.5, -0.3, 0.02,
        ]));
        expect(e.sd_get_point_count(ctx)).toBe(5);
        expect(e.sd_get_stroke_count(ctx)).toBe(1);
        expect(layer._uploadedActivePointCount).toBe(uploaded);
        expect(uploads).toHaveLength(1);
        expect(uploads[0].offset).toBe(12);
        expect(uploads[0].data.length).toBe(24);
    } finally { layer.destroy(); renderer.destroy(); }
});

test('C batch validation is atomic and excludes committed contexts', async () => {
    const { layer, renderer, e, bytes, bounds } = await setup();
    let pointer = 0;
    try {
        layer.strokeStart(0.1, -0.3, 0.02);
        append(layer, sample(0.2));
        const ctx = layer._wasmDrawingCtx;
        pointer = e.malloc(24);
        const before = bytes(ctx, 'point');
        const beforeStrokes = bytes(ctx, 'stroke');
        const beforeBounds = bounds(ctx);
        new Float32Array(e.HEAPU8.buffer, pointer, 6).set([0.5, -0.5, 0.03, NaN, -0.5, 0.03]);
        expect(e.sd_set_point_range(ctx, 0, pointer, 2)).not.toBe(0);
        new Float32Array(e.HEAPU8.buffer, pointer, 6).set([0.5, -0.5, 0.03, 0.6, -0.5, 0.03]);
        for (const [start, ptr, count] of [[1, pointer, 2], [0xffffffff, pointer, 2], [0, 0, 1], [0, pointer, 0]]) {
            expect(e.sd_set_point_range(ctx, start, ptr, count)).not.toBe(0);
        }
        expect(bytes(ctx, 'point')).toEqual(before);
        expect(bytes(ctx, 'stroke')).toEqual(beforeStrokes);
        expect(bounds(ctx)).toEqual(beforeBounds);
        layer.strokeEnd();
        const history = bytes(layer._wasmCtx, 'point');
        expect(e.sd_set_point_range(layer._wasmCtx, 0, pointer, 1)).not.toBe(0);
        expect(bytes(layer._wasmCtx, 'point')).toEqual(history);
    } finally { if (pointer) e.free(pointer); layer.destroy(); renderer.destroy(); }
});

test('uploaded range preserves tail watermark and end uploads only the new point', async () => {
    const { layer, renderer, e, bytes, points, pixels, uploads } = await setup();
    try {
        layer.strokeStart(0.1, -0.1, 0.01);
        layer.strokeEnd();
        const history = bytes(layer._wasmCtx, 'point');
        const historyStrokes = bytes(layer._wasmCtx, 'stroke');
        const timeline = e.sd_timeline_get_pos(layer._wasmCtx);
        const unindexed = layer._unindexedPointCount;
        layer.strokeStart(0.2, -0.3, 0.02);
        for (let i = 1; i < 100; i++) append(layer, sample(0.2 + i * 0.001));
        await pixels();
        expect(layer._uploadedActivePointCount).toBe(100);
        uploads.length = 0;
        const revision = Array.from({ length: 5 }, (_, i) => sample(0.3 + i * 0.001, -0.4, 0.01));
        const strokeId = layer._currentDrawingStrokeId;
        layer.updateActiveStrokeRange(95, revision);
        expect(layer._currentDrawingStrokeId).toBe(strokeId);
        expect(layer._uploadedActivePointCount).toBe(100);
        expect(uploads.map(u => [u.offset, u.data.length])).toEqual([[(1 + 95) * 12, 5 * 12]]);
        expect(bytes(layer._wasmCtx, 'point')).toEqual(history);
        expect(bytes(layer._wasmCtx, 'stroke')).toEqual(historyStrokes);
        expect(e.sd_timeline_get_pos(layer._wasmCtx)).toBe(timeline);
        expect(layer._unindexedPointCount).toBe(unindexed);
        await pixels();
        expect(uploads).toHaveLength(1);
        append(layer, sample(0.4, -0.4, 0.015));
        const final = points(layer._wasmDrawingCtx);
        layer.strokeEnd(); // No frame between append and end.
        expect(uploads.map(u => [u.offset, u.data.length])).toEqual([[(1 + 95) * 12, 60], [(1 + 100) * 12, 12]]);
        expect(points(layer._wasmCtx).slice(3)).toEqual(final);
        expect(e.sd_get_stroke_count(layer._wasmCtx)).toBe(2);
        expect(e.sd_timeline_get_pos(layer._wasmCtx)).toBe(timeline + 1);
        expect(layer._unindexedPointCount).toBe(unindexed + 101);
        expect(layer.undo()).toBe(true);
        expect(e.sd_timeline_get_pos(layer._wasmCtx)).toBe(timeline);
        expect(layer.redo()).toBe(true);
    } finally { layer.destroy(); renderer.destroy(); }
});

test('range updates unuploaded tail and remains appendable without any render frame', async () => {
    const { layer, renderer, e, points, uploads } = await setup();
    try {
        layer.strokeStart(0.1, -0.3, 0.02);
        append(layer, sample(0.2));
        append(layer, sample(0.3));
        uploads.length = 0;
        layer.updateActiveStrokeRange(0, [sample(0.15), sample(0.25)]);
        layer.updateActiveStrokeRange(2, [sample(0.35)]);
        expect(layer._uploadedActivePointCount).toBe(1);
        expect(uploads.map(u => [u.offset, u.data.length])).toEqual([[0, 24], [24, 12]]);
        append(layer, sample(0.4));
        layer.strokeEnd();
        expect(uploads.at(-1).offset).toBe(12);
        expect(uploads.at(-1).data.length).toBe(36);
        expect(points(layer._wasmCtx)).toEqual(new Float32Array([
            0.15, -0.3, 0.02, 0.25, -0.3, 0.02, 0.35, -0.3, 0.02, 0.4, -0.3, 0.02,
        ]));
        expect(e.sd_get_stroke_count(layer._wasmCtx)).toBe(1);
        expect(e.sd_timeline_get_pos(layer._wasmCtx)).toBe(1);
    } finally { layer.destroy(); renderer.destroy(); }
});

test.each([false, true])('bounds shrink and old geometry disappears, cancel preserves redo (BVH=%s)', async indexed => {
    const { layer, renderer, e, bytes, bounds, pixels } = await setup();
    try {
        layer.strokeStart(0.1, -0.1, 0.02);
        layer.strokeEnd();
        layer.strokeStart(0.1, -0.2, 0.02);
        layer.strokeEnd();
        layer.undo();
        if (indexed) { expect(e.sd_spatial_rebuild(layer._wasmCtx)).toBe(1); layer._syncSpatialIndex(); }
        const before = await pixels();
        const history = bytes(layer._wasmCtx, 'stroke');
        const generation = e.sd_spatial_get_generation(layer._wasmCtx);
        const unindexed = layer._unindexedPointCount;
        layer.strokeStart(0.3, -0.5, 0.02);
        for (let i = 1; i < 80; i++) append(layer, sample(0.3 + 0.55 * i / 79, -0.5));
        const long = await pixels();
        const alpha = (image, x, y) => image[(y * 64 + x) * 4 + 3];
        expect(alpha(long, 54, 32)).toBeGreaterThan(0);
        layer.updateActiveStrokeRange(1, Array.from({ length: 79 }, () => sample(0.3, -0.5)));
        expect(bounds(layer._wasmDrawingCtx)[2]).toBeCloseTo(0.32);
        const moved = await pixels();
        expect(alpha(moved, 54, 32)).toBe(0);
        layer.updateActiveStrokeRange(0, [sample(0.3, -0.5, 0.15)]);
        expect(alpha(await pixels(), 26, 32)).toBeGreaterThan(0);
        layer.updateActiveStrokeRange(0, [sample(0.3, -0.5, 0.02)]);
        const shrunk = await pixels();
        expect(alpha(shrunk, 26, 32)).toBe(0);
        expect(alpha(shrunk, 19, 32)).toBeGreaterThan(0);
        bounds(layer._wasmDrawingCtx).forEach((value, i) => expect(value).toBeCloseTo([0.28, -0.52, 0.32, -0.48][i]));
        const strokeBounds = new Float32Array(e.HEAPU8.buffer, e.sd_get_stroke_aabb(layer._wasmDrawingCtx, 0), 4);
        expect(strokeBounds).toEqual(bounds(layer._wasmDrawingCtx));
        expect(bytes(layer._wasmCtx, 'stroke')).toEqual(history);
        expect(e.sd_spatial_get_generation(layer._wasmCtx)).toBe(generation);
        expect(layer._unindexedPointCount).toBe(unindexed);
        expect(layer.canRedo).toBe(true);
        layer.strokeCancel();
        expect(await pixels()).toEqual(before);
        expect(layer.canRedo).toBe(true);
    } finally { layer.destroy(); renderer.destroy(); }
});

test('range input uses viewToWorld for position but preserves world-space radius', async () => {
    const { layer, renderer, points } = await setup();
    try {
        layer.viewer.left = 0.25;
        layer.viewer.top = -0.125;
        layer.viewer.zoom = 2;
        layer.strokeStart(0.1, -0.1, 0.02);
        append(layer, sample(0.2));
        layer.updateActiveStrokeRange(1, [sample(0.5, -0.25, 0.03)]);
        expect(points(layer._wasmDrawingCtx).slice(3)).toEqual(new Float32Array([0.5, -0.25, 0.03]));
    } finally { layer.destroy(); renderer.destroy(); }
});
