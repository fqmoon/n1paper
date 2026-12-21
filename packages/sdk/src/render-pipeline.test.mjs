// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test, vi } from 'vitest';
import { DEFAULT_WGSL_SOURCE, createBrushMaterial } from './brush-material.ts';
import { encodeShaderStageUniform, SHADER_STAGE_UNIFORM_SIZE } from './shader-stage-uniform.ts';
import { scanShaderParameters } from './shader-abi.ts';
import { LayerManager } from './layer-manager.ts';
import {
    createHarness,
    createLayerTexture,
    expectNearByte,
    pixelAt,
    readTexture,
    renderLayers,
    rgbaAt,
} from './test-support/render-harness.mjs';
import { N1Paper } from './n1paper.ts';
import { RenderFrameReason } from './render-scheduler.ts';
import { detectCanvasPresentCapabilities, selectCanvasPresent } from './canvas-present.ts';
import { LAYER_TEXTURE_FORMAT } from './webgpu-renderer.ts';

const staticParameters = scanShaderParameters('').parameters;

test('generated custom parameter accessors render four types and live setParameter updates values without recompilation', async () => {
    const harness = await createHarness();
    const parameterBuffer = harness.parameterBuffer;
    let pipelineCompiles = 0;
    const material = createBrushMaterial({
        assertAlive() {}, isStrokeActive() { return false; },
        async prepareShaderSource(source) {
            pipelineCompiles++;
            const pipeline = await harness.renderer.getStrokePipeline(source);
            return { candidate: pipeline, diagnostics: [], parameters: scanShaderParameters(source).parameters, warnings: [] };
        },
        commitShaderSource(_source, pipeline) { this.pipeline = pipeline; },
        onParameterValuesChange(values) {
            const definitions = material.getParameterDefinitions();
            const bytes = new ArrayBuffer(4096);
            const view = new DataView(bytes);
            definitions.forEach((definition, index) => {
                const value = values[definition.name];
                if (definition.type === 'f32') view.setFloat32(index * 16, value, true);
                else if (definition.type === 'i32') view.setInt32(index * 16, value, true);
                else if (definition.type === 'bool') view.setUint32(index * 16, value ? 1 : 0, true);
                else view.setUint32(index * 16, Number.parseInt(value.slice(1), 16), true);
            });
            harness.device.queue.writeBuffer(parameterBuffer, 0, bytes);
        },
    });
    const source = `/* @n1paper meta\nn1_param_float f32 0.25 min=0 max=1\nn1_param_integer i32 -2 min=-10 max=10\nn1_param_enabled bool true\nn1_param_tint color #11223344\n*/
@fragment fn n1_fragment_main() -> @location(0) vec4f {
    return vec4f(n1_param_float(), f32(n1_param_integer()) / 10.0, select(0.0, 1.0, n1_param_enabled()), n1_param_tint().a);
}`;
    try {
        const noColor = await renderLayers(harness, [WHITE_STAGE], 2, 2);
        expect(noColor.validationError).toBeNull();
        expect(rgbaAt(noColor.images[0], 2, 0)).toEqual([255, 255, 255, 255]);
        await material.setShaderSource(source);
        const defaults = new ArrayBuffer(4096);
        const defaultView = new DataView(defaults);
        defaultView.setFloat32(0, 0.25, true);
        defaultView.setInt32(16, -2, true);
        defaultView.setUint32(32, 1, true);
        defaultView.setUint32(48, 0x11223344, true);
        harness.device.queue.writeBuffer(parameterBuffer, 0, defaults);
        const first = await renderLayers(harness, [source], 2, 2);
        expect(first.validationError).toBeNull();
        [64, 0, 255, 68].forEach((value, index) => expectNearByte(rgbaAt(first.images[0], 2, 0)[index], value, 2));
        const compileCount = pipelineCompiles;
        material.setParameter('n1_param_float', 0.75);
        material.setParameter('n1_param_integer', 4);
        material.setParameter('n1_param_enabled', false);
        material.setParameter('n1_param_tint', '#AABBCCDD');
        const updated = await renderLayers(harness, [source], 2, 2);
        expect(updated.validationError).toBeNull();
        [191, 102, 0, 221].forEach((value, index) => expectNearByte(rgbaAt(updated.images[0], 2, 0)[index], value, 2));
        expect(pipelineCompiles).toBe(compileCount);
    } finally { harness.destroy(); }
});

