// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import { createHarness, renderLayers, rgbaAt } from './test-support/render-harness.mjs';

const WIDTH = 64;
const HEIGHT = 64;

// Packs an exact f32 bit pattern into one RGBA byte quad, so the readback proves the uploaded
// value instead of an approximate normalised sample.
const PROBE_SHADER = `
fn pack_f32(value: f32) -> vec4f {
    let bits = bitcast<u32>(value);
    return vec4f(
        f32(bits & 255u),
        f32((bits >> 8u) & 255u),
        f32((bits >> 16u) & 255u),
        f32(bits >> 24u)) / 255.0;
}

@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    // One value per output column keeps both size pairs inside one real GPU frame.
    let column = u32(position.x);
    if (column == 0u) { return pack_f32(n1_resolution().x); }
    if (column == 1u) { return pack_f32(n1_resolution().y); }
    if (column == 2u) { return pack_f32(n1_css_resolution().x); }
    return pack_f32(n1_css_resolution().y);
}`;

function unpackF32(image, column) {
    const [r, g, b, a] = rgbaAt(image, WIDTH, column, 0);
    return new DataView(new Uint8Array([r, g, b, a]).buffer).getFloat32(0, true);
}

async function readSizeProbe(harness) {
    const { images, validationError } = await renderLayers(harness, [PROBE_SHADER], WIDTH, HEIGHT);
    expect(validationError).toBeNull();
    const image = images[0];
    return {
        resolution: [unpackF32(image, 0), unpackF32(image, 1)],
        cssResolution: [unpackF32(image, 2), unpackF32(image, 3)],
    };
}

function mountCanvas(canvas, cssWidth, cssHeight) {
    canvas.style.display = 'block';
    canvas.style.width = `${cssWidth}px`;
    canvas.style.height = `${cssHeight}px`;
    document.body.append(canvas);
}

test('真实 GPU 中挂载画布按两轴各自的 CSS 比例读出 n1_css_resolution()', async () => {
    const harness = await createHarness();
    try {
        mountCanvas(harness.renderer.canvas, 200, 100);
        const canvas = harness.renderer.canvas;
        expect([canvas.clientWidth, canvas.clientHeight]).toEqual([200, 100]);

        const probe = await readSizeProbe(harness);
        expect(probe.resolution).toEqual([WIDTH, HEIGHT]);
        // 200/64 与 100/64 不同，覆盖 X/Y 倍率不一致的画布。
        expect(probe.cssResolution).toEqual([200, 100]);

        // CSS 尺寸变化后重新 resize 同一个 backing 尺寸，仍必须提供新的 CSS 尺寸。
        canvas.style.width = '120px';
        canvas.style.height = '90px';
        const resized = await readSizeProbe(harness);
        expect(resized.resolution).toEqual([WIDTH, HEIGHT]);
        expect(resized.cssResolution).toEqual([120, 90]);
    } finally {
        harness.renderer.canvas.remove();
        harness.destroy();
    }
});

test('真实 GPU 中 CSS 尺寸与渲染尺寸同倍率时两者各自保持原值', async () => {
    const harness = await createHarness();
    try {
        mountCanvas(harness.renderer.canvas, WIDTH * 2, HEIGHT * 2);

        const probe = await readSizeProbe(harness);
        expect(probe.resolution).toEqual([WIDTH, HEIGHT]);
        expect(probe.cssResolution).toEqual([WIDTH * 2, HEIGHT * 2]);
    } finally {
        harness.renderer.canvas.remove();
        harness.destroy();
    }
});

test('真实 GPU 中无布局尺寸的画布回退为渲染尺寸', async () => {
    const harness = await createHarness();
    try {
        const canvas = harness.renderer.canvas;
        expect([canvas.clientWidth, canvas.clientHeight]).toEqual([0, 0]);

        const probe = await readSizeProbe(harness);
        expect(probe.resolution).toEqual([WIDTH, HEIGHT]);
        // 未挂载画布没有 CSS 尺寸，整对回退为正的有限渲染尺寸，按 1:1 处理。
        expect(probe.cssResolution).toEqual([WIDTH, HEIGHT]);
    } finally {
        harness.destroy();
    }
});
