// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { WebGPURenderer } from './webgpu-renderer.ts';

let device;
let context;
let texture;
let baseTexture;
let pass;
let encoder;
let canvas;
let resolveDeviceLost;

function createRenderer() {
    const lost = new Promise((resolve) => { resolveDeviceLost = resolve; });
    texture = { createView: vi.fn(() => ({})) };
    baseTexture = { createView: vi.fn(() => ({ baseView: true })), destroy: vi.fn() };
    pass = { draw: vi.fn(), end: vi.fn(), setBindGroup: vi.fn(), setPipeline: vi.fn() };
    encoder = {
        beginRenderPass: vi.fn(() => pass),
        copyTextureToTexture: vi.fn(),
        finish: vi.fn(() => ({})),
    };
    device = {
        lost,
        createBindGroup: vi.fn(() => ({})),
        createBindGroupLayout: vi.fn(() => ({})),
        createBuffer: vi.fn(() => ({ destroy: vi.fn() })),
        createCommandEncoder: vi.fn(() => encoder),
        createPipelineLayout: vi.fn(() => ({})),
        createTexture: vi.fn(() => baseTexture),
        createRenderPipeline: vi.fn(() => ({})),
        createRenderPipelineAsync: vi.fn(async () => ({})),
        createSampler: vi.fn(() => ({})),
        createShaderModule: vi.fn(() => ({ getCompilationInfo: vi.fn(async () => ({ messages: [] })) })),
        destroy: vi.fn(),
        queue: { submit: vi.fn(), writeBuffer: vi.fn(), writeTexture: vi.fn() },
    };
    context = { configure: vi.fn(), getCurrentTexture: vi.fn(() => texture), unconfigure: vi.fn() };
    canvas = { getContext: vi.fn(() => context), height: 100, width: 100 };
    return new WebGPURenderer(canvas);
}

function pointerWriteIn(callList, pointerBuffer) {
    return callList.find(([buffer]) => buffer === pointerBuffer);
}

beforeEach(() => {
    vi.stubGlobal('GPUShaderStage', { FRAGMENT: 1, VERTEX: 2 });
    vi.stubGlobal('GPUBufferUsage', { COPY_DST: 1, UNIFORM: 2 });
    vi.stubGlobal('GPUTextureUsage', { COPY_DST: 1, RENDER_ATTACHMENT: 2, TEXTURE_BINDING: 4 });
    vi.stubGlobal('navigator', {
        gpu: {
            requestAdapter: vi.fn(async () => ({ limits: { maxStorageBuffersPerShaderStage: 16, maxStorageBuffersInFragmentStage: 16 }, requestDevice: vi.fn(async () => device) })),
        },
    });
});

afterEach(() => vi.unstubAllGlobals());

test('allocates one 32-byte shared input uniform and refreshes it once per frame', async () => {
    const renderer = createRenderer();
    await renderer.init();

    const allocation = device.createBuffer.mock.calls.find(([descriptor]) => descriptor.label === 'rendererPointerUniform');
    expect(allocation[0]).toEqual({
        label: 'rendererPointerUniform',
        size: 32,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });

    renderer.beginFrame([0, 0], [0, 0], 0, {
        x: 1.5, y: -2.25, device: 3, action: 2, toolType: 2, toolSize: 0.003,
    });
    const writes = device.queue.writeBuffer.mock.calls.filter(([buffer]) => buffer === renderer._pointerUniBuf);
    expect(writes).toHaveLength(1);
    expect(writes[0][1]).toBe(0);
    const bytes = new Uint8Array(writes[0][2]);
    expect(bytes.byteLength).toBe(32);
    const view = new DataView(bytes.buffer);
    expect(view.getFloat32(0, true)).toBe(1.5);
    expect(view.getFloat32(4, true)).toBe(-2.25);
    expect(view.getUint32(8, true)).toBe(3);
    expect(view.getUint32(12, true)).toBe(2);
    expect(view.getUint32(16, true)).toBe(2);
    expect(view.getFloat32(20, true)).toBeCloseTo(0.003, 6);
    expect([...bytes.subarray(24)]).toEqual(new Array(8).fill(0));
    renderer.endFrame();
    renderer.destroy();
});

test('uploads an all-zero snapshot when no pointer state is supplied', async () => {
    const renderer = createRenderer();
    await renderer.init();

    renderer.beginFrame();
    const write = pointerWriteIn(device.queue.writeBuffer.mock.calls, renderer._pointerUniBuf);
    expect(write).toBeDefined();
    expect([...new Uint8Array(write[2])]).toEqual(new Array(32).fill(0));
    renderer.endFrame();
    renderer.destroy();
});

test('each Layer bind group references the renderer-owned pointer buffer at binding 3', async () => {
    const renderer = createRenderer();
    await renderer.init();

    renderer.createLayerUniformBindGroup({}, {});
    const [descriptor] = device.createBindGroup.mock.calls.at(-1);
    expect(descriptor.entries.at(-1)).toEqual({ binding: 3, resource: { buffer: renderer._pointerUniBuf } });
    renderer.destroy();
});

test('initialization failure releases the pointer uniform created before the failing step', async () => {
    const renderer = createRenderer();
    device.createRenderPipeline.mockImplementation(() => { throw new Error('pipeline failed'); });

    await expect(renderer.init()).rejects.toThrow('pipeline failed');
    expect(renderer._pointerUniBuf).toBeDefined();
    expect(renderer._pointerUniBuf.destroy).toHaveBeenCalledOnce();
});

test('destroy releases the pointer uniform exactly once', async () => {
    const renderer = createRenderer();
    await renderer.init();
    const pointerBuffer = renderer._pointerUniBuf;

    renderer.destroy();
    expect(pointerBuffer.destroy).toHaveBeenCalledOnce();
    renderer.destroy();
    expect(pointerBuffer.destroy).toHaveBeenCalledOnce();
});
