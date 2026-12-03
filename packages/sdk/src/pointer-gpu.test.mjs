// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import {
    createHarness,
    createLayerTexture,
    expectNearByte,
    readTexture,
    rgbaAt,
} from './test-support/render-harness.mjs';
import { SHADER_STAGE_UNIFORM_SIZE, encodeShaderStageUniform } from './shader-stage-uniform.ts';
import { scanShaderParameters } from './shader-abi.ts';
import { LAYER_TEXTURE_FORMAT } from './webgpu-renderer.ts';

const WIDTH = 128;
const HEIGHT = 128;

// Renders one real GPU frame with an explicit pointer snapshot and returns per-Layer pixels.
async function renderWithPointer(harness, shaderSources, pointerState, activeLayerIndex = shaderSources.length - 1) {
    const { renderer, device } = harness;
    const format = LAYER_TEXTURE_FORMAT;
    renderer.resize(WIDTH, HEIGHT);

    const textures = [];
    const indexBuffers = [];
    let validationScopeOpen = false;
    try {
        const stages = [];
        for (let index = 0; index < shaderSources.length; index += 1) {
            const output = createLayerTexture(device, WIDTH, HEIGHT, format);
            const indexBuffer = device.createBuffer({
                size: SHADER_STAGE_UNIFORM_SIZE, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
            });
            device.queue.writeBuffer(indexBuffer, 0, encodeShaderStageUniform(
                index, 0, scanShaderParameters(shaderSources[index]).parameters, index === activeLayerIndex));
            const input = index === 0 ? renderer.getBaseTexture() : textures[index - 1];
            const stageBindGroup = renderer.createStageBindGroup(input, indexBuffer);
            const pipeline = await renderer.getStrokePipeline(shaderSources[index]);
            textures.push(output);
            indexBuffers.push(indexBuffer);
            stages.push({ output, stageBindGroup, pipeline });
        }

        device.pushErrorScope('validation');
        validationScopeOpen = true;
        renderer.beginFrame([0, 0], [0, 0], 0, pointerState);
        for (const stage of stages) {
            renderer.beginRenderPass(stage.output, harness.uniforms, true, stage.pipeline, stage.stageBindGroup);
            renderer.drawStrokes(harness.strokeBindGroup, harness.spatial.getBindGroup());
            renderer.endRenderPass();
        }
        renderer.endFrame(textures.at(-1));
        const validationError = await device.popErrorScope();
        validationScopeOpen = false;
        const images = await Promise.all(textures.map((texture) => readTexture(device, texture, WIDTH, HEIGHT)));
        return { images, validationError };
    } finally {
        if (validationScopeOpen) await device.popErrorScope();
        for (const texture of textures) texture.destroy();
        for (const buffer of indexBuffers) buffer.destroy();
    }
}

// Exports device, action and tool type, one byte each.
const FIELDS_SHADER = `
@fragment
fn n1_fragment_main() -> @location(0) vec4f {
    let pointer = n1_pointer();
    return vec4f(
        f32(pointer.device) / 255.0,
        f32(pointer.action) / 255.0,
        f32(pointer.tool_type) / 255.0,
        1.0);
}`;

// Exports the world-space tool radius, so the f32 half of the tool fields is read back too.
const TOOL_SIZE_SHADER = `
@fragment
fn n1_fragment_main() -> @location(0) vec4f {
    return vec4f(n1_pointer().tool_size, 0.0, 0.0, 1.0);
}`;

// Exports pointer pixel position and device so a real readback proves both f32 fields and the u32 enum.
const POSITION_TYPE_SHADER = `
@fragment
fn n1_fragment_main() -> @location(0) vec4f {
    let pointer = n1_pointer();
    return vec4f(
        pointer.position.x / f32(n1_resolution().x),
        pointer.position.y / f32(n1_resolution().y),
        f32(pointer.device) / 255.0,
        1.0);
}`;

// Marks exactly the fragment whose top-left pixel origin equals the pointer position.
const PIXEL_MATCH_SHADER = `
@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let pointer = n1_pointer();
    let pixel_origin = position.xy - vec2f(0.5, 0.5);
    let matches = all(abs(pixel_origin - pointer.position) < vec2f(0.25, 0.25));
    return select(vec4f(0.0, 0.0, 0.0, 1.0), vec4f(1.0, 1.0, 1.0, 1.0), matches);
}`;

