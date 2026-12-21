// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { DEFAULT_SHADER_COMPILATION_REPORT_TITLE, formatDefaultShaderCompilationMessage, WebGPURenderer } from './webgpu-renderer.ts';
import { ShaderCompilationError } from './shader-abi.ts';

let device;
let context;
let texture;
let baseTexture;
let pass;
let encoder;
let canvas;
let adapter;
let resolveDeviceLost;

test('default Shader compilation report stays English console text', () => {
  const line = formatDefaultShaderCompilationMessage({ type: 'info', lineNum: 3, linePos: 7, message: 'compiler detail' });
  expect(DEFAULT_SHADER_COMPILATION_REPORT_TITLE).toBe('Default Shader ABI WGSL compilation report:');
  expect(line).toBe('[info] line 3:7 - compiler detail');
  expect(`${DEFAULT_SHADER_COMPILATION_REPORT_TITLE}\n${line}`).not.toMatch(/[\u4e00-\u9fff]/);
});

/** Scene Uniform writes captured for one byte offset, as plain arrays. */
function sceneWrites(renderer, offset) {
  return device.queue.writeBuffer.mock.calls
    .filter(([buffer, writeOffset]) => buffer === renderer._sceneUniBuf && writeOffset === offset)
    .map(([, , data]) => [...data]);
}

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
    clearBuffer: vi.fn(),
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
  adapter = {
    limits: { maxStorageBuffersPerShaderStage: 16, maxStorageBuffersInFragmentStage: 16 },
    requestDevice: vi.fn(async () => device),
  };
  vi.stubGlobal('navigator', {
    gpu: {
      requestAdapter: vi.fn(async () => adapter),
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

test('clearBuffer submits a full-size clear through its own command encoder', async () => {
  const renderer = createRenderer();
  await renderer.init();
  const buffer = { size: 64, destroy: vi.fn() };
  renderer.clearBuffer(buffer);
  expect(device.createCommandEncoder).toHaveBeenCalled();
  expect(encoder.clearBuffer).toHaveBeenCalledWith(buffer, 0, 64);
  expect(device.queue.submit).toHaveBeenCalled();
  renderer.destroy();
});

test('creates and releases a transparent base texture and default stage binding', async () => {
  const renderer = createRenderer();
  await renderer.init();

  expect(renderer.getBaseTexture()).toBe(baseTexture);
  expect(context.configure).toHaveBeenCalledWith(expect.objectContaining({
    alphaMode: 'premultiplied',
    format: 'rgba16float',
  }));
  expect(device.createTexture).toHaveBeenCalledWith({
    label: 'rendererBaseTexture',
    size: { width: 1, height: 1, depthOrArrayLayers: 1 },
    format: 'rgba16float',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  expect(device.queue.writeTexture).toHaveBeenCalledWith(
    { texture: baseTexture },
    new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0]),
    { bytesPerRow: 8, rowsPerImage: 1 },
    { width: 1, height: 1, depthOrArrayLayers: 1 },
  );
  expect(device.createPipelineLayout.mock.calls[0][0].bindGroupLayouts).toHaveLength(4);

  const defaultIndexBuffer = device.createBuffer.mock.results[2].value;
  renderer.destroy();
  expect(baseTexture.destroy).toHaveBeenCalledOnce();
  expect(defaultIndexBuffer.destroy).toHaveBeenCalledOnce();
});

test('copies a finished layer onto the half-float canvas on compatible browsers', async () => {
  const renderer = createRenderer();
  await renderer.init();
  const source = { createView: vi.fn() };
  renderer.beginFrame();
  renderer.endFrame(source);
  expect(context.configure).toHaveBeenCalledWith(expect.objectContaining({
    format: 'rgba16float',
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_DST,
  }));
  expect(device.createRenderPipeline.mock.calls[0][0].fragment.targets[0].format).toBe('rgba16float');
  expect(encoder.copyTextureToTexture).toHaveBeenCalledWith(
    { texture: source },
    { texture },
    { width: 100, height: 100 },
  );
  expect(encoder.beginRenderPass).not.toHaveBeenCalled();
  renderer.destroy();
});

test('draws a half-float layer into an 8-bit canvas on WebKit without retargeting strokes', async () => {
  vi.stubGlobal('navigator', {
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/119.0.6045.109 Mobile/15E148 Safari/604.1',
    platform: 'iPhone',
    maxTouchPoints: 5,
    gpu: {
      requestAdapter: vi.fn(async () => adapter),
      getPreferredCanvasFormat: vi.fn(() => 'bgra8unorm'),
    },
  });
  const renderer = createRenderer();
  await renderer.init();

  expect(context.configure).toHaveBeenCalledWith(expect.objectContaining({
    alphaMode: 'premultiplied',
    format: 'bgra8unorm',
    usage: GPUTextureUsage.RENDER_ATTACHMENT,
  }));
  expect(device.createTexture).toHaveBeenCalledWith(expect.objectContaining({ format: 'rgba16float' }));
  expect(device.createRenderPipeline.mock.calls[0][0].fragment.targets[0].format).toBe('rgba16float');
  expect(device.createRenderPipeline.mock.calls[1][0].fragment.targets[0].format).toBe('bgra8unorm');
  expect(device.createRenderPipeline).toHaveBeenCalledTimes(2);

  const sourceView = { source: true };
  const source = { createView: vi.fn(() => sourceView) };
  renderer.beginFrame();
  renderer.endFrame(source);
  expect(encoder.copyTextureToTexture).not.toHaveBeenCalled();
  expect(encoder.beginRenderPass).toHaveBeenCalledWith({
    colorAttachments: [{
      view: texture.createView.mock.results.at(-1)?.value,
      clearValue: { r: 0, g: 0, b: 0, a: 0 },
      loadOp: 'clear',
      storeOp: 'store',
    }],
  });
  expect(pass.setPipeline).toHaveBeenCalledWith(device.createRenderPipeline.mock.results[1].value);
  expect(device.createBindGroup).toHaveBeenCalledWith(expect.objectContaining({
    entries: [{ binding: 0, resource: sourceView }],
  }));
  expect(pass.draw).toHaveBeenCalledWith(4);
  expect(pass.end).toHaveBeenCalledOnce();
  renderer.destroy();
});

test('draws a half-float layer into an 8-bit canvas on Firefox without retargeting strokes', async () => {
  vi.stubGlobal('navigator', {
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:141.0) Gecko/20100101 Firefox/141.0',
    platform: 'Win32',
    maxTouchPoints: 0,
    gpu: {
      requestAdapter: vi.fn(async () => adapter),
      getPreferredCanvasFormat: vi.fn(() => 'bgra8unorm'),
    },
  });
  const renderer = createRenderer();
  await renderer.init();

  expect(context.configure).toHaveBeenCalledWith(expect.objectContaining({
    alphaMode: 'premultiplied',
    format: 'bgra8unorm',
    usage: GPUTextureUsage.RENDER_ATTACHMENT,
  }));
  expect(device.createTexture).toHaveBeenCalledWith(expect.objectContaining({ format: 'rgba16float' }));
  expect(device.createRenderPipeline.mock.calls[0][0].fragment.targets[0].format).toBe('rgba16float');
  expect(device.createRenderPipeline.mock.calls[1][0].fragment.targets[0].format).toBe('bgra8unorm');
  expect(device.createRenderPipeline).toHaveBeenCalledTimes(2);

  const sourceView = { source: true };
  const source = { createView: vi.fn(() => sourceView) };
  renderer.beginFrame();
  renderer.endFrame(source);
  expect(encoder.copyTextureToTexture).not.toHaveBeenCalled();
  expect(encoder.beginRenderPass).toHaveBeenCalledWith({
    colorAttachments: [{
      view: texture.createView.mock.results.at(-1)?.value,
      clearValue: { r: 0, g: 0, b: 0, a: 0 },
      loadOp: 'clear',
      storeOp: 'store',
    }],
  });
  expect(pass.setPipeline).toHaveBeenCalledWith(device.createRenderPipeline.mock.results[1].value);
  expect(device.createBindGroup).toHaveBeenCalledWith(expect.objectContaining({
    entries: [{ binding: 0, resource: sourceView }],
  }));
  expect(pass.draw).toHaveBeenCalledWith(4);
  expect(pass.end).toHaveBeenCalledOnce();
  renderer.destroy();
});

test('requests at most 10 storage buffers per shader stage, capped by the adapter', async () => {
  const renderer = createRenderer();
  await renderer.init();
  expect(adapter.requestDevice).toHaveBeenCalledWith({
    requiredLimits: { maxStorageBuffersPerShaderStage: 10, maxStorageBuffersInFragmentStage: 10 },
  });
  renderer.destroy();
});

test('creates one persist stage layout for a single buffer and another when both exist', async () => {
  const renderer = createRenderer();
  await renderer.init();
  const inputTexture = { createView: vi.fn(() => ({})) };
  const indexBuffer = {};
  const buffer = {};
  renderer.createPersistStageBindGroup(inputTexture, indexBuffer, buffer);
  const singleCall = device.createBindGroup.mock.calls.at(-1)[0];
  expect(singleCall.entries.map((entry) => entry.binding)).toEqual([0, 1, 2, 3]);
  expect(singleCall.entries[3].resource.buffer).toBe(buffer);
  renderer.createPersistStageBindGroup(inputTexture, indexBuffer, buffer);
  const repeatedCall = device.createBindGroup.mock.calls.at(-1)[0];
  expect(repeatedCall.layout).toBe(singleCall.layout);
  const memory = {};
  renderer.createPersistStageBindGroup(inputTexture, indexBuffer, buffer, memory);
  const dualCall = device.createBindGroup.mock.calls.at(-1)[0];
  expect(dualCall.entries.map((entry) => entry.binding)).toEqual([0, 1, 2, 3, 4]);
  expect(dualCall.entries[3].resource.buffer).toBe(buffer);
  expect(dualCall.entries[4].resource.buffer).toBe(memory);
  expect(dualCall.layout).not.toBe(singleCall.layout);
  renderer.destroy();
});

test('uses the persist pipeline layout only for sources that declare a persistent buffer', async () => {
  const renderer = createRenderer();
  await renderer.init();
  await renderer.getStrokePipeline('@fragment fn n1_fragment_main() -> @location(0) vec4f { return vec4f(0.0); }');
  const baseLayout = device.createRenderPipelineAsync.mock.calls.at(-1)[0].layout;
  const declared = '/* @n1paper meta\nn1_persist_memory f32 16\n*/\n@fragment fn n1_fragment_main() -> @location(0) vec4f { return vec4f(0.0); }';
  await renderer.getStrokePipeline(declared);
  const persistLayout = device.createRenderPipelineAsync.mock.calls.at(-1)[0].layout;
  expect(persistLayout).not.toBe(baseLayout);
  renderer.destroy();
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

test('writes independent real and animation times at the Scene Uniform 16-byte offset', async () => {
  const renderer = createRenderer();
  await renderer.init();

  renderer.beginFrame([0x89abcdef, 0x01234567], [127, 1], -1);
  const write = device.queue.writeBuffer.mock.calls.at(-3);
  expect(write[0]).toBe(renderer._sceneUniBuf);
  expect(write[1]).toBe(16);
  expect([...write[2]]).toEqual([0x89abcdef, 0x01234567, 127, 1]);
  const playbackWrite = device.queue.writeBuffer.mock.calls.at(-2);
  expect(playbackWrite.slice(0, 2)).toEqual([renderer._sceneUniBuf, 32]);
  const playback = new DataView(playbackWrite[2]);
  expect(playback.getFloat32(0, true)).toBe(-1);
  expect(playback.getUint32(4, true)).toBe(0);
  renderer.endFrame();
  renderer.destroy();
});

test('allocates a 48-byte Scene Uniform with adjacent render and CSS sizes at offsets 0 and 8', async () => {
  const renderer = createRenderer();
  await renderer.init();

  const sceneAllocation = device.createBuffer.mock.calls.find(([descriptor]) => descriptor.label === 'rendererSceneUniform');
  expect(sceneAllocation[0]).toEqual({
    label: 'rendererSceneUniform',
    size: 48,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  // A canvas without layout size keeps the initial CSS size positive and 1:1 with the backing size.
  expect(sceneWrites(renderer, 8)).toEqual([[100, 100]]);

  // Detached canvas: the whole pair falls back to the new backing size.
  renderer.resize(64, 48);
  expect(sceneWrites(renderer, 0)).toEqual([[64, 48]]);
  expect(sceneWrites(renderer, 8).at(-1)).toEqual([64, 48]);

  // Sampled after the backing size is set, so the layout size wins when both axes are valid.
  canvas.clientWidth = 320;
  canvas.clientHeight = 160;
  renderer.resize(64, 48);
  expect(sceneWrites(renderer, 8).at(-1)).toEqual([320, 160]);

  // Only the CSS size changed: resize still refreshes it instead of deduplicating by backing size.
  canvas.clientWidth = 200;
  canvas.clientHeight = 100;
  renderer.resize(64, 48);
  expect(sceneWrites(renderer, 0).at(-1)).toEqual([64, 48]);
  expect(sceneWrites(renderer, 8).at(-1)).toEqual([200, 100]);
  renderer.destroy();
});

test('samples the CSS display size after the backing size is applied', async () => {
  const renderer = createRenderer();
  // A canvas without explicit CSS size reports its intrinsic backing size, so a getter that
  // follows width/height makes the sampling order observable: reading before assignment
  // would report the previous 100x100.
  Object.defineProperty(canvas, 'clientWidth', { configurable: true, get() { return this.width; } });
  Object.defineProperty(canvas, 'clientHeight', { configurable: true, get() { return this.height; } });
  await renderer.init();

  renderer.resize(64, 48);
  expect(canvas.width).toBe(64);
  expect(canvas.height).toBe(48);
  expect(sceneWrites(renderer, 8).at(-1)).toEqual([64, 48]);

  renderer.resize(128, 96);
  expect(sceneWrites(renderer, 8).at(-1)).toEqual([128, 96]);
  renderer.destroy();
});

test('falls back to the backing pair when either CSS dimension is unusable', async () => {
  const renderer = createRenderer();
  await renderer.init();

  const cases = [
    [0, 160, [64, 48]],
    [320, 0, [64, 48]],
    [Number.NaN, 160, [64, 48]],
    [320, Number.POSITIVE_INFINITY, [64, 48]],
    [320, 160, [320, 160]],
  ];
  for (const [clientWidth, clientHeight, expected] of cases) {
    canvas.clientWidth = clientWidth;
    canvas.clientHeight = clientHeight;
    renderer.resize(64, 48);
    expect(sceneWrites(renderer, 8).at(-1), `${clientWidth}x${clientHeight}`).toEqual(expected);
  }

  // A zero-sized backing pair still produces a positive finite CSS size.
  canvas.clientWidth = 0;
  canvas.clientHeight = 0;
  renderer.resize(0, 0);
  expect(sceneWrites(renderer, 8).at(-1)).toEqual([1, 1]);
  renderer.destroy();
});

test('uploads adjacent render and CSS sizes before the timing and playback fields', async () => {
  const renderer = createRenderer();
  await renderer.init();
  device.queue.writeBuffer.mockClear();

  renderer.resize(64, 48);
  renderer.beginFrame([1, 2], [3, 4], 0.5);
  renderer.endFrame();

  const writes = device.queue.writeBuffer.mock.calls.filter(([buffer]) => buffer === renderer._sceneUniBuf);
  expect(writes.map(([, offset]) => offset)).toEqual([0, 8, 16, 32]);
  expect(writes.map(([, , data]) => data.byteLength)).toEqual([8, 8, 16, 8]);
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

test('rgba16float readback 解半精度、解行对齐并还原预乘 alpha，透明像素归零', async () => {
  const renderer = createRenderer();
  await renderer.init();
  vi.stubGlobal('GPUMapMode', { READ: 1 });
  const HALF = { 0: 0x0000, 0.0625: 0x2c00, 0.125: 0x3000, 0.25: 0x3400, 0.5: 0x3800, 1: 0x3c00 };
  const padded = new Uint8Array(512);
  const view = new DataView(padded.buffer);
  const writePixel = (offset, [r, g, b, a]) => {
    [r, g, b, a].forEach((value, channel) => view.setUint16(offset + channel * 2, HALF[value], true));
  };
  // Premultiplied half floats: r/a = 0.5, g/a = 0.25, b/a = 0.125.
  writePixel(0, [0.25, 0.125, 0.0625, 0.5]);
  writePixel(8, [0.25, 0.5, 0.75, 0]);
  writePixel(256, [1, 0, 0, 1]);
  writePixel(264, [0, 0, 0, 1]);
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
  const image = await renderer.captureImage({ format: 'rgba16float' }, 2, 2);
  // Two RGBA16F pixels round up to the 256-byte row alignment.
  expect(encoder.copyTextureToBuffer).toHaveBeenCalledWith(
    { texture: { format: 'rgba16float' } }, expect.objectContaining({ bytesPerRow: 256 }), { width: 2, height: 2 });
  const data = createImageBitmap.mock.calls[0][0];
  expect(Array.from(data.data)).toEqual([128, 64, 32, 128, 0, 0, 0, 0, 255, 0, 0, 255, 0, 0, 0, 255]);
  expect(readBuffer.unmap).toHaveBeenCalledOnce();
  expect(readBuffer.destroy).toHaveBeenCalledOnce();
  image.close();
  renderer.destroy();
});
