// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { WebGPURenderer } from './webgpu-renderer.ts';
import { ShaderCompilationError } from './shader-abi.ts';

let device;
let context;
let texture;
let baseTexture;
let pass;
let encoder;
let canvas;
let resolveDeviceLost;

function createRenderer(onDeviceLost) {
  const lost = new Promise((resolve) => { resolveDeviceLost = resolve; });
  texture = { createView: vi.fn(() => ({})) };
  baseTexture = { createView: vi.fn(() => ({ baseView: true })), destroy: vi.fn() };
  pass = {
    draw: vi.fn(),
    end: vi.fn(),
    setBindGroup: vi.fn(),
    setPipeline: vi.fn(),
  };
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
  context = {
    configure: vi.fn(),
    getCurrentTexture: vi.fn(() => texture),
    unconfigure: vi.fn(),
  };
  canvas = { getContext: vi.fn(() => context), height: 100, width: 100 };
  return new WebGPURenderer(canvas, onDeviceLost);
}

beforeEach(() => {
  vi.stubGlobal('GPUShaderStage', { FRAGMENT: 1, VERTEX: 2 });
  vi.stubGlobal('GPUBufferUsage', { COPY_DST: 1, UNIFORM: 2 });
  vi.stubGlobal('GPUTextureUsage', { COPY_DST: 1, RENDER_ATTACHMENT: 2, TEXTURE_BINDING: 4 });
  vi.stubGlobal('navigator', {
    gpu: {
      getPreferredCanvasFormat: vi.fn(() => 'rgba8unorm'),
      requestAdapter: vi.fn(async () => ({ requestDevice: vi.fn(async () => device) })),
    },
  });
});

afterEach(() => vi.unstubAllGlobals());

test('rejects use before initialization and after destruction', async () => {
  const renderer = createRenderer();

  expect(() => renderer.beginFrame()).toThrow('has not been initialized');
  renderer.destroy();
  expect(() => renderer.destroy()).not.toThrow();
  expect(() => renderer.resize(100, 100)).toThrow('has been destroyed');
  await expect(renderer.init()).rejects.toThrow('has been destroyed');
});

test('enforces frame and render pass ordering', async () => {
  const renderer = createRenderer();
  await renderer.init();

  expect(() => renderer.endFrame()).toThrow('No active render frame');
  renderer.beginFrame();
  expect(() => renderer.beginFrame()).toThrow('already active');
  expect(() => renderer.drawStrokes({})).toThrow('No active render pass');
  renderer.beginRenderPass(texture, {});
  expect(pass.setPipeline).toHaveBeenLastCalledWith(renderer.sdfPipeline);
  expect(pass.setBindGroup).toHaveBeenCalledWith(3, device.createBindGroup.mock.results[0].value);
  expect(() => renderer.endFrame()).toThrow('render pass is active');
  renderer.drawStrokes({});
  renderer.endRenderPass();
  expect(() => renderer.endRenderPass()).toThrow('No active render pass');
  renderer.endFrame();

  expect(pass.draw).toHaveBeenCalledWith(4);
  expect(device.queue.submit).toHaveBeenCalledTimes(1);
  renderer.destroy();
});