const WHITE_STAGE = `
@fragment
fn n1_fragment_main() -> @location(0) vec4f {
    return vec4f(1.0);
}`;

test('Shader parameter APIs read per-Layer bool and f32 values from the stage Uniform', async () => {
    const harness = await createHarness();
    try {
        const body = `
@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let previous = n1_previous_color(position.xy);
    let enabled = select(0.0, 1.0, n1_animation_continuous());
    let duration = n1_animation_layer_switch_time();
    if (n1_layer_index() == 0u) { return vec4f(enabled, duration, 0.0, 1.0); }
    return vec4f(previous.rg, duration * (1.0 - enabled), 1.0);
}`;
        const { images, validationError } = await renderLayers(harness, [
            '/* @n1paper meta\nn1_animation_continuous bool true\nn1_animation_layer_switch_time f32 0.25\n*/\n' + body,
            '/* @n1paper meta\nn1_animation_layer_switch_time f32 0.75\n*/\n' + body,
        ], 4, 4);
        expect(validationError).toBeNull();
        const color = rgbaAt(images[1], 4, 1, 1);
        expectNearByte(color[0], 255);
        expectNearByte(color[1], 64);
        expectNearByte(color[2], 191);
        expect(color[3]).toBe(255);
    } finally { harness.destroy(); }
});

const GRAY_STAGE = `
@fragment
fn n1_fragment_main() -> @location(0) vec4f {
    return vec4f(0.25, 0.25, 0.25, 1.0);
}`;

