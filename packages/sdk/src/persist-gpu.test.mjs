// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import { createHarness, createLayerTexture, readBuffer, readTextureFloats, renderLayers } from './test-support/render-harness.mjs';
import { LAYER_TEXTURE_FORMAT } from './webgpu-renderer.ts';
import { encodeShaderStageUniform, SHADER_STAGE_UNIFORM_SIZE } from './shader-stage-uniform.ts';
import { scanShaderParameters } from './shader-abi.ts';

const WIDTH = 8;
const HEIGHT = 4;
const FLOAT_BYTES = 4;

function createPersistBuffers(device, count, byteLength) {
    return Array.from({ length: count }, () => device.createBuffer({
        size: byteLength,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    }));
}

/**
 * Renders one persistent-buffer frame through the real renderer, mirroring the Layer's
 * frame/read-index bookkeeping: ping-pong reads buffers[frame % 2] and writes the other,
 * while in-place reads and writes the single buffer.
 */
async function renderPersistFrame(harness, { source, buffers, randomAccess, frame, width = WIDTH, height = HEIGHT }) {
    const { renderer, device } = harness;
    renderer.resize(width, height);
    const readIndex = randomAccess ? frame % 2 : 0;
    const prev = buffers[readIndex];
    const current = randomAccess ? buffers[1 - readIndex] : buffers[0];
    const output = createLayerTexture(device, width, height, LAYER_TEXTURE_FORMAT);
    const indexBuffer = device.createBuffer({ size: SHADER_STAGE_UNIFORM_SIZE, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(indexBuffer, 0, encodeShaderStageUniform(0, 0, scanShaderParameters(source).parameters, true, frame));
    const pipeline = await renderer.getStrokePipeline(source);
    const stage = renderer.createPersistStageBindGroup(renderer.getBaseTexture(), indexBuffer, prev, current, randomAccess);
    renderer.beginFrame([0, 0], [0, 0], 0);
    renderer.beginRenderPass(output, harness.uniforms, true, pipeline, stage);
    renderer.drawStrokes(harness.strokeBindGroup, harness.spatial.getBindGroup());
    renderer.endRenderPass();
    renderer.endFrame(output);
    const pixels = await readTextureFloats(device, output, width, height);
    output.destroy();
    indexBuffer.destroy();
    return pixels;
}

function floatValues(bytes) {
    return new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / FLOAT_BYTES);
}

test('声明持久缓冲不改变层的可见输出', async () => {
    const harness = await createHarness();
    try {
        const body = `@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    return vec4f(position.x / ${WIDTH}.0, position.y / ${HEIGHT}.0, 0.25, 1.0);
}`;
        const declared = `/* @n1paper meta\nn1_persist_elements f32 canvas\n*/\n${body}`;
        const buffers = createPersistBuffers(harness.device, 1, WIDTH * HEIGHT * FLOAT_BYTES);
        harness.renderer.clearBuffer(buffers[0]);
        const declaredPixels = await renderPersistFrame(harness, { source: declared, buffers, randomAccess: false, frame: 0 });
        const { images, validationError } = await renderLayers(harness, [body], WIDTH, HEIGHT, 0, { floatPixels: true });
        expect(validationError).toBeNull();
        expect([...declaredPixels]).toEqual([...images[0]]);
    } finally { harness.destroy(); }
});

test('原地模式逐帧读取自己的元素、写回并读取持久帧号', async () => {
    const harness = await createHarness();
    try {
        const source = `/* @n1paper meta
n1_persist_elements f32 canvas
*/
@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let index = n1_persist_index(position.xy);
    let frame = n1_persist_frame();
    let value = n1_persist_read(index) + 1.0;
    n1_persist_write(index, value);
    return vec4f(value, f32(frame), 0.0, 1.0);
}`;
        const byteLength = WIDTH * HEIGHT * FLOAT_BYTES;
        const buffers = createPersistBuffers(harness.device, 1, byteLength);
        harness.renderer.clearBuffer(buffers[0]);
        for (let frame = 0; frame < 3; frame += 1) {
            const pixels = await renderPersistFrame(harness, { source, buffers, randomAccess: false, frame });
            expect(pixels[0]).toBeCloseTo(frame + 1, 3);
            expect(pixels[1]).toBeCloseTo(frame, 3);
        }
        const values = floatValues(await readBuffer(harness.device, buffers[0], byteLength));
        expect([...values].every((value) => Math.abs(value - 3) < 1e-4)).toBe(true);
    } finally { harness.destroy(); }
});

test('ping-pong 模式读取上一帧的其他单元并写入本帧', async () => {
    const harness = await createHarness();
    try {
        const size = 16;
        const source = `/* @n1paper meta
n1_persist_elements f32 ${size}
n1_persist_random_access bool true
*/
@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let index = u32(position.y) * 4u + u32(position.x);
    let value = n1_persist_read((index + 1u) % ${size}u) + 1.0;
    n1_persist_write(index, value);
    return vec4f(value, 0.0, 0.0, 1.0);
}`;
        const byteLength = size * FLOAT_BYTES;
        const buffers = createPersistBuffers(harness.device, 2, byteLength);
        const seed = new Float32Array(size);
        for (let index = 0; index < size; index += 1) seed[index] = index;
        harness.device.queue.writeBuffer(buffers[0], 0, seed);
        harness.renderer.clearBuffer(buffers[1]);

        // frame 0：prev = buffers[0]（seed），current = buffers[1]。
        await renderPersistFrame(harness, { source, buffers, randomAccess: true, frame: 0, width: 4, height: 4 });
        const first = floatValues(await readBuffer(harness.device, buffers[1], byteLength));
        expect([...first]).toEqual([...Array.from({ length: size }, (_, index) => seed[(index + 1) % size] + 1)]);

        // frame 1：交换后 prev = buffers[1]，current = buffers[0]。
        await renderPersistFrame(harness, { source, buffers, randomAccess: true, frame: 1, width: 4, height: 4 });
        const second = floatValues(await readBuffer(harness.device, buffers[0], byteLength));
        expect([...second]).toEqual([...Array.from({ length: size }, (_, index) => first[(index + 1) % size] + 1)]);
    } finally { harness.destroy(); }
});

test('越界读返回 0，越界写被丢弃', async () => {
    const harness = await createHarness();
    try {
        const source = `/* @n1paper meta
n1_persist_elements f32 canvas
*/
@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let index = n1_persist_index(position.xy);
    let out_of_bounds = n1_persist_read(0xFFFFFFF0u);
    n1_persist_write(0xFFFFFFF0u, 99.0);
    n1_persist_write(index, out_of_bounds + 1.0);
    return vec4f(out_of_bounds, 0.0, 0.0, 1.0);
}`;
        const byteLength = WIDTH * HEIGHT * FLOAT_BYTES;
        const buffers = createPersistBuffers(harness.device, 1, byteLength);
        harness.renderer.clearBuffer(buffers[0]);
        const pixels = await renderPersistFrame(harness, { source, buffers, randomAccess: false, frame: 0 });
        expect(pixels[0]).toBe(0);
        const values = floatValues(await readBuffer(harness.device, buffers[0], byteLength));
        // 越界写被丢弃：没有任何元素变成 99，所有有效单元都写入了 1。
        expect([...values].every((value) => value === 1)).toBe(true);
    } finally { harness.destroy(); }
});

test('失败帧语义：原地清零，ping-pong 保留内容并可重试', async () => {
    const harness = await createHarness();
    try {
        // 原地：成功一帧后失败无法回滚，清空 buffer 并重置帧号。
        const inplaceSource = `/* @n1paper meta
n1_persist_elements f32 canvas
*/
@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let index = n1_persist_index(position.xy);
    let value = n1_persist_read(index) + 1.0;
    n1_persist_write(index, value);
    return vec4f(value, 0.0, 0.0, 1.0);
}`;
        const byteLength = WIDTH * HEIGHT * FLOAT_BYTES;
        const inplace = createPersistBuffers(harness.device, 1, byteLength);
        harness.renderer.clearBuffer(inplace[0]);
        await renderPersistFrame(harness, { source: inplaceSource, buffers: inplace, randomAccess: false, frame: 0 });
        let values = floatValues(await readBuffer(harness.device, inplace[0], byteLength));
        expect([...values].every((value) => value === 1)).toBe(true);
        // Layer._handlePersistFailure → _resetPersist 对原地模式执行同一条清零路径。
        harness.renderer.clearBuffer(inplace[0]);
        values = floatValues(await readBuffer(harness.device, inplace[0], byteLength));
        expect([...values].every((value) => value === 0)).toBe(true);

        // ping-pong：成功一帧后失败不交换、不推进，内容保留；重试同一帧结果一致。
        const pingSource = `/* @n1paper meta
n1_persist_elements f32 16
n1_persist_random_access bool true
*/
@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let index = u32(position.y) * 4u + u32(position.x);
    n1_persist_write(index, f32(index) + 1.0);
    return vec4f(0.0, 0.0, 0.0, 1.0);
}`;
        const pingBytes = 16 * FLOAT_BYTES;
        const ping = createPersistBuffers(harness.device, 2, pingBytes);
        harness.renderer.clearBuffer(ping[0]);
        harness.renderer.clearBuffer(ping[1]);
        await renderPersistFrame(harness, { source: pingSource, buffers: ping, randomAccess: true, frame: 0, width: 4, height: 4 });
        const current = floatValues(await readBuffer(harness.device, ping[1], pingBytes));
        expect([...current]).toEqual([...Array.from({ length: 16 }, (_, index) => index + 1)]);
        // 失败帧不交换：readIndex 未推进，重试仍读 ping[0]、写 ping[1]，结果不变。
        await renderPersistFrame(harness, { source: pingSource, buffers: ping, randomAccess: true, frame: 0, width: 4, height: 4 });
        const retried = floatValues(await readBuffer(harness.device, ping[1], pingBytes));
        expect([...retried]).toEqual([...current]);
    } finally { harness.destroy(); }
});

test('重置后持久缓冲从零开始，不复用旧累积', async () => {
    const harness = await createHarness();
    try {
        const source = `/* @n1paper meta
n1_persist_elements f32 canvas
*/
@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let index = n1_persist_index(position.xy);
    let frame = n1_persist_frame();
    let value = n1_persist_read(index) + 1.0;
    n1_persist_write(index, value);
    return vec4f(value, f32(frame), 0.0, 1.0);
}`;
        const byteLength = WIDTH * HEIGHT * FLOAT_BYTES;
        const buffers = createPersistBuffers(harness.device, 1, byteLength);
        harness.renderer.clearBuffer(buffers[0]);
        for (let frame = 0; frame < 5; frame += 1) {
            await renderPersistFrame(harness, { source, buffers, randomAccess: false, frame });
        }
        let values = floatValues(await readBuffer(harness.device, buffers[0], byteLength));
        expect([...values].every((value) => value === 5)).toBe(true);
        // 重置走同一个入口：清空 buffer 并把帧号归零，下一帧从 1 重新累积。
        harness.renderer.clearBuffer(buffers[0]);
        const pixels = await renderPersistFrame(harness, { source, buffers, randomAccess: false, frame: 0 });
        expect(pixels[1]).toBeCloseTo(0, 3);
        values = floatValues(await readBuffer(harness.device, buffers[0], byteLength));
        expect([...values].every((value) => value === 1)).toBe(true);
    } finally { harness.destroy(); }
});
