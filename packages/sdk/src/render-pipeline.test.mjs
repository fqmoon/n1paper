// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import { DEFAULT_BRUSH_WGSL_SOURCE } from './brush-material.ts';
import GRAPH_PAPER_WGSL_SOURCE from './paper.wgsl?raw';
import { SpatialGpuObject } from './spatial-gpu-object.ts';
import { WebGPURenderer } from './webgpu-renderer.ts';
import { LayerManager } from './layer-manager.ts';
import { N1Paper } from './n1paper.ts';
import { RenderFrameReason } from './render-scheduler.ts';

const WHITE_STAGE = `
@fragment
fn n1_fragment_main() -> @location(0) vec4f {
    return vec4f(1.0);
}`;

const GRAY_STAGE = `
@fragment
fn n1_fragment_main() -> @location(0) vec4f {
    return vec4f(0.25, 0.25, 0.25, 1.0);
}`;

const PATTERN_STAGE = `
@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let uv = position.xy / n1_resolution();
    let previous = n1_sample_previous(uv);
    let pattern = select(0.25, 0.75, uv.x >= 0.5);
    let value = previous.r * pattern + f32(n1_layer_index()) * 0.0625;
    return vec4f(value, value, value, 1.0);
}`;

const REMAP_STAGE = `
@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let uv = position.xy / n1_resolution();
    let previous = n1_sample_previous(vec2f(1.0 - uv.x, uv.y));
    let value = previous.r * 0.5 + f32(n1_layer_index()) * 0.0625;
    return vec4f(value, value, value, 1.0);
}`;

const MIX_STAGE = `
@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let uv = position.xy / n1_resolution();
    let previous = n1_sample_previous(uv).r;
    let pattern = select(0.25, 0.75, uv.x >= 0.5);
    let value = previous * 0.25 + pattern * 0.75 + f32(n1_layer_index()) * 0.015625;
    return vec4f(value, value, value, 1.0);
}`;

const INVERT_STAGE = `
@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let uv = position.xy / n1_resolution();
    let previous = n1_sample_previous(uv).r;
    let value = 1.0 - previous + f32(n1_layer_index()) * 0.03125;
    return vec4f(value, value, value, 1.0);
}`;

async function createHarness() {
    const canvas = document.createElement('canvas');
    const renderer = new WebGPURenderer(canvas);
    await renderer.init();
    const device = renderer.device;

    // Real buffers and bind groups are used for every draw, including ABI groups
    // which these custom fragment shaders intentionally do not read.
    const strokeBuffers = [
        device.createBuffer({ size: 12, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST }),
        device.createBuffer({ size: 32, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST }),
        device.createBuffer({ size: 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }),
        device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }),
        device.createBuffer({ size: 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }),
    ];
    const strokeBindGroup = device.createBindGroup({
        layout: renderer.getStrokeLayout(),
        entries: strokeBuffers.map((buffer, binding) => ({ binding, resource: { buffer } })),
    });
    const spatial = new SpatialGpuObject(device, renderer.getSpatialLayout());
    const viewBuffer = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const layerColorBuffer = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(viewBuffer, 0, new Float32Array([0, 0, 1, 0]));
    device.queue.writeBuffer(layerColorBuffer, 0, new Float32Array([1, 1, 1, 1]));
    const uniforms = renderer.createLayerUniformBindGroup(viewBuffer, layerColorBuffer);

    return {
        renderer,
        device,
        strokeBuffers,
        viewBuffer,
        layerColorBuffer,
        strokeBindGroup,
        spatial,
        uniforms,
        destroy() {
            spatial.destroy();
            for (const buffer of [...strokeBuffers, viewBuffer, layerColorBuffer]) buffer.destroy();
            renderer.destroy();
        },
    };
}

function setSinglePointStroke(harness, x, y, radius) {
    const { device, strokeBuffers, layerColorBuffer } = harness;
    device.queue.writeBuffer(strokeBuffers[0], 0, new Float32Array([x, y, radius]));
    const stroke = new ArrayBuffer(32);
    const view = new DataView(stroke);
    view.setUint32(4, 1, true); // one point, beginning at index zero
    view.setFloat32(8, x - radius, true);
    view.setFloat32(12, y - radius, true);
    view.setFloat32(16, x + radius, true);
    view.setFloat32(20, y + radius, true);
    view.setUint32(28, 0xFFFFFFFF, true); // not erased
    device.queue.writeBuffer(strokeBuffers[1], 0, stroke);
    device.queue.writeBuffer(strokeBuffers[2], 0, new Uint32Array([1]));
    device.queue.writeBuffer(strokeBuffers[3], 0, new Float32Array([x - radius, y - radius, x + radius, y + radius]));
    device.queue.writeBuffer(layerColorBuffer, 0, new Float32Array([0, 0, 0, 1]));
}

