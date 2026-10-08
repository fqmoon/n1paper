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

const CUSTOM_SHADER = `
@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    for (var i = 0u; i < n1_stroke_count(); i++) {
        let stroke = n1_stroke(i);
        let time = n1_timeline_position();
        if (n1_stroke_created_at(stroke) <= time && n1_stroke_erased_at(stroke) > time) {
            return vec4f(0.0, 0.0, 0.0, 1.0);
        }
    }
    return n1_previous_color(position.xy);
}`;

// Exercise the actual WASM flags, Layer uploads, both default SDF paths and a stored Material.
test.each([
    ['linear', false, false], ['BVH', true, false], ['custom Material', true, true],
])('Erase preview/cancel restores real GPU pixels and redo (%s)', async (_name, indexed, custom) => {
    const canvas = document.createElement('canvas');
    const renderer = new WebGPURenderer(canvas);
    await renderer.init();
    renderer.resize(64, 64);
    const layer = new Layer(renderer, renderer.device, renderer.context, wasmModule);
    const e = wasmModule.instance.exports;
    const ctx = layer._wasmCtx;
    const draw = (x) => { layer.strokeStart(x, -0.5, 0.08); layer.strokeEnd(); };
    const pixels = async () => {
        renderer.beginFrame();
        expect(layer._renderFullRebuild()).toBe(true);
        renderer.endFrame();
        return readTexture(renderer.device, layer.persistTex, 64, 64);
    };
    try {
        if (custom) await layer.getBrushMaterial().setShaderSource(CUSTOM_SHADER);
        draw(0.5);
        draw(0.8);
        layer.undo(); // Keep a future Draw in redo while previewing an erase.
        if (indexed) {
            expect(e.sd_spatial_rebuild(ctx)).toBe(1);
            layer._syncSpatialIndex();
        }
        const before = await pixels();
        const history = new Uint8Array(e.HEAPU8.buffer, e.sd_get_strokes(ctx), 64).slice();
        expect(before.some((byte, i) => i % 4 === 3 && byte > 0)).toBe(true);
        const gpu = layer.renderContext.getStrokesGpuObj();
        const metadataUpload = vi.spyOn(gpu, 'writeAllStrokes');
        const boundsUpload = vi.spyOn(gpu, 'writeAabb');
        const flagsUpload = vi.spyOn(gpu, 'writeEraseFlags');
        const disablePreview = vi.spyOn(gpu, 'disableErasePreview');
        expect(layer.eraseStrokes(0.5, -0.5, 0.1)).toBe(true);
        expect(layer.eraseStrokes(0.5, -0.5, 0.1)).toBe(false);
        expect(e.sd_timeline_get_pos(ctx)).toBe(1);
        expect(e.sd_timeline_get_end(ctx)).toBe(2);
        expect(new Uint8Array(e.HEAPU8.buffer, e.sd_get_strokes(ctx), 64)).toEqual(history);
        const preview = await pixels();
        expect(preview.filter((_byte, i) => i % 4 === 3).every((alpha) => alpha === 0)).toBe(true);
        expect(layer.eraseCancel()).toBe(true);
        expect(layer._lastEraserPoint).toBeNull();
        expect(await pixels()).toEqual(before);
        expect(metadataUpload).not.toHaveBeenCalled();
        expect(boundsUpload).not.toHaveBeenCalled();
        expect(flagsUpload).toHaveBeenCalledOnce();
        expect(disablePreview).toHaveBeenCalledOnce();
        expect(e.sd_timeline_can_redo(ctx)).toBe(1);
        expect(layer.redo()).toBe(true);
        expect(layer.undo()).toBe(true);
        // A fresh empty gesture must not connect to the cancelled segment.
        expect(layer.eraseStrokes(0.9, -0.9, 0.01)).toBe(false);
        expect(layer.eraseCancel()).toBe(false);
        expect(e.sd_timeline_can_redo(ctx)).toBe(1);
        expect(layer.eraseStrokes(0.5, -0.5, 0.1)).toBe(true);
        expect(layer.eraseEnd()).toBe(true);
        expect(layer.eraseEnd()).toBe(false);
        expect(e.sd_timeline_can_redo(ctx)).toBe(0);
        expect(await pixels()).toEqual(preview);
        expect(layer.undo()).toBe(true);
        expect(await pixels()).toEqual(before);
    } finally {
        layer.destroy();
        renderer.destroy();
    }
});

