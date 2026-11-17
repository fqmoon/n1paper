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

function createPersistBuffer(device, byteLength) {
    return device.createBuffer({
        size: byteLength,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    });
}

/**
 * Renders one persistent-buffer frame through the real renderer. Ping-pong reads one half of
 * the single buffer and writes the other; `half` selects the read half and defaults to frame % 2.
 */
async function renderPersistFrame(harness, { source, buffer, randomAccess, frame, half, width = WIDTH, height = HEIGHT }) {
    const { renderer, device } = harness;
    renderer.resize(width, height);
    const readHalf = randomAccess ? (half ?? (frame % 2)) : 0;
    const output = createLayerTexture(device, width, height, LAYER_TEXTURE_FORMAT);
    const indexBuffer = device.createBuffer({ size: SHADER_STAGE_UNIFORM_SIZE, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const parameters = scanShaderParameters(source).parameters;
    const hasPixel = parameters.n1_persist_pixel !== null;
    const hasMemory = parameters.n1_persist_memory !== null;
    device.queue.writeBuffer(indexBuffer, 0, encodeShaderStageUniform(
        0, 0, parameters, true, hasPixel ? frame : 0, readHalf, hasMemory ? frame : 0,
    ));
    const pipeline = await renderer.getStrokePipeline(source);
    const stage = renderer.createPersistStageBindGroup(renderer.getBaseTexture(), indexBuffer, buffer, randomAccess);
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
        const buffer = createPersistBuffer(harness.device, WIDTH * HEIGHT * FLOAT_BYTES);
        harness.renderer.clearBuffer(buffer);
        const declaredPixels = await renderPersistFrame(harness, { source: declared, buffer, randomAccess: false, frame: 0 });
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
        const buffer = createPersistBuffer(harness.device, byteLength);
        harness.renderer.clearBuffer(buffer);
        for (let frame = 0; frame < 3; frame += 1) {
            const pixels = await renderPersistFrame(harness, { source, buffer, randomAccess: false, frame });
            expect(pixels[0]).toBeCloseTo(frame + 1, 3);
            expect(pixels[1]).toBeCloseTo(frame, 3);
        }
        const values = floatValues(await readBuffer(harness.device, buffer, byteLength));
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
        const buffer = createPersistBuffer(harness.device, byteLength * 2);
        const seed = new Float32Array(size);
        for (let index = 0; index < size; index += 1) seed[index] = index;
        harness.renderer.clearBuffer(buffer);
        harness.device.queue.writeBuffer(buffer, 0, seed);

        // 半区 0：读前半（seed），写后半。前半不被本帧写入覆盖。
        await renderPersistFrame(harness, { source, buffer, randomAccess: true, frame: 0, half: 0, width: 4, height: 4 });
        const first = floatValues(await readBuffer(harness.device, buffer, byteLength * 2));
        const written = first.slice(size);
        expect([...first.slice(0, size)]).toEqual([...seed]);
        expect([...written]).toEqual([...Array.from({ length: size }, (_, index) => seed[(index + 1) % size] + 1)]);

        // 半区 1：读后半，写前半。后半保持上一帧的结果。
        await renderPersistFrame(harness, { source, buffer, randomAccess: true, frame: 1, half: 1, width: 4, height: 4 });
        const second = floatValues(await readBuffer(harness.device, buffer, byteLength * 2));
        expect([...second.slice(size)]).toEqual([...written]);
        expect([...second.slice(0, size)]).toEqual([...Array.from({ length: size }, (_, index) => written[(index + 1) % size] + 1)]);
    } finally { harness.destroy(); }
});