test('真实 GPU 中所有图层从同一个共享 Pointer Uniform 读到同一快照', async () => {
    const harness = await createHarness();
    try {
        const pointerState = { x: 21.0, y: 33.0, device: 2, action: 1, toolType: 1, toolSize: 0.002 };
        const { images, validationError } = await renderWithPointer(harness, [FIELDS_SHADER, FIELDS_SHADER], pointerState);
        expect(validationError).toBeNull();
        for (const image of images) {
            // 两个 u32 字段都必须原样到达 Shader，而不是经由 f32 中转。
            expect(rgbaAt(image, WIDTH, 0, 0)).toEqual([2, 1, 1, 255]);
        }
        expect(images[0]).toEqual(images[1]);
    } finally { harness.destroy(); }
});

test('真实 GPU 读回 f32 坐标、设备与动作', async () => {
    const harness = await createHarness();
    try {
        const position = await renderWithPointer(harness, [POSITION_TYPE_SHADER], {
            x: 100.0, y: 32.0, device: 3, action: 3, toolType: 1, toolSize: 0.002,
        });
        expect(position.validationError).toBeNull();
        const color = rgbaAt(position.images[0], WIDTH, 0, 0);
        expectNearByte(color[0], 199, 2);
        expectNearByte(color[1], 64, 2);
        expect(color[2]).toBe(3);
        expect(color[3]).toBe(255);

        const fields = await renderWithPointer(harness, [FIELDS_SHADER], {
            x: 0.0, y: 0.0, device: 1, action: 2, toolType: 2, toolSize: 0.003,
        });
        expect(fields.validationError).toBeNull();
        expect(rgbaAt(fields.images[0], WIDTH, 0, 0)).toEqual([1, 2, 2, 255]);

        const size = await renderWithPointer(harness, [TOOL_SIZE_SHADER], {
            x: 0.0, y: 0.0, device: 1, action: 2, toolType: 2, toolSize: 0.5,
        });
        expect(size.validationError).toBeNull();
        expectNearByte(rgbaAt(size.images[0], WIDTH, 0, 0)[0], 128, 2);
    } finally { harness.destroy(); }
});

test('未提供 Pointer 快照时使用默认零值', async () => {
    const harness = await createHarness();
    try {
        const { images, validationError } = await renderWithPointer(harness, [FIELDS_SHADER], undefined);
        expect(validationError).toBeNull();
        expect(rgbaAt(images[0], WIDTH, 0, 0)).toEqual([0, 0, 0, 255]);
    } finally { harness.destroy(); }
});

test('每帧只上传一次最新快照，连续帧读回更新后的值', async () => {
    const harness = await createHarness();
    try {
        const first = await renderWithPointer(harness, [FIELDS_SHADER], {
            x: 0, y: 0, device: 1, action: 1, toolType: 1, toolSize: 0.002,
        });
        expect(rgbaAt(first.images[0], WIDTH, 0, 0)).toEqual([1, 1, 1, 255]);

        const second = await renderWithPointer(harness, [FIELDS_SHADER], {
            x: 0, y: 0, device: 1, action: 2, toolType: 2, toolSize: 0.003,
        });
        expect(rgbaAt(second.images[0], WIDTH, 0, 0)).toEqual([1, 2, 2, 255]);
    } finally { harness.destroy(); }
});

test('Pointer 像素坐标与 fragment position 的左上原点语义一致', async () => {
    const harness = await createHarness();
    try {
        const { images, validationError } = await renderWithPointer(harness, [PIXEL_MATCH_SHADER], {
            x: 10.0, y: 5.0, device: 1, action: 1, toolType: 1, toolSize: 0.002,
        });
        expect(validationError).toBeNull();
        const image = images[0];
        expect(rgbaAt(image, WIDTH, 10, 5)).toEqual([255, 255, 255, 255]);
        expect(rgbaAt(image, WIDTH, 9, 5)).toEqual([0, 0, 0, 255]);
        expect(rgbaAt(image, WIDTH, 11, 5)).toEqual([0, 0, 0, 255]);
        expect(rgbaAt(image, WIDTH, 10, 4)).toEqual([0, 0, 0, 255]);
        expect(rgbaAt(image, WIDTH, 10, 6)).toEqual([0, 0, 0, 255]);
    } finally { harness.destroy(); }
});
