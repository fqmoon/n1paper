// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test, vi } from 'vitest';
import { StrokesGpuObject } from './strokes-gpu-object.ts';
import { createHarness, renderLayers, rgbaAt } from './test-support/render-harness.mjs';

const SHADER = `
@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let count = n1_stroke_count();
    let index = u32(position.x);
    if (index >= count) { return vec4f(f32(count) / 255.0, 0.0, 0.0, 1.0); }
    let stroke = n1_stroke(index);
    return vec4f(f32(count) / 255.0,
        f32(n1_stroke_point_begin(stroke)) / 255.0,
        f32(n1_stroke_point_count(stroke)) / 255.0, 1.0);
}`;

test('Stroke table header controls valid items through growth, shrinking, and clear', async () => {
    const harness = await createHarness();
    let gpu;
    try {
        // Two raw Strokes fit 64 bytes, but their header forces the next allocation.
        gpu = new StrokesGpuObject(harness.device, 12, 64);
        const bytes = new Uint8Array(64);
        const view = new DataView(bytes.buffer);
        view.setUint32(0, 7, true);
        view.setUint32(4, 11, true);
        view.setUint32(32, 13, true);
        view.setUint32(36, 17, true);
        const read = async () => {
            harness.strokeBindGroup = gpu.getBindGroup();
            const { images, validationError } = await renderLayers(harness, [SHADER], 3, 1);
            expect(validationError).toBeNull();
            return [0, 1, 2].map((x) => rgbaAt(images[0], 3, x));
        };
        expect(await read()).toEqual([[0, 0, 0, 255], [0, 0, 0, 255], [0, 0, 0, 255]]);
        const initialBindGroup = gpu.getBindGroup();
        gpu.writeAllStrokes(bytes.subarray(0, 32), 1);
        expect(gpu.getBindGroup()).toBe(initialBindGroup);
        expect(await read()).toEqual([[1, 7, 11, 255], [1, 0, 0, 255], [1, 0, 0, 255]]);
        gpu.writeAllStrokes(bytes, 2);
        expect(gpu.getBindGroup()).not.toBe(initialBindGroup);
        expect(await read()).toEqual([[2, 7, 11, 255], [2, 13, 17, 255], [2, 0, 0, 255]]);
        gpu.writeAllStrokes(bytes, 1);
        expect(await read()).toEqual([[1, 7, 11, 255], [1, 0, 0, 255], [1, 0, 0, 255]]);
        const write = vi.spyOn(harness.device.queue, 'writeBuffer');
        try {
            gpu.writeAllStrokes(new Uint8Array(4), 0);
            expect(write).toHaveBeenCalledOnce();
            expect(write.mock.calls[0][1]).toBe(0);
            expect([...write.mock.calls[0][2]]).toEqual([0]);
        } finally {
            write.mockRestore();
        }
        expect(await read()).toEqual([[0, 0, 0, 255], [0, 0, 0, 255], [0, 0, 0, 255]]);
        gpu.writeAllStrokes(bytes, 2);
        gpu.clear();
        expect(await read()).toEqual([[0, 0, 0, 255], [0, 0, 0, 255], [0, 0, 0, 255]]);
        gpu.writeAllStrokes(bytes, 2);
        expect(await read()).toEqual([[2, 7, 11, 255], [2, 13, 17, 255], [2, 0, 0, 255]]);
        for (const count of [-1, 0.5, 3, 0x100000000]) {
            expect(() => gpu.writeAllStrokes(bytes, count)).toThrow(RangeError);
        }
        expect(() => gpu.writeAllStrokes(new Uint8Array(33), 1)).toThrow(RangeError);
    } finally {
        gpu?.destroy();
        harness.destroy();
    }
});