test('creates and releases a transparent base texture and default stage binding', async () => {
  const renderer = createRenderer();
  await renderer.init();

  expect(renderer.getBaseTexture()).toBe(baseTexture);
  expect(context.configure).toHaveBeenCalledWith(expect.objectContaining({ alphaMode: 'premultiplied' }));
  expect(device.createTexture).toHaveBeenCalledWith({
    label: 'rendererBaseTexture',
    size: { width: 1, height: 1, depthOrArrayLayers: 1 },
    format: 'rgba8unorm',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  expect(device.queue.writeTexture).toHaveBeenCalledWith(
    { texture: baseTexture },
    new Uint8Array([0, 0, 0, 0]),
    { bytesPerRow: 4, rowsPerImage: 1 },
    { width: 1, height: 1, depthOrArrayLayers: 1 },
  );
  expect(device.createPipelineLayout.mock.calls[0][0].bindGroupLayouts).toHaveLength(4);

  const defaultIndexBuffer = device.createBuffer.mock.results[2].value;
  renderer.destroy();
  expect(baseTexture.destroy).toHaveBeenCalledOnce();
  expect(defaultIndexBuffer.destroy).toHaveBeenCalledOnce();
});

test('clearCanvasTransparent records a transparent full-canvas clear inside the active frame', async () => {
  const renderer = createRenderer();
  await renderer.init();

  renderer.beginFrame();
  renderer.clearCanvasTransparent();
  expect(encoder.beginRenderPass).toHaveBeenCalledWith({
    colorAttachments: [{
      view: texture.createView.mock.results.at(-1)?.value,
      clearValue: { r: 0, g: 0, b: 0, a: 0 },
      loadOp: 'clear',
      storeOp: 'store',
    }],
  });
  expect(pass.end).toHaveBeenCalledOnce();
  renderer.endFrame(null);
  renderer.destroy();
});

test('creates stage bind groups with previous texture, sampler, and layer index uniform', async () => {
  const renderer = createRenderer();
  await renderer.init();
  const view = { previous: true };
  const inputTexture = { createView: vi.fn(() => view) };
  const indexBuffer = { index: true };

  renderer.createStageBindGroup(inputTexture, indexBuffer);

  const descriptor = device.createBindGroup.mock.calls.at(-1)[0];
  expect(descriptor.layout).toBe(renderer._stageLayout);
  expect(descriptor.entries).toEqual([
    { binding: 0, resource: view },
    { binding: 1, resource: renderer._sampler },
    { binding: 2, resource: { buffer: indexBuffer } },
  ]);
  renderer.destroy();
});

test('binds the parameter buffer at group 1 binding 2', async () => {
  const renderer = createRenderer();
  await renderer.init();
  const view = { view: true };
  const parameterBuffer = { parameters: true };

  renderer.createLayerUniformBindGroup(view, parameterBuffer);

  const [descriptor] = device.createBindGroup.mock.calls.at(-1);
  expect(descriptor.layout).toBe(renderer._uniformLayout);
  expect(descriptor.entries).toEqual([
    { binding: 0, resource: { buffer: renderer._sceneUniBuf } },
    { binding: 1, resource: { buffer: view } },
    { binding: 2, resource: { buffer: parameterBuffer } },
    { binding: 3, resource: { buffer: renderer._pointerUniBuf } },
  ]);
  renderer.destroy();
});

test('writes independent real and animation times at the Scene Uniform 8-byte offset', async () => {
  const renderer = createRenderer();
  await renderer.init();

  renderer.beginFrame([0x89abcdef, 0x01234567], [127, 1], -1);
  const write = device.queue.writeBuffer.mock.calls.at(-3);
  expect(write[0]).toBe(renderer._sceneUniBuf);
  expect(write[1]).toBe(8);
  expect([...write[2]]).toEqual([0x89abcdef, 0x01234567, 127, 1]);
  const playbackWrite = device.queue.writeBuffer.mock.calls.at(-2);
  expect(playbackWrite.slice(0, 2)).toEqual([renderer._sceneUniBuf, 24]);
  const playback = new DataView(playbackWrite[2]);
  expect(playback.getFloat32(0, true)).toBe(-1);
  expect(playback.getUint32(4, true)).toBe(0);
  renderer.endFrame();
  renderer.destroy();
});

test('selects a stroke pipeline for a render pass', async () => {
  const renderer = createRenderer();
  await renderer.init();
  renderer.beginFrame();

  const selectedPipeline = {};
  const selectedStageBindGroup = {};
  renderer.beginRenderPass(texture, {}, false, selectedPipeline, selectedStageBindGroup);
  expect(pass.setPipeline).toHaveBeenCalledWith(selectedPipeline);
  expect(pass.setBindGroup).toHaveBeenCalledWith(3, selectedStageBindGroup);
  renderer.endRenderPass();
  renderer.endFrame();
  renderer.destroy();
});

test('caches pipelines by complete source and does not cache failed candidates', async () => {
  const renderer = createRenderer();
  await renderer.init();

  const source = '@fragment fn n1_fragment_main() -> @location(0) vec4f { return vec4f(1.0); }';
  const first = await renderer.getStrokePipeline(source);
  expect(device.createRenderPipelineAsync.mock.calls[0][0].vertex.entryPoint)
    .toBe('n1_internal_fullscreen_vertex_main');
  expect(await renderer.getStrokePipeline(source)).toBe(first);

  device.createRenderPipelineAsync.mockRejectedValueOnce(new Error('candidate failed'));
  let candidateError;
  try {
    await renderer.getStrokePipeline('shader B');
  } catch (error) {
    candidateError = error;
  }
  expect(candidateError).toBeInstanceOf(ShaderCompilationError);
  expect(candidateError.diagnostics).toEqual([{ line: null, column: null, message: 'candidate failed' }]);
  const recovered = await renderer.getStrokePipeline('shader B');
  expect(recovered).not.toBe(first);
  expect(await renderer.getStrokePipeline('shader B')).toBe(recovered);
  renderer.destroy();
});

test('publishes real device loss diagnostics and rejects rendering afterwards', async () => {
  const onDeviceLost = vi.fn();
  const renderer = createRenderer(onDeviceLost);
  await renderer.init();

  resolveDeviceLost({ reason: 'unknown', message: 'GPU reset by the driver' });
  await Promise.resolve();

  expect(onDeviceLost).toHaveBeenCalledOnce();
  expect(onDeviceLost).toHaveBeenCalledWith({ reason: 'unknown', message: 'GPU reset by the driver' });
  expect(() => renderer.beginFrame()).toThrow('WebGPU device has been lost');
  renderer.destroy();
});

test('does not publish device loss caused by intentional destruction', async () => {
  const onDeviceLost = vi.fn();
  const renderer = createRenderer(onDeviceLost);
  await renderer.init();

  renderer.destroy();
  resolveDeviceLost({ reason: 'destroyed', message: 'Device was destroyed' });
  await Promise.resolve();

  expect(onDeviceLost).not.toHaveBeenCalled();
});

test('destroys acquired resources when initialization fails', async () => {
  const renderer = createRenderer();
  device.createRenderPipeline.mockImplementation(() => { throw new Error('pipeline failed'); });

  await expect(renderer.init()).rejects.toThrow('pipeline failed');
  expect(context.unconfigure).toHaveBeenCalledTimes(1);
  expect(device.destroy).toHaveBeenCalledTimes(1);
  expect(() => renderer.beginFrame()).toThrow('has been destroyed');
});

test('destroy releases ready renderer resources even when a tracked resource fails', async () => {
  const renderer = createRenderer();
  await renderer.init();
  renderer.resources.add({ destroy: () => { throw new Error('tracked resource failed'); } });

  expect(() => renderer.destroy()).toThrow('tracked resource failed');
  expect(context.unconfigure).toHaveBeenCalledTimes(1);
  expect(device.destroy).toHaveBeenCalledTimes(1);
  expect(() => renderer.beginFrame()).toThrow('has been destroyed');
});

test.each(['destroy', 'loss'])('readback 中的 %s 立即 reject 并销毁 buffer', async (action) => {
  const renderer = createRenderer();
  await renderer.init();
  vi.stubGlobal('GPUMapMode', { READ: 1 });
  const readBuffer = { mapAsync: vi.fn(() => new Promise(() => {})), destroy: vi.fn() };
  device.createBuffer.mockReturnValueOnce(readBuffer);
  device.pushErrorScope = vi.fn();
  device.popErrorScope = vi.fn(async () => null);
  encoder.copyTextureToBuffer = vi.fn();
  const capture = renderer.captureImage({ format: 'rgba8unorm' }, 73, 41);
  expect(encoder.copyTextureToBuffer).toHaveBeenCalledOnce();
  if (action === 'destroy') renderer.destroy();
  else {
    resolveDeviceLost({ reason: 'unknown', message: 'lost' });
    await Promise.resolve();
  }
  await expect(capture).rejects.toThrow(action === 'destroy' ? 'destroyed' : 'lost');
  expect(readBuffer.destroy).toHaveBeenCalledOnce();
  renderer.destroy();
});

test('destroy 后迟到生成的 bitmap 关闭，不 resolve 给调用方', async () => {
  const renderer = createRenderer();
  await renderer.init();
  let resolveBitmap;
  const bitmap = { close: vi.fn() };
  vi.stubGlobal('createImageBitmap', vi.fn(() => new Promise((resolve) => { resolveBitmap = resolve; })));
  const capture = renderer.captureImage(null, 5, 3);
  await Promise.resolve();
  expect(createImageBitmap).toHaveBeenCalledOnce();
  renderer.destroy();
  await expect(capture).rejects.toThrow('destroyed');
  resolveBitmap(bitmap);
  await Promise.resolve();
  expect(bitmap.close).toHaveBeenCalledOnce();
});

test('readback map 失败释放 buffer，不生成 bitmap', async () => {
  const renderer = createRenderer();
  await renderer.init();
  vi.stubGlobal('GPUMapMode', { READ: 1 });
  const readBuffer = { mapAsync: vi.fn(async () => { throw new Error('map failed'); }), destroy: vi.fn() };
  device.createBuffer.mockReturnValueOnce(readBuffer);
  device.pushErrorScope = vi.fn();
  device.popErrorScope = vi.fn(async () => null);
  encoder.copyTextureToBuffer = vi.fn();
  await expect(renderer.captureImage({ format: 'bgra8unorm' }, 73, 41)).rejects.toThrow('map failed');
  expect(readBuffer.destroy).toHaveBeenCalledOnce();
  renderer.destroy();
});

test.each(['rgba8unorm', 'bgra8unorm'])('%s readback 解行对齐并还原预乘 alpha，透明像素归零', async (format) => {
  const renderer = createRenderer();
  await renderer.init();
  vi.stubGlobal('GPUMapMode', { READ: 1 });
  const padded = new Uint8Array(512);
  padded.set(format === 'rgba8unorm' ? [64, 32, 16, 128] : [16, 32, 64, 128]);
  padded.set([99, 88, 77, 0], 4);
  padded.set([255, 255, 255, 255], 256);
  const readBuffer = {
    mapAsync: vi.fn(async () => undefined),
    getMappedRange: () => padded.buffer,
    unmap: vi.fn(), destroy: vi.fn(),
  };
  device.createBuffer.mockReturnValueOnce(readBuffer);
  device.pushErrorScope = vi.fn();
  device.popErrorScope = vi.fn(async () => null);
  encoder.copyTextureToBuffer = vi.fn();
  vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ close: vi.fn() })));
  const image = await renderer.captureImage({ format }, 2, 2);
  const data = createImageBitmap.mock.calls[0][0];
  expect([data.width, data.height]).toEqual([2, 2]);
  expect(Array.from(data.data)).toEqual([128, 64, 32, 128, 0, 0, 0, 0, 255, 255, 255, 255, 0, 0, 0, 0]);
  expect(readBuffer.unmap).toHaveBeenCalledOnce();
  expect(readBuffer.destroy).toHaveBeenCalledOnce();
  image.close();
  renderer.destroy();
});
