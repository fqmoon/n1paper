// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { test } from 'vitest';
import { createHarness, createLayerTexture } from '../src/test-support/render-harness.mjs';
import { EXISTING_FRAGMENT_STORAGE_BUFFERS, LAYER_TEXTURE_FORMAT } from '../src/webgpu-renderer.ts';
import { encodeShaderStageUniform, SHADER_STAGE_UNIFORM_SIZE } from '../src/shader-stage-uniform.ts';
import { PERSIST_ELEMENT_SIZES, scanShaderParameters } from '../src/shader-abi.ts';

// 最小性能基准，不属于正式测试套件。在有真 WebGPU 的机器上运行：
//
//   cd packages/sdk
//   npx vitest run --config vitest.benchmark.config.mjs
//
// 无可用 GPU 时只报告“未取得计时”，不崩溃、不输出假数字。详见同目录 README.md。

const WIDTH = 128;
const HEIGHT = 128;
const MEASURED_FRAMES = 64;
const WARMUP_FRAMES = 8;
const GPU_TIMEOUT_MS = 30000;
const TEXTURE_BYTES_PER_PIXEL = 8;

const BUFFER_SOURCE = (randomAccess, element = 'vec4f') => `/* @n1paper meta
n1_persist_elements ${element} canvas
${randomAccess ? 'n1_persist_random_access bool true\n' : ''}*/
@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let index = n1_persist_index(position.xy);
    let accumulated = n1_persist_read(index) + ${element}(1.0);
    n1_persist_write(index, accumulated);
    return ${element === 'vec4f' ? 'accumulated' : 'vec4f(accumulated, 0.0, 1.0)'};
}`;

// 纹理 ping-pong 把累积放在本层上一帧的颜色输出里，而不是 storage buffer。
const TEXTURE_PINGPONG_SOURCE = `@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let previous = n1_previous_color(position.xy);
    return previous + vec4f(1.0);
}`;

function describeError(error) {
    return error instanceof Error ? error.message : String(error);
}

function describeAdapter(adapter) {
    const info = adapter?.info ?? {};
    return {
        vendor: info.vendor ?? 'unknown',
        architecture: info.architecture ?? 'unknown',
        device: info.device ?? 'unknown',
        description: info.description ?? '',
    };
}

function describeLimits(limits) {
    return {
        maxStorageBuffersPerShaderStage: limits.maxStorageBuffersPerShaderStage,
        maxStorageBufferBindingSize: limits.maxStorageBufferBindingSize,
        maxBufferSize: limits.maxBufferSize,
    };
}

function createStorageBuffer(device, byteLength) {
    return device.createBuffer({
        size: byteLength,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
}

function createUniformBuffer(device) {
    return device.createBuffer({
        size: SHADER_STAGE_UNIFORM_SIZE,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
}

async function waitForGpu(device, timeoutMs = GPU_TIMEOUT_MS) {
    let timer;
    const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`GPU work did not finish within ${timeoutMs}ms`)), timeoutMs);
    });
    try {
        await Promise.race([device.queue.onSubmittedWorkDone(), timeout]);
    } finally {
        clearTimeout(timer);
    }
}

/** Warms up, then times a batch of frames and returns the average wall time per frame. */
async function measureFrames(device, renderFrame, { frames, warmup }) {
    for (let frame = 0; frame < warmup; frame += 1) renderFrame(frame);
    await waitForGpu(device);
    const start = performance.now();
    for (let frame = 0; frame < frames; frame += 1) renderFrame(warmup + frame);
    await waitForGpu(device);
    return (performance.now() - start) / frames;
}

async function measureBufferVariant(harness, { width, height, frames, warmup, randomAccess, element = 'vec4f', name }) {
    const { renderer, device } = harness;
    const source = BUFFER_SOURCE(randomAccess, element);
    renderer.resize(width, height);
    const byteLength = width * height * PERSIST_ELEMENT_SIZES[element];
    const buffers = randomAccess
        ? [createStorageBuffer(device, byteLength), createStorageBuffer(device, byteLength)]
        : [createStorageBuffer(device, byteLength)];
    for (const buffer of buffers) renderer.clearBuffer(buffer);
    const output = createLayerTexture(device, width, height, LAYER_TEXTURE_FORMAT);
    const indexBuffer = createUniformBuffer(device);
    const pipeline = await renderer.getStrokePipeline(source);
    const bindGroups = randomAccess
        ? [
            renderer.createPersistStageBindGroup(renderer.getBaseTexture(), indexBuffer, buffers[0], buffers[1], true),
            renderer.createPersistStageBindGroup(renderer.getBaseTexture(), indexBuffer, buffers[1], buffers[0], true),
        ]
        : [renderer.createPersistStageBindGroup(renderer.getBaseTexture(), indexBuffer, buffers[0], buffers[0], false)];
    const renderFrame = (frame) => {
        device.queue.writeBuffer(indexBuffer, 0, encodeShaderStageUniform(0, 0, scanShaderParameters(source).parameters, true, frame));
        renderer.beginFrame([0, 0], [0, 0], 0);
        renderer.beginRenderPass(output, harness.uniforms, true, pipeline, bindGroups[randomAccess ? frame % 2 : 0]);
        renderer.drawStrokes(harness.strokeBindGroup, harness.spatial.getBindGroup());
        renderer.endRenderPass();
        renderer.endFrame(output);
    };
    const msPerFrame = await measureFrames(device, renderFrame, { frames, warmup });
    output.destroy();
    indexBuffer.destroy();
    for (const buffer of buffers) buffer.destroy();
    return {
        name: name ?? (randomAccess ? 'buffer-pingpong' : 'buffer-inplace'),
        element,
        bytesPerPixel: PERSIST_ELEMENT_SIZES[element],
        storageBuffers: EXISTING_FRAGMENT_STORAGE_BUFFERS + (randomAccess ? 2 : 1),
        msPerFrame,
    };
}