const TRANSPARENT_STAGE = `
@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    return n1_sample_previous(position.xy / n1_resolution());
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

function setSinglePointStroke(harness, x, y, radius) {
    const { device, strokeBuffers, parameterBuffer } = harness;
    device.queue.writeBuffer(strokeBuffers[0], 0, new Float32Array([x, y, radius]));
    const stroke = new ArrayBuffer(32);
    const view = new DataView(stroke);
    view.setUint32(4, 1, true); // one point, beginning at index zero
    view.setFloat32(8, x - radius, true);
    view.setFloat32(12, y - radius, true);
    view.setFloat32(16, x + radius, true);
    view.setFloat32(20, y + radius, true);
    view.setUint32(28, 0xFFFFFFFF, true); // not erased
    device.queue.writeBuffer(strokeBuffers[1], 0, new Uint32Array([1, 0]));
    device.queue.writeBuffer(strokeBuffers[1], 8, stroke);
    device.queue.writeBuffer(strokeBuffers[2], 0, new Float32Array([x - radius, y - radius, x + radius, y + radius]));
    device.queue.writeBuffer(parameterBuffer, 0, new Uint32Array([0x000000ff]));
    device.queue.writeBuffer(parameterBuffer, 16, new Float32Array([0.4]));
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
    const format = LAYER_TEXTURE_FORMAT;
    // Follow the renderer's canvas compatibility choice; only add COPY_SRC for readback.
    const present = selectCanvasPresent(format, navigator.gpu, detectCanvasPresentCapabilities(navigator));
    renderer.context.configure({
        device, format: present.format, alphaMode: 'premultiplied',
        usage: present.usage | GPUTextureUsage.COPY_SRC,
    });
    const persistTex = createLayerTexture(device, width, height, format);
    const stageIndex = device.createBuffer({ size: SHADER_STAGE_UNIFORM_SIZE, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const layer = {
        persistTex,
        _getShaderParameters() { return staticParameters; },
        _renderFullRebuild(previous, index, _timeUs, isActive) {
            device.queue.writeBuffer(stageIndex, 0, encodeShaderStageUniform(index, 0, scanShaderParameters('').parameters, isActive));
            const stage = renderer.createStageBindGroup(previous, stageIndex);
            renderer.beginRenderPass(persistTex, harness.uniforms, true, this.pipeline, stage);
            renderer.drawStrokes(harness.strokeBindGroup, harness.spatial.getBindGroup());
            renderer.endRenderPass();
            return true;
        },
        _resetPersist() {}, _advancePersist() {}, _handlePersistFailure() {},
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

test('透传型 Shader 不被 layer color 填充：透明底保持全零，前序图像原样输出', async () => {
    const harness = await createHarness();
    try {
        const transparent = await renderLayers(harness, [TRANSPARENT_STAGE, DEFAULT_WGSL_SOURCE], 4, 2);
        expect(transparent.validationError).toBeNull();
        for (const image of transparent.images) expect(image.every((value) => value === 0)).toBe(true);
        harness.device.queue.writeBuffer(harness.parameterBuffer, 0, new Uint32Array([0xCC331980]));
        const overGray = await renderLayers(harness, [GRAY_STAGE, TRANSPARENT_STAGE], 4, 2);
        expect(overGray.validationError).toBeNull();
        expect(overGray.images[1]).toEqual(overGray.images[0]);
    } finally {
        harness.destroy();
    }
});

test('默认 Stroke 在透明底输出预乘颜色，AA 边缘无 straight-alpha 光晕', async () => {
    const harness = await createHarness();
    try {
        const width = 32;
        setSinglePointStroke(harness, 8.5 / width, -8.5 / width, 4 / width);
        // The color custom parameter stays straight; the Shader premultiplies using alpha and coverage.
        harness.device.queue.writeBuffer(harness.parameterBuffer, 0, new Uint32Array([0xCC331980]));
        const { images, validationError } = await renderLayers(harness, [DEFAULT_WGSL_SOURCE], width, 16);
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
        const { images, validationError } = await renderLayers(harness, [GRAY_STAGE, DEFAULT_WGSL_SOURCE], width, 16);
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
    const format = LAYER_TEXTURE_FORMAT;
    const layers = [];
    try {
        renderer.resize(width, height);
        for (const source of [WHITE_STAGE, PATTERN_STAGE, REMAP_STAGE]) {
            const persistTex = createLayerTexture(device, width, height, format);
            const stageIndex = device.createBuffer({ size: SHADER_STAGE_UNIFORM_SIZE, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
            const layer = {
                persistTex, stageIndex,
                pipeline: await renderer.getStrokePipeline(source),
                calls: 0,
                _getShaderParameters() { return staticParameters; },
                _renderFullRebuild(previous, index, _timeUs, isActive) {
                    this.calls += 1;
                    device.queue.writeBuffer(stageIndex, 0, encodeShaderStageUniform(index, 0, scanShaderParameters('').parameters, isActive));
                    const stage = renderer.createStageBindGroup(previous, stageIndex);
                    renderer.beginRenderPass(persistTex, harness.uniforms, true, this.pipeline, stage);
                    renderer.drawStrokes(harness.strokeBindGroup, harness.spatial.getBindGroup());
                    renderer.endRenderPass();
                    return true;
                },
                _resetPersist() {}, _advancePersist() {}, _handlePersistFailure() {},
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


test('GPU Layer 本地状态 Uniform 独立，激活切换复用稳定前缀，暂停提交稳定像素', async () => {
    const harness = await createHarness();
    const { renderer, device } = harness;
    const width = 4;
    const height = 2;
    const format = LAYER_TEXTURE_FORMAT;
    const layers = [];
    let paper;
    try {
        renderer.resize(width, height);
        const helper = `