function createLayerTexture(device, width, height, format) {
    return device.createTexture({
        size: { width, height, depthOrArrayLayers: 1 },
        format,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC,
    });
}

async function readTexture(device, texture, width, height) {
    const bytesPerRow = Math.ceil(width * 4 / 256) * 256;
    const buffer = device.createBuffer({
        size: bytesPerRow * height,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    try {
        const encoder = device.createCommandEncoder();
        encoder.copyTextureToBuffer(
            { texture },
            { buffer, bytesPerRow, rowsPerImage: height },
            { width, height, depthOrArrayLayers: 1 },
        );
        device.queue.submit([encoder.finish()]);
        await buffer.mapAsync(GPUMapMode.READ);
        const padded = new Uint8Array(buffer.getMappedRange()).slice();
        const pixels = new Uint8Array(width * height * 4);
        for (let y = 0; y < height; y += 1) {
            pixels.set(padded.subarray(y * bytesPerRow, y * bytesPerRow + width * 4), y * width * 4);
        }
        buffer.unmap();
        return pixels;
    } finally {
        buffer.destroy();
    }
}

async function renderLayers(harness, shaderSources, width, height) {
    const { renderer, device } = harness;
    const format = navigator.gpu.getPreferredCanvasFormat();
    renderer.resize(width, height);

    const textures = [];
    const indexBuffers = [];
    let validationScopeOpen = false;
    try {
        const stages = [];
        for (let index = 0; index < shaderSources.length; index += 1) {
            const output = createLayerTexture(device, width, height, format);
            const indexBuffer = device.createBuffer({ size: 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
            device.queue.writeBuffer(indexBuffer, 0, new Uint32Array([index]));
            const input = index === 0 ? renderer.getBaseTexture() : textures[index - 1];
            const stageBindGroup = renderer.createStageBindGroup(input, indexBuffer);
            const pipeline = await renderer.getStrokePipeline(shaderSources[index]);
            textures.push(output);
            indexBuffers.push(indexBuffer);
            stages.push({ output, stageBindGroup, pipeline });
        }

        device.pushErrorScope('validation');
        validationScopeOpen = true;
        renderer.beginFrame();
        for (const stage of stages) {
            renderer.beginRenderPass(stage.output, harness.uniforms, true, stage.pipeline, stage.stageBindGroup);
            renderer.drawStrokes(harness.strokeBindGroup, harness.spatial.getBindGroup());
            renderer.endRenderPass();
        }
        renderer.endFrame(textures.at(-1));
        const validationError = await device.popErrorScope();
        validationScopeOpen = false;
        const images = await Promise.all(textures.map((texture) => readTexture(device, texture, width, height)));
        return { images, validationError };
    } finally {
        if (validationScopeOpen) await device.popErrorScope();
        for (const texture of textures) texture.destroy();
        for (const buffer of indexBuffers) buffer.destroy();
    }
}

function pixelAt(pixels, width, x, y = 0) {
    return pixels[(y * width + x) * 4];
}

function rgbaAt(pixels, width, x, y = 0) {
    const bytes = [...pixels.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)];
    return navigator.gpu.getPreferredCanvasFormat().startsWith('bgra')
        ? [bytes[2], bytes[1], bytes[0], bytes[3]] : bytes;
}

function expectNearByte(actual, expected, tolerance = 2) {
    expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);
}

test('真实 WebGPU Layer pipeline 逐层采样前序纹理、按 UV 效果变换并在 resize 后 present', async () => {
    const harness = await createHarness();
    try {
        const first = await renderLayers(harness, [WHITE_STAGE, PATTERN_STAGE, REMAP_STAGE], 4, 2);
        expect(first.validationError).toBeNull();
        // Layer 0's API result is opaque white; Layer 1 turns it into a spatial pattern.
        expectNearByte(pixelAt(first.images[0], 4, 0), 255);
        expectNearByte(pixelAt(first.images[0], 4, 3), 255);
        expectNearByte(pixelAt(first.images[1], 4, 0), 80);
        expectNearByte(pixelAt(first.images[1], 4, 3), 207);
        // Layer 2 samples the opposite UV location and adds its own index contribution.
        expectNearByte(pixelAt(first.images[2], 4, 0), 135);
        expectNearByte(pixelAt(first.images[2], 4, 3), 72);

        // A resize changes the canvas and output texture dimensions. renderLayers
        // creates fresh textures and stage input bindings for this new chain.
        const resized = await renderLayers(harness, [WHITE_STAGE, PATTERN_STAGE, REMAP_STAGE], 8, 4);
        expect(resized.validationError).toBeNull();
        expectNearByte(pixelAt(resized.images[0], 8, 0, 3), 255);
        expectNearByte(pixelAt(resized.images[1], 8, 0, 3), 80);
        expectNearByte(pixelAt(resized.images[1], 8, 7, 3), 207);
        expectNearByte(pixelAt(resized.images[2], 8, 0, 3), 135);
        expectNearByte(pixelAt(resized.images[2], 8, 7, 3), 72);
    } finally {
        harness.destroy();
    }
});

test('真实 WebGPU 接受 all-disabled 的透明清屏帧', async () => {
    const harness = await createHarness();
    try {
        harness.device.pushErrorScope('validation');
        harness.renderer.beginFrame();
        harness.renderer.clearCanvasTransparent();
        harness.renderer.endFrame(null);
        expect(await harness.device.popErrorScope()).toBeNull();
    } finally {
        harness.destroy();
    }
});

test('all-disabled clears an already presented GPU canvas to transparent pixels', async () => {
    const harness = await createHarness();
    const { renderer, device } = harness;
    const width = 4;
    const height = 2;
    renderer.resize(width, height);
    const format = navigator.gpu.getPreferredCanvasFormat();
    // The production canvas only requires COPY_DST. Enable readback for this test.
    renderer.context.configure({
        device, format, alphaMode: 'premultiplied',
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC,
    });
    const persistTex = createLayerTexture(device, width, height, format);
    const stageIndex = device.createBuffer({ size: 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const layer = {
        persistTex,
        _renderFullRebuild(previous, index) {
            device.queue.writeBuffer(stageIndex, 0, new Uint32Array([index]));
            const stage = renderer.createStageBindGroup(previous, stageIndex);
            renderer.beginRenderPass(persistTex, harness.uniforms, true, this.pipeline, stage);
            renderer.drawStrokes(harness.strokeBindGroup, harness.spatial.getBindGroup());
            renderer.endRenderPass();
            return true;
        },
        destroy() {},
    };
    try {
        layer.pipeline = await renderer.getStrokePipeline(WHITE_STAGE);
        const paper = new N1Paper({ canvas: renderer.canvas, wasmUrl: '/unused.wasm' });
        paper.renderer = renderer;
        paper._layerManager = LayerManager.fromEntries(() => { throw new Error('unused'); }, [{ id: 'visible', layer }]);
        const presented = renderer.context.getCurrentTexture();
        paper._renderOnce(100, RenderFrameReason.Ordinary);
        const visiblePixels = await readTexture(device, presented, width, height);
        expect(rgbaAt(visiblePixels, width, 0)).toEqual([255, 255, 255, 255]);

        paper._layerManager.setEnabled('visible', false);
        paper.invalidateFrom(0);
        const cleared = renderer.context.getCurrentTexture();
        paper._renderOnce(101, RenderFrameReason.Ordinary);
        const clearPixels = await readTexture(device, cleared, width, height);
        expect(rgbaAt(clearPixels, width, 0)).toEqual([0, 0, 0, 0]);
        expect(rgbaAt(clearPixels, width, 3, 1)).toEqual([0, 0, 0, 0]);
    } finally {
        stageIndex.destroy();
        persistTex.destroy();
        harness.destroy();
    }
});

test('透明 base 经物理 Layer 0 与更高索引的 previous helpers 透传', async () => {
    const harness = await createHarness();
    try {
        const sampled = `@fragment fn n1_fragment_main(@builtin(position) p: vec4f) -> @location(0) vec4f {
            return n1_sample_previous(p.xy / n1_resolution());
        }`;
        const loaded = `@fragment fn n1_fragment_main(@builtin(position) p: vec4f) -> @location(0) vec4f {
            return n1_previous_color(p.xy);
        }`;
        const { images, validationError } = await renderLayers(harness, [sampled, loaded, sampled], 4, 2);
        expect(validationError).toBeNull();
        for (const image of images) expect(rgbaAt(image, 4, 1)).toEqual([0, 0, 0, 0]);
    } finally {
        harness.destroy();
    }
});

test('网格完全渐隐时透传透明底与前序图像，不填充底色', async () => {
    const harness = await createHarness();
    try {
        const transparent = await renderLayers(harness, [GRAPH_PAPER_WGSL_SOURCE, DEFAULT_BRUSH_WGSL_SOURCE], 4, 2);
        expect(transparent.validationError).toBeNull();
        for (const image of transparent.images) expect(image.every((value) => value === 0)).toBe(true);
        harness.device.queue.writeBuffer(harness.layerColorBuffer, 0, new Float32Array([0.8, 0.2, 0.1, 0.5]));
        const overGray = await renderLayers(harness, [GRAY_STAGE, GRAPH_PAPER_WGSL_SOURCE], 4, 2);
        expect(overGray.validationError).toBeNull();
        expect(overGray.images[1]).toEqual(overGray.images[0]);
    } finally {
        harness.destroy();
    }
});

test('内建网格纸区分主次网格，随视图移动缩放并在远景渐隐', async () => {
    const harness = await createHarness();
    const width = 1000;
    try {
        const initial = await renderLayers(harness, [GRAPH_PAPER_WGSL_SOURCE, DEFAULT_BRUSH_WGSL_SOURCE], width, 20);
        expect(initial.validationError).toBeNull();
        const major = rgbaAt(initial.images[0], width, 100, 5);
        const minor = rgbaAt(initial.images[0], width, 10, 5);
        expect(rgbaAt(initial.images[0], width, 55, 5)).toEqual([0, 0, 0, 0]);
        [17, 17, 17, 17].forEach((value, index) => expectNearByte(major[index], value, 1));
        [7, 7, 7, 7].forEach((value, index) => expectNearByte(minor[index], value, 1));
        expect(major[3]).toBeGreaterThan(minor[3]);
        expect(rgbaAt(initial.images[0], width, 55, 0)).toEqual(major);
        expect(rgbaAt(initial.images[0], width, 55, 10)).toEqual(minor);
        expect(initial.images[1]).toEqual(initial.images[0]); // Empty Stroke preserves the grid.

        harness.device.queue.writeBuffer(harness.viewBuffer, 0, new Float32Array([0.005, -0.005, 1, 0]));
        const panned = await renderLayers(harness, [GRAPH_PAPER_WGSL_SOURCE], width, 20);
        expect(panned.validationError).toBeNull();
        expect(rgbaAt(panned.images[0], width, 95, 0)).toEqual(major);
        expect(rgbaAt(panned.images[0], width, 100, 0)).toEqual([0, 0, 0, 0]);

        harness.device.queue.writeBuffer(harness.viewBuffer, 0, new Float32Array([0, 0, 2, 0]));
        const zoomed = await renderLayers(harness, [GRAPH_PAPER_WGSL_SOURCE], width, 20);
        expect(zoomed.validationError).toBeNull();
        expect(rgbaAt(zoomed.images[0], width, 200, 5)).toEqual(major);
        expect(rgbaAt(zoomed.images[0], width, 20, 5)).toEqual(minor);
        expect(rgbaAt(zoomed.images[0], width, 10, 5)).toEqual([0, 0, 0, 0]);

        harness.device.queue.writeBuffer(harness.viewBuffer, 0, new Float32Array([0, 0, 0.01, 0]));
        const distant = await renderLayers(harness, [GRAPH_PAPER_WGSL_SOURCE], width, 20);
        expect(distant.validationError).toBeNull();
        expect(distant.images[0].every((value) => value === 0)).toBe(true);
    } finally {
        harness.destroy();
    }
});

test('Layer color 控制网格颜色与透明度，并以预乘颜色合成前一层', async () => {
    const harness = await createHarness();
    const width = 1000;
    try {
        harness.device.queue.writeBuffer(harness.layerColorBuffer, 0, new Float32Array([0.8, 0.2, 0.1, 0.5]));
        const transparentBase = await renderLayers(harness, [GRAPH_PAPER_WGSL_SOURCE], width, 20);
        expect(transparentBase.validationError).toBeNull();
        [7, 2, 1, 8].forEach((value, index) =>
            expectNearByte(rgbaAt(transparentBase.images[0], width, 100, 5)[index], value, 1));
        expect(rgbaAt(transparentBase.images[0], width, 55, 5)).toEqual([0, 0, 0, 0]);

        const overGray = await renderLayers(harness, [GRAY_STAGE, GRAPH_PAPER_WGSL_SOURCE], width, 20);
        expect(overGray.validationError).toBeNull();
        [69, 64, 63, 255].forEach((value, index) =>
            expectNearByte(rgbaAt(overGray.images[1], width, 100, 5)[index], value, 1));
        expect(rgbaAt(overGray.images[1], width, 55, 5)).toEqual(rgbaAt(overGray.images[0], width, 55, 5));

        harness.device.queue.writeBuffer(harness.layerColorBuffer, 0, new Float32Array([0.8, 0.2, 0.1, 1]));
        const fullAlpha = await renderLayers(harness, [GRAPH_PAPER_WGSL_SOURCE], width, 20);
        expect(fullAlpha.validationError).toBeNull();
        [14, 3, 2, 17].forEach((value, index) =>
            expectNearByte(rgbaAt(fullAlpha.images[0], width, 100, 5)[index], value, 1));

        harness.device.queue.writeBuffer(harness.layerColorBuffer, 0, new Float32Array([0, 0, 1, 0.5]));
        const blue = await renderLayers(harness, [GRAPH_PAPER_WGSL_SOURCE], width, 20);
        expect(blue.validationError).toBeNull();
        const blueLine = rgbaAt(blue.images[0], width, 100, 5);
        expect(blueLine.slice(0, 2)).toEqual([0, 0]);
        expectNearByte(blueLine[2], 8, 1);
        expect(blueLine[3]).toBe(rgbaAt(transparentBase.images[0], width, 100, 5)[3]);

        harness.device.queue.writeBuffer(harness.layerColorBuffer, 0, new Float32Array([0.8, 0.2, 0.1, 0]));
        const invisible = await renderLayers(harness, [GRAY_STAGE, GRAPH_PAPER_WGSL_SOURCE], width, 20);
        expect(invisible.validationError).toBeNull();
        expect(invisible.images[1]).toEqual(invisible.images[0]);
    } finally {
        harness.destroy();
    }
});

test('默认 Stroke 在透明底输出预乘颜色，AA 边缘无 straight-alpha 光晕', async () => {
    const harness = await createHarness();
    try {
        const width = 32;
        setSinglePointStroke(harness, 8.5 / width, -8.5 / width, 4 / width);
        // Layer color stays straight; the Shader premultiplies using alpha and coverage.
        harness.device.queue.writeBuffer(harness.layerColorBuffer, 0, new Float32Array([0.8, 0.2, 0.1, 0.5]));
        const { images, validationError } = await renderLayers(harness, [DEFAULT_BRUSH_WGSL_SOURCE], width, 16);
        expect(validationError).toBeNull();
        expect(rgbaAt(images[0], width, 0, 8)).toEqual([0, 0, 0, 0]);
        const center = rgbaAt(images[0], width, 8, 8);
        [102, 26, 13, 128].forEach((value, index) => expectNearByte(center[index], value));
        const edge = rgbaAt(images[0], width, 11, 11);
        expect(edge[3]).toBeGreaterThan(0);
        expect(edge[3]).toBeLessThan(center[3]);
        expectNearByte(edge[0] / edge[3] * 255, 204, 5);
    } finally {
        harness.destroy();
    }
});

test('默认 Stroke 在真实 WebGPU 上恢复 gradient AA，局部评估并透传前序图像', async () => {
    const harness = await createHarness();
    try {
        const width = 32;
        // Fragment (8, 8) lies at the center; a diagonal edge passes near (11, 11).
        setSinglePointStroke(harness, 8.5 / width, -8.5 / width, 4 / width);
        const { images, validationError } = await renderLayers(harness, [GRAY_STAGE, DEFAULT_BRUSH_WGSL_SOURCE], width, 16);
        expect(validationError).toBeNull();
        const previous = images[0];
        const output = images[1];
        for (const [x, y] of [[0, 8], [13, 8], [14, 8], [15, 8], [31, 8]]) {
            expect(pixelAt(output, width, x, y)).toBe(pixelAt(previous, width, x, y));
        }
        expect(pixelAt(output, width, 8, 8)).toBeLessThan(pixelAt(previous, width, 8, 8));
        // At this diagonal edge fwidth is larger than one pixel; the ramp must
        // differ from a fixed 0.5-pixel width while remaining continuous.
        const diagonal = pixelAt(output, width, 11, 11);
        // With radius 4px the SDF is sqrt(18) - 4; the diagonal quad has
        // fwidth = 2 * (5 - sqrt(18)), producing ~42 from a 64-gray input.
        // A fixed 0.5px AA width would instead produce ~47.
        expectNearByte(diagonal, 42, 3);
    } finally {
        harness.destroy();
    }
});

test('Paper suffix rebuild 的最终像素与相同时刻全链重建相同', async () => {
    const harness = await createHarness();
    const { renderer, device } = harness;
    const width = 4;
    const height = 2;
    const format = navigator.gpu.getPreferredCanvasFormat();
    const layers = [];
    try {
        renderer.resize(width, height);
        for (const source of [WHITE_STAGE, PATTERN_STAGE, REMAP_STAGE]) {
            const persistTex = createLayerTexture(device, width, height, format);
            const stageIndex = device.createBuffer({ size: 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
            const layer = {
                persistTex, stageIndex,
                pipeline: await renderer.getStrokePipeline(source),
                calls: 0,
                _renderFullRebuild(previous, index) {
                    this.calls += 1;
                    device.queue.writeBuffer(stageIndex, 0, new Uint32Array([index]));
                    const stage = renderer.createStageBindGroup(previous, stageIndex);
                    renderer.beginRenderPass(persistTex, harness.uniforms, true, this.pipeline, stage);
                    renderer.drawStrokes(harness.strokeBindGroup, harness.spatial.getBindGroup());
                    renderer.endRenderPass();
                    return true;
                },
                destroy() {},
            };
            layers.push(layer);
        }
        const paper = new N1Paper({ canvas: renderer.canvas, wasmUrl: '/unused.wasm' });
        paper.renderer = renderer;
        paper._layerManager = LayerManager.fromEntries(
            () => { throw new Error('unused'); },
            layers.map((layer, index) => ({ id: `layer-${index}`, layer })),
        );
        paper._renderOnce(100, RenderFrameReason.Ordinary);
        const prefix = await readTexture(device, layers[1].persistTex, width, height);

        layers[2].pipeline = await renderer.getStrokePipeline(INVERT_STAGE);
        paper.invalidateFrom(2);
        paper._renderOnce(101, RenderFrameReason.Ordinary);
        const suffixPixels = await readTexture(device, layers[2].persistTex, width, height);
        expect(layers.map((layer) => layer.calls)).toEqual([1, 1, 2]);
        expect(await readTexture(device, layers[1].persistTex, width, height)).toEqual(prefix);

        paper.invalidateFrom(0);
        paper._renderOnce(101, RenderFrameReason.Ordinary);
        const fullPixels = await readTexture(device, layers[2].persistTex, width, height);
        expect(layers.map((layer) => layer.calls)).toEqual([2, 2, 3]);
        expect(suffixPixels).toEqual(fullPixels);
    } finally {
        for (const layer of layers) {
            layer.stageIndex.destroy();
            layer.persistTex.destroy();
        }
        harness.destroy();
    }
});

test('反转自定义 Shader stage 顺序会改变真实累计图像', async () => {
    const harness = await createHarness();
    try {
        const forward = await renderLayers(harness, [MIX_STAGE, INVERT_STAGE], 4, 2);
        const reversed = await renderLayers(harness, [INVERT_STAGE, MIX_STAGE], 4, 2);
        expect(forward.validationError).toBeNull();
        expect(reversed.validationError).toBeNull();

        const forwardPixels = forward.images.at(-1);
        const reversedPixels = reversed.images.at(-1);
        expect(forwardPixels).not.toEqual(reversedPixels);
        expectNearByte(pixelAt(forwardPixels, 4, 0), 215);
        expectNearByte(pixelAt(forwardPixels, 4, 3), 120);
        expectNearByte(pixelAt(reversedPixels, 4, 0), 116);
        expectNearByte(pixelAt(reversedPixels, 4, 3), 211);
    } finally {
        harness.destroy();
    }
});