async function measureTextureVariant(harness, { width, height, frames, warmup }) {
    const { renderer, device } = harness;
    const source = TEXTURE_PINGPONG_SOURCE;
    renderer.resize(width, height);
    const textures = [
        createLayerTexture(device, width, height, LAYER_TEXTURE_FORMAT),
        createLayerTexture(device, width, height, LAYER_TEXTURE_FORMAT),
    ];
    const indexBuffer = createUniformBuffer(device);
    const pipeline = await renderer.getStrokePipeline(source);
    const bindGroups = [
        renderer.createStageBindGroup(textures[0], indexBuffer),
        renderer.createStageBindGroup(textures[1], indexBuffer),
    ];
    const renderFrame = (frame) => {
        const readIndex = frame % 2;
        const writeIndex = 1 - readIndex;
        device.queue.writeBuffer(indexBuffer, 0, encodeShaderStageUniform(0, 0, scanShaderParameters(source).parameters, true, frame));
        renderer.beginFrame([0, 0], [0, 0], 0);
        renderer.beginRenderPass(textures[writeIndex], harness.uniforms, true, pipeline, bindGroups[readIndex]);
        renderer.drawStrokes(harness.strokeBindGroup, harness.spatial.getBindGroup());
        renderer.endRenderPass();
        renderer.endFrame(textures[writeIndex]);
    };
    const msPerFrame = await measureFrames(device, renderFrame, { frames, warmup });
    for (const texture of textures) texture.destroy();
    indexBuffer.destroy();
    return { name: 'texture-pingpong', bytesPerPixel: TEXTURE_BYTES_PER_PIXEL, storageBuffers: EXISTING_FRAGMENT_STORAGE_BUFFERS, msPerFrame };
}

/**
 * Runs the minimal persistent-buffer performance benchmark. Returns `{ available: false, reason }`
 * when WebGPU is missing or real rendering fails, so callers can report the absence without
 * fabricating timings.
 */
export async function runPersistBenchmark({ width = WIDTH, height = HEIGHT, frames = MEASURED_FRAMES, warmup = WARMUP_FRAMES } = {}) {
    if (!navigator.gpu) return { available: false, reason: 'navigator.gpu is unavailable' };
    let harness;
    try {
        harness = await createHarness();
    } catch (error) {
        return { available: false, reason: `WebGPU harness unavailable: ${describeError(error)}` };
    }
    try {
        const adapter = await navigator.gpu.requestAdapter();
        return {
            available: true,
            adapter: describeAdapter(adapter),
            limits: describeLimits(harness.device.limits),
            width,
            height,
            frames,
            warmup,
            results: [
                await measureBufferVariant(harness, { width, height, frames, warmup, randomAccess: false }),
                await measureBufferVariant(harness, { width, height, frames, warmup, randomAccess: false, element: 'vec2f', name: 'buffer-inplace-f16-parity' }),
                await measureBufferVariant(harness, { width, height, frames, warmup, randomAccess: true }),
                await measureTextureVariant(harness, { width, height, frames, warmup }),
            ],
            note: 'msPerFrame 是每帧 wall time（含 CPU 编码与 GPU 执行），不是 GPU-only 计时；buffer-inplace 与 buffer-pingpong 每像素 16 字节，buffer-inplace-f16-parity 与 texture-pingpong 每像素 8 字节。',
        };
    } catch (error) {
        return { available: false, reason: `WebGPU rendering failed: ${describeError(error)}` };
    } finally {
        harness.destroy();
    }
}

test('storage buffer 与 texture ping-pong 逐帧累积耗时（基准，不并入 CI）', async () => {
    const report = await runPersistBenchmark();
    if (!report.available) {
        console.warn(`[persist-benchmark] 未取得计时：${report.reason}`);
        return;
    }
    console.info(`[persist-benchmark] ${JSON.stringify(report)}`);
});