fn elapsed_seconds(now: vec2u, since: vec2u) -> f32 {
    if (now.y < since.y || (now.y == since.y && now.x < since.x)) { return 0.0; }
    let low = now.x - since.x;
    let high = now.y - since.y - select(0u, 1u, now.x < since.x);
    return f32(high) * 4294.967296 + f32(low) * 0.000001;
}`;
        for (let index = 0; index < 3; index += 1) {
            const pipeline = await renderer.getStrokePipeline(helper + `
@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let previous = n1_previous_color(position.xy);
    let time = n1_layer_state_changed_at();
    let elapsed = elapsed_seconds(n1_real_time(), time);
    let value = select(1.0, clamp(elapsed, 0.0, 1.0), n1_animation_rate() != 0.0);
    if (n1_layer_index() == 0u) { return vec4f(select(0.0, 0.25, n1_layer_is_active()), value, 0.0, 1.0); }
    if (n1_layer_index() == 1u) { return vec4f(previous.r, select(0.0, 1.0, n1_layer_is_active()), value, 1.0); }
    return previous;
}`);
            const stageIndex = device.createBuffer({ size: SHADER_STAGE_UNIFORM_SIZE, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
            const persistTex = createLayerTexture(device, width, height, format);
            layers.push({
                persistTex,
                _getShaderParameters() { return staticParameters; },
                _renderFullRebuild(previous, layerIndex, timeUs, isActive) {
                    device.queue.writeBuffer(stageIndex, 0, encodeShaderStageUniform(layerIndex, timeUs, scanShaderParameters('').parameters, isActive));
                    const stage = renderer.createStageBindGroup(previous, stageIndex);
                    renderer.beginRenderPass(persistTex, harness.uniforms, true, pipeline, stage);
                    renderer.drawStrokes(harness.strokeBindGroup, harness.spatial.getBindGroup());
                    renderer.endRenderPass();
                    return true;
                },
                getBrush() { return { baseWidth: 0.003 }; },
                _resetPersist() {}, _advancePersist() {}, _handlePersistFailure() {},
                destroy() { stageIndex.destroy(); persistTex.destroy(); },
            });
        }
        paper = new N1Paper({ canvas: renderer.canvas, wasmUrl: '/unused.wasm' });
        paper.renderer = renderer;
        paper.wasmModule = {};
        paper.requestRender = () => {};
        paper._layerManager = LayerManager.fromEntries(() => { throw new Error('unused'); },
            layers.map((layer, index) => ({ id: `layer-${index}`, layer })));
        paper._createPaperLayers();
        // Two switches leave Layer 0 with an older time than Layers 1 and 2.
        // The 0.5-second difference crosses the low-word boundary.
        const boundary = 0x1_0000_0000;
        paper._layerManager.setActiveId('layer-1', boundary - 250000);
        paper._layerManager.setActiveId('layer-2', boundary);
        paper.animation.setFrameRate(30);
        const now = vi.spyOn(Date, 'now').mockReturnValue((boundary + 250000) / 1000);
        try {
            device.pushErrorScope('validation');
            paper._renderOnce(100, RenderFrameReason.Ordinary);
            const pixels = await readTexture(device, layers[2].persistTex, width, height);
            const color = rgbaAt(pixels, width, 0);
            expectNearByte(color[0], 0, 1);
            expectNearByte(color[1], 0, 1);
            expectNearByte(color[2], 64, 1);
            // Switching upper Layers preserves the bottom Layer local state and cached red channel.
            paper.layers.activate(paper.layers.items[1]);
            paper._renderOnce(101, RenderFrameReason.Ordinary);
            const switched = rgbaAt(await readTexture(device, layers[2].persistTex, width, height), width, 0);
            expectNearByte(switched[0], 0, 1);
            expectNearByte(switched[1], 255, 1);
            expectNearByte(switched[2], 0, 1);
            paper.animation.pause();
            paper._renderOnce(102, RenderFrameReason.Ordinary);
            const paused = rgbaAt(await readTexture(device, layers[2].persistTex, width, height), width, 0);
            expect(paused).toEqual([0, 255, 255, 255]);
            paper.animation.resume();
            now.mockReturnValue((boundary + 2250000) / 1000);
            paper._renderOnce(103, RenderFrameReason.Ordinary);
            const resumed = rgbaAt(await readTexture(device, layers[2].persistTex, width, height), width, 0);
            expect(resumed).toEqual([0, 255, 255, 255]);
            paper.animation.setFrameRate(0);
            paper._renderOnce(104, RenderFrameReason.Ordinary);
            expect(rgbaAt(await readTexture(device, layers[2].persistTex, width, height), width, 0)).toEqual([0, 255, 255, 255]);
            expect(await device.popErrorScope()).toBeNull();
        } finally { now.mockRestore(); }
    } finally {
        if (paper) {
            paper.renderer = null;
            paper.destroy();
        } else layers.forEach((layer) => layer.destroy());
        harness.destroy();
    }
});


test('默认 Stroke 的非激活不透明度参数只缩放当前笔画 alpha，激活态保持原色', async () => {
    const harness = await createHarness();
    try {
        const width = 32;
        setSinglePointStroke(harness, 8.5 / width, -8.5 / width, 4 / width);
        harness.device.queue.writeBuffer(harness.parameterBuffer, 0, new Uint32Array([0xCC331980]));
        for (const opacity of [0.4, 0, 1, 0.75]) {
            harness.device.queue.writeBuffer(harness.parameterBuffer, 16, new Float32Array([opacity]));
            const active = await renderLayers(harness, [GRAY_STAGE, DEFAULT_WGSL_SOURCE], width, 16, 1);
            const inactive = await renderLayers(harness, [GRAY_STAGE, DEFAULT_WGSL_SOURCE], width, 16, 2);
            expect(active.validationError).toBeNull();
            expect(inactive.validationError).toBeNull();
            const activeColor = rgbaAt(active.images[1], width, 8, 8);
            const inactiveColor = rgbaAt(inactive.images[1], width, 8, 8);
            [204, 51, 25].forEach((channel, index) => {
                const alpha = 128 / 255;
                expectNearByte(activeColor[index], channel * alpha + 64 * (1 - alpha), 1);
                expectNearByte(inactiveColor[index], channel * alpha * opacity + 64 * (1 - alpha * opacity), 1);
            });
            expect(activeColor[3]).toBe(255);
            expect(inactiveColor[3]).toBe(255);
            expect(rgbaAt(inactive.images[1], width, 0, 8)).toEqual([64, 64, 64, 255]);
        }
    } finally { harness.destroy(); }
});

test('默认 Stroke 从参数读取时长，duration=0 或暂停时直接输出稳定透明度', async () => {
    const harness = await createHarness();
    try {
        const width = 32;
        setSinglePointStroke(harness, 8.5 / width, -8.5 / width, 4 / width);
        for (const [duration, rate, opacity, isActive, expected] of [
            [1, 30, 0.4, true, 179], [0.3, 30, 0.4, true, 255],
            [0, 30, 0.4, true, 255], [1, 0, 0.4, true, 255],
            [1, 30, 0.2, true, 153], [1, 30, 0.2, false, 153],
            [0, 30, 0.2, false, 51], [1, 0, 0.2, false, 51],
        ]) {
            harness.device.queue.writeBuffer(harness.parameterBuffer, 16, new Float32Array([opacity]));
            const source = DEFAULT_WGSL_SOURCE.replace('n1_animation_layer_switch_time f32 0.3', `n1_animation_layer_switch_time f32 ${duration}`);
            const { images, validationError } = await renderLayers(harness, [source], width, 16, isActive ? 0 : 1, {
                stateChangedAtUs: 1000000, realTime: [1500000, 0], animationRate: rate,
            });
            expect(validationError).toBeNull();
            expectNearByte(rgbaAt(images[0], width, 8, 8)[3], expected, 1);
        }
    } finally { harness.destroy(); }
});