// Observe the header and packed payload through public Shader API pixels.
test('packed uint8 flags survive full uploads, buffer growth, and clearing', async () => {
    const canvas = document.createElement('canvas');
    const renderer = new WebGPURenderer(canvas);
    await renderer.init();
    renderer.resize(96, 1);
    const layer = new Layer(renderer, renderer.device, renderer.context, wasmModule);
    try {
        for (let i = 0; i < 12; i++) {
            layer.strokeStart(i / 10, 0, 0.01);
            layer.strokeEnd();
        }
        await layer.getBrushMaterial().setShaderSource(`
@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let stroke = n1_stroke(u32(position.x) / 8u);
    let value = select(0.0, 1.0, n1_stroke_erased_at(stroke) <= n1_timeline_position());
    return vec4f(value, value, value, 1.0);
}`);
        const gpu = layer.renderContext.getStrokesGpuObj();
        const read = async () => {
            renderer.beginFrame();
            layer._renderFullRebuild();
            renderer.endFrame();
            return readTexture(renderer.device, layer.persistTex, 96, 1);
        };
        const flags = new Uint8Array([1, 0, 2, 1, 1, 128, 0, 1, 1, 1, 1, 1]);
        gpu.writeEraseFlags(flags, 9);
        const pixels = await read();
        for (let i = 0; i < 12; i++) {
            expect(pixels[i * 8 * 4]).toBe((i < 9 && (flags[i] & 1)) ? 255 : 0);
        }
        const e = wasmModule.instance.exports;
        const metadata = new Uint8Array(e.HEAPU8.buffer, e.sd_get_strokes(layer._wasmCtx), 12 * 32).slice();
        gpu.writeAllStrokes(metadata, 9);
        gpu.writeAllStrokes(metadata, 12);
        expect(await read()).toEqual(pixels);
        // Payload fits the original 1024-byte allocation; the header forces growth.
        const expanded = new Uint8Array(1024);
        expanded.set(flags);
        gpu.writeEraseFlags(expanded, 9);
        expect(await read()).toEqual(pixels);
        gpu.writeEraseFlags(flags, 4);
        const shortened = await read();
        for (let i = 0; i < 12; i++) {
            expect(shortened[i * 8 * 4]).toBe((i < 4 && (flags[i] & 1)) ? 255 : 0);
        }
        gpu.disableErasePreview();
        const cleared = await read();
        expect(cleared.filter((_value, i) => i % 4 !== 3).every((value) => value === 0)).toBe(true);
        gpu.writeEraseFlags(flags, 9);
        expect(await read()).toEqual(pixels);
        layer.strokeStart(0, 0, 0.01);
        layer.strokeCancel();
        expect(await read()).toEqual(cleared);
        gpu.writeEraseFlags(flags, 9);
        layer.clear();
        // Metadata alone must not reactivate the retained flags after clear.
        gpu.writeAllStrokes(metadata, 12);
        expect(await read()).toEqual(cleared);
        for (let i = 0; i < 12; i++) {
            layer.strokeStart(i / 10, 0, 0.01);
            layer.strokeEnd();
        }
        expect(await read()).toEqual(cleared);
    } finally {
        layer.destroy();
        renderer.destroy();
    }
});

test('最小屏幕宽度不改写保存半径，也不扩大 WASM 橡皮擦命中范围', async () => {
    const renderer = new WebGPURenderer(document.createElement('canvas'));
    await renderer.init();
    renderer.resize(64, 64);
    const layer = new Layer(renderer, renderer.device, renderer.context, wasmModule);
    const e = wasmModule.instance.exports;
    try {
        const x = 32.5 / 64, y = -32.5 / 64;
        layer.strokeStart(x, y, 0.0001);
        layer.strokeEnd();
        const before = new Uint8Array(e.HEAPU8.buffer, e.sd_get_points(layer._wasmCtx), 12).slice();
        renderer.beginFrame();
        expect(layer._renderFullRebuild()).toBe(true);
        renderer.endFrame();
        const image = await readTexture(renderer.device, layer.persistTex, 64, 64);
        expect(image[(32 * 64 + 32) * 4 + 3]).toBeGreaterThan(180);
        expect(new Uint8Array(e.HEAPU8.buffer, e.sd_get_points(layer._wasmCtx), 12)).toEqual(before);
        // This is inside the enlarged 0.5px radius, outside the saved radius.
        expect(layer.eraseStrokes(x + 0.25 / 64, y, 0.0001)).toBe(false);
        layer.eraseCancel();
        expect(layer.eraseStrokes(x, y, 0.0001)).toBe(true);
        layer.eraseCancel();
    } finally {
        layer.destroy();
        renderer.destroy();
    }
});