test('ping-pong 越界索引不会落到另一半', async () => {
    const harness = await createHarness();
    try {
        const size = 16;
        const source = `/* @n1paper meta
n1_persist_elements f32 ${size}
n1_persist_random_access bool true
*/
@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let spill = n1_persist_read(${size}u);
    n1_persist_write(${size}u, 99.0);
    let index = u32(position.y) * 4u + u32(position.x);
    if (index == 1u) { n1_persist_write(index, spill + 1.0); }
    return vec4f(spill, 0.0, 0.0, 1.0);
}`;
        // 哨兵放在写半区的第一格。合法写入只碰下一格，越界索引若折进另一半就会覆盖哨兵或把它读出来。
        const byteLength = size * FLOAT_BYTES;
        const buffer = createPersistBuffer(harness.device, byteLength * 2);
        harness.renderer.clearBuffer(buffer);
        harness.device.queue.writeBuffer(buffer, byteLength, new Float32Array([3]));
        const pixels = await renderPersistFrame(harness, { source, buffer, randomAccess: true, frame: 0, half: 0, width: 4, height: 4 });
        expect(pixels[0]).toBe(0);
        const stored = floatValues(await readBuffer(harness.device, buffer, byteLength * 2));
        expect([...stored.slice(0, size)].every((value) => value === 0)).toBe(true);
        expect(stored[size]).toBe(3);
        expect(stored[size + 1]).toBe(1);
        expect([...stored.slice(size + 2)].every((value) => value === 0)).toBe(true);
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
        const buffer = createPersistBuffer(harness.device, byteLength);
        harness.renderer.clearBuffer(buffer);
        const pixels = await renderPersistFrame(harness, { source, buffer, randomAccess: false, frame: 0 });
        expect(pixels[0]).toBe(0);
        const values = floatValues(await readBuffer(harness.device, buffer, byteLength));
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
        const inplace = createPersistBuffer(harness.device, byteLength);
        harness.renderer.clearBuffer(inplace);
        await renderPersistFrame(harness, { source: inplaceSource, buffer: inplace, randomAccess: false, frame: 0 });
        let values = floatValues(await readBuffer(harness.device, inplace, byteLength));
        expect([...values].every((value) => value === 1)).toBe(true);
        // Layer._handlePersistFailure → _resetPersist 对原地模式执行同一条清零路径。
        harness.renderer.clearBuffer(inplace);
        values = floatValues(await readBuffer(harness.device, inplace, byteLength));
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
        const ping = createPersistBuffer(harness.device, pingBytes * 2);
        harness.renderer.clearBuffer(ping);
        await renderPersistFrame(harness, { source: pingSource, buffer: ping, randomAccess: true, frame: 0, half: 0, width: 4, height: 4 });
        const stored = floatValues(await readBuffer(harness.device, ping, pingBytes * 2));
        expect([...stored.slice(0, 16)].every((value) => value === 0)).toBe(true);
        expect([...stored.slice(16)]).toEqual([...Array.from({ length: 16 }, (_, index) => index + 1)]);
        // 失败帧不交换半区：重试仍读前半、写后半，两半都不变。
        await renderPersistFrame(harness, { source: pingSource, buffer: ping, randomAccess: true, frame: 0, half: 0, width: 4, height: 4 });
        const retried = floatValues(await readBuffer(harness.device, ping, pingBytes * 2));
        expect([...retried]).toEqual([...stored]);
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
        const buffer = createPersistBuffer(harness.device, byteLength);
        harness.renderer.clearBuffer(buffer);
        for (let frame = 0; frame < 5; frame += 1) {
            await renderPersistFrame(harness, { source, buffer, randomAccess: false, frame });
        }
        let values = floatValues(await readBuffer(harness.device, buffer, byteLength));
        expect([...values].every((value) => value === 5)).toBe(true);
        // 重置走同一个入口：清空 buffer 并把帧号归零，下一帧从 1 重新累积。
        harness.renderer.clearBuffer(buffer);
        const pixels = await renderPersistFrame(harness, { source, buffer, randomAccess: false, frame: 0 });
        expect(pixels[1]).toBeCloseTo(0, 3);
        values = floatValues(await readBuffer(harness.device, buffer, byteLength));
        expect([...values].every((value) => value === 1)).toBe(true);
    } finally { harness.destroy(); }
});
