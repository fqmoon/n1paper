// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { SHADER_API_VERSION } from './shader-abi.ts';

import { beforeEach, expect, test, vi } from 'vitest';

const staticParameters = Object.freeze({ n1_animation_continuous: false, n1_animation_layer_switch_time: 0, n1_animation_pointer: false, n1_persist_pixel: null, n1_persist_memory: null });
const continuousParameters = Object.freeze({ ...staticParameters, n1_animation_continuous: true });

const runtime = vi.hoisted(() => ({
  rendererInit: vi.fn(),
  rendererDestroy: vi.fn(),
  wasmVersion: '0.11.0',
  decodeLayerFile: null,
  layerImportCalls: 0,
  layerImportErrorAt: null,
  layerCreateErrorAt: null,
  fallbackLayerImportCalls: [],
  layerImportWarnings: [],
  layerParameterWarnings: [],
  animationLayerImportCalls: [],
  layerImportGate: null,
  shaderSourceCalls: 0,
  shaderSourceErrorAt: null,
  shaderSourceGate: null,
  fallbackShaderSources: [],
  createdLayers: [],
  rendererDeviceLost: null,
}));

vi.mock('#n1paper-core', () => ({
  default: vi.fn(async () => ({
    UTF8ToString: () => runtime.wasmVersion,
    _sd_get_version: () => 1,
  })),
}));

vi.mock('./webgpu-renderer.ts', () => ({
  WebGPURenderer: class {
    constructor(canvas, onDeviceLost) {
      this.canvas = canvas;
      canvas.width ??= 64;
      canvas.height ??= 64;
      runtime.rendererDeviceLost = onDeviceLost;
    }
    async init() { runtime.rendererInit(); this.device = {}; this.context = {}; }
    beginFrame() {}
    getBaseTexture() { return {}; }
    clearCanvasTransparent() {}
    endFrame() {}
    resize(width, height) { this.canvas.width = width; this.canvas.height = height; }
    destroy() { runtime.rendererDestroy(); }
  },
}));

vi.mock('./layer.ts', () => ({
  Layer: class {
    constructor(renderer, _device, _context, _wasmModule, _isPaperStrokeActive, onMaterialChange, onBrushChange, assertCanModify) {
      if (runtime.createdLayers.length + 1 === runtime.layerCreateErrorAt) throw new Error('candidate creation failed');
      runtime.createdLayers.push(this);
      this.persistTex = { index: runtime.createdLayers.length - 1, width: renderer.canvas?.width ?? 64, height: renderer.canvas?.height ?? 64 };
      this.onMaterialChange = onMaterialChange;
      this.onBrushChange = onBrushChange;
      this.assertCanModify = assertCanModify;
      this.file = layerFile(0);
      this.destroyCalls = 0;
      this.viewer = {
        left: 0, top: 0, zoom: 1, viewToWorld: () => {},
        copyFrom(other) { this.left = other.left; this.top = other.top; this.zoom = other.zoom; },
      };
      this.cleaned = false;
      this.brush = { baseWidth: 0.01 };
      this.usesFallbackPipeline = false;
      this.animationEnabled = false;
      this.fullRebuildSucceeds = true;
      this.fullRebuildCalls = [];
      this.fullRebuildInputs = [];
    }
    _renderFullRebuild(previousTexture, layerIndex) {
      this.fullRebuildCalls.push('full');
      this.fullRebuildInputs.push([previousTexture, layerIndex]);
      if (!this.fullRebuildSucceeds) return false;
      return true;
    }
    _resetPersist() {}
    _advancePersist() {}
    _handlePersistFailure() {}
    getBrushMaterial() {
      return {
        isUsingFallbackPipeline: () => this.usesFallbackPipeline,
        getShaderSource: () => this.shaderSource,
        setShaderSource: async (source) => {
          this.assertCanModify?.();
          runtime.shaderSourceCalls += 1;
          if (runtime.shaderSourceErrorAt === runtime.shaderSourceCalls) throw new Error('shader source failed');
          if (runtime.shaderSourceGate) await runtime.shaderSourceGate;
          if (this.cleaned) throw new Error('Layer has been destroyed');
          this.assertCanModify?.();
          this.shaderSource = source;
          this.usesFallbackPipeline = runtime.fallbackShaderSources.includes(source);
          this.animationEnabled = source.startsWith('animated');
          this.onMaterialChange?.();
        },
      };
    }
    _getShaderParameters() { return this.shaderParameters ?? (this.animationEnabled ? continuousParameters : staticParameters); }
    getBrush() { return this.brush; }
    setBrush(brush) { this.assertCanModify?.(); this.brush = brush; this.onBrushChange?.(); }
    async importLayerFile(file) {
      runtime.layerImportCalls += 1;
      if (runtime.layerImportCalls === runtime.layerImportErrorAt) throw new Error('candidate import failed');
      this.usesFallbackPipeline = runtime.fallbackLayerImportCalls.includes(runtime.layerImportCalls);
      this.animationEnabled = runtime.animationLayerImportCalls.includes(runtime.layerImportCalls);
      this.file = file;
      if (runtime.layerImportGate) await runtime.layerImportGate;
      if (this.cleaned) throw new Error('Layer has been destroyed');
      Object.assign(this.viewer, runtime.decodeLayerFile(file).view);
      return {
        shaderVersionWarning: runtime.layerImportWarnings[runtime.layerImportCalls - 1] ?? null,
        shaderParameterWarnings: runtime.layerParameterWarnings[runtime.layerImportCalls - 1] ?? [],
      };
    }
    exportLayerFile() { return this.file; }
    destroy() {
      if (this.cleaned) return;
      this.cleaned = true;
      this.destroyCalls += 1;
    }
    strokeStart(_x, _y, _radius) {}
    strokeDrawing(_x, _y, _radius) {}
    strokeEnd() { return true; }
    strokeCancel() { return false; }
    eraseStrokes(_x, _y, _radius) { return false; }
    eraseEnd() { return false; }
    eraseCancel() { return false; }
    resize(width, height) {
      if (!(width > 0 && height > 0)) throw new Error('Invalid texture size');
      this.persistTex.width = width;
      this.persistTex.height = height;
    }
  },
}));

import { LayerManager } from './layer-manager.ts';
import { RenderFrameReason } from './render-scheduler.ts';
import { N1Paper } from './n1paper.ts';
import { Viewer } from './viewer.ts';
import { decodeLayerFile, encodeLayerFile } from './paper-file/layer-file.ts';
import { decodeContainer, decodeJsonPayload, encodeContainer, encodeJsonPayload } from './paper-file/container.ts';
import { decodePaperFile, encodePaperFile } from './paper-file/paper-file.ts';

beforeEach(() => {
  runtime.rendererInit.mockClear();
  runtime.rendererDestroy.mockClear();
  runtime.wasmVersion = N1Paper.version;
  runtime.decodeLayerFile = decodeLayerFile;
  runtime.layerImportCalls = 0;
  runtime.layerImportErrorAt = null;
  runtime.layerCreateErrorAt = null;
  runtime.fallbackLayerImportCalls = [];
  runtime.layerImportWarnings = [];
  runtime.layerParameterWarnings = [];
  runtime.animationLayerImportCalls = [];
  runtime.layerImportGate = null;
  runtime.shaderSourceCalls = 0;
  runtime.shaderSourceErrorAt = null;
  runtime.shaderSourceGate = null;
  runtime.fallbackShaderSources = [];
  runtime.createdLayers = [];
  runtime.rendererDeviceLost = null;
});

function layerFile(left, top = -left, zoom = 1) {
  return encodeLayerFile({
    view: { left, top, zoom },
    timeline: { pos: 0, end: 0 },
    brushMaterial: {
      type: 'wgsl',
      version: 4,
      shaderApiVersion: SHADER_API_VERSION,
      shaderSource: '@vertex fn vertex() {}',
      parameterValues: {},
    },
    pointsData: new Uint8Array(),
    strokesData: new Uint8Array(),
  });
}

function paperLayers(files) {
  return files.map((file, index) => ({ id: `layer-${index}`, file }));
}

function layerById(paper, id) {
  return paper.layers.items.find((layer) => layer.id === id);
}

function installManager(paper, entries, activeId = null) {
  paper._layerManager = LayerManager.fromEntries(() => paper._createLayer(), entries, activeId);
  paper._createPaperLayers();
}

function importEditor(bottomView = [0, 0, 1], topView = [0, 0, 1]) {
  const paper = new N1Paper({ canvas: { width: 64, height: 64 }, wasmUrl: '/n1paper-core.wasm' });
  paper.renderer = {
    canvas: paper.canvas, device: {}, context: {}, destroy() {},
    resize(width, height) { paper.canvas.width = width; paper.canvas.height = height; },
  };
  paper.wasmModule = {};
  installManager(paper, [
    { id: 'bottom', layer: paper._createLayer() },
    { id: 'top', layer: paper._createLayer() },
  ]);
  const layers = paper._layerManager.layers;
  [layers[0].viewer.left, layers[0].viewer.top, layers[0].viewer.zoom] = bottomView;
  [layers[1].viewer.left, layers[1].viewer.top, layers[1].viewer.zoom] = topView;
  paper.requestRender = vi.fn();
  return paper;
}

function viewEditor(bottomView = [0, 0, 1], topView = [0, 0, 1]) {
  const paper = importEditor();
  [bottomView, topView].forEach(([left, top, zoom], index) => {
    const viewer = new Viewer();
    Object.assign(viewer, { left, top, zoom });
    paper._layerManager.layers[index].viewer = viewer;
  });
  return paper;
}

function fakeContinuousSource() {
  return {
    active: true,
    frameRate: 30,
    setFrameRate: vi.fn(),
    release: vi.fn(),
  };
}

function editor(count = 2) {
  const paper = new N1Paper({ canvas: { width: 64, height: 64 }, wasmUrl: '/n1paper-core.wasm' });
  paper.renderer = { device: {}, context: {}, destroy() {} };
  paper.wasmModule = {};
  const calls = [];
  const createLayer = () => ({
    viewer: {
      left: 0, top: 0, zoom: 1, viewToWorld: () => {},
      copyFrom(other) { this.left = other.left; this.top = other.top; this.zoom = other.zoom; },
    },
    brush: { baseWidth: 0.01 },
    getBrush() { return this.brush; },
    setBrush(brush) { this.brush = brush; },
    strokeStart(x, y, radius) {
      calls.push(['start', x, y, radius]);
    },
    strokeDrawing(x, y, radius) { calls.push(['point', x, y, radius]); },
    replaceActiveStroke(samples) { calls.push(['replace', samples]); },
    updateActiveStrokeRange(start, samples) { calls.push(['range', start, samples]); },
    strokeEnd: () => { calls.push(['end']); return true; },
    strokeCancel: () => { calls.push(['cancel']); return false; },
    eraseStrokes(x, y, radius) {
      calls.push(['erase', x, y, radius]);
      if (this.eraserChanged) this.eraseChanged = true;
      return this.eraserChanged ?? false;
    },
    eraseEnd() {
      calls.push(['eraseEnd']);
      const changed = this.eraseEndChanged ?? this.eraseChanged ?? false;
      this.eraseChanged = false;
      this.eraseEndChanged = undefined;
      return changed;
    },
    eraseCancel() {
      calls.push(['eraseCancel']);
      const changed = this.eraseChanged ?? false;
      this.eraseChanged = false;
      return changed;
    },
    _renderFullRebuild: () => true,
    _resetPersist: () => {}, _advancePersist: () => {}, _handlePersistFailure: () => {},
    _getShaderParameters() { return this.shaderParameters ?? (this.animationEnabled ? continuousParameters : staticParameters); },
    animationEnabled: false,
    destroy: () => {},
  });
  const ids = ['first', 'second', 'third'];
  installManager(paper, ids.slice(0, count).map((id) => ({ id, layer: createLayer() })));
  paper.activeBrush = { baseWidth: 0.01 };
  paper.requestRender = () => {};
  return { paper, calls };
}

function deferred() {
  let resolve;
  const promise = new Promise((release) => { resolve = release; });
  return { promise, resolve };
}

function gatedReplacement(paper, kind) {
  const gate = deferred();
  const before = runtime.createdLayers.length;
  let pending;
  if (kind === 'new') {
    runtime.shaderSourceGate = gate.promise;
    pending = paper.newPaper({ layers: [{ shaderSource: 'animated grid shader' }, {}], activeLayerIndex: 1 });
  } else {
    runtime.layerImportGate = gate.promise;
    pending = paper.importPaperFile(encodePaperFile({ layers: [
      { id: 'imported-bottom', file: layerFile(3) }, { id: 'imported-top', file: layerFile(4) },
    ], activeLayerId: 'imported-top' }));
  }
  // Capture rejection immediately so destroy tests cannot produce unhandled promises.
  const outcome = pending.then(() => null, (error) => error);
  return { pending, outcome, release: gate.resolve, before };
}

for (const kind of ['new', 'import']) {
  test(`${kind} 替换等待期间 resize，提交使用最新像素尺寸且没有提前通知`, async () => {
    for (const [width, height] of [[128, 96], [32, 24]]) {
      const paper = importEditor();
      const original = paper.layers.items;
      const animation = paper.animation;
      animation.pause();
      animation.setTime(123456);
      paper.requestRender.mockClear();
      paper._compositor.contentDirtyFrom = null;
      const events = [];
      paper.addEventListener('contentchange', (event) => events.push(event));
      paper.addEventListener('viewchange', (event) => events.push(event));
      const operation = gatedReplacement(paper, kind);
      expect(paper.layers.items).toEqual(original);
      expect(paper._compositor.contentDirtyFrom).toBeNull();
      expect(paper._compositor.animatedLayerCount).toBe(0);
      expect(paper.requestRender).not.toHaveBeenCalled();
      expect(events).toEqual([]);

      paper.resize(width, height);
      expect(paper.canvas).toMatchObject({ width, height });
      expect(events).toEqual([]);
      operation.release();
      await operation.pending;
      expect(paper.animation).toBe(animation);
      expect(animation.getTime()).toBe(0);
      expect(paper._layerManager.layers.every((layer) => layer.persistTex.width === width && layer.persistTex.height === height)).toBe(true);
      expect(events.map((event) => event.source)).toEqual(kind === 'new' ? ['new', 'new'] : ['load', 'load']);
      expect(paper.layers.active).toBe(paper.layers.items[1]);
      expect(paper._replacement).toBeNull();
      original.forEach((handle) => expect(() => handle.id).toThrow(/no longer valid/));
      paper.destroy();
    }
  });

  test(`${kind} 提交前 resize 失败时保留旧集合、handles、事件和编辑能力`, async () => {
    const paper = importEditor();
    paper.animation.setTime(987654);
    paper.requestRender.mockClear();
    const handles = paper.layers.items;
    const previousManager = paper._layerManager;
    const events = [];
    paper.addEventListener('contentchange', (event) => events.push(event));
    paper.addEventListener('viewchange', (event) => events.push(event));
    paper._compositor.contentDirtyFrom = null;
    const operation = gatedReplacement(paper, kind);
    vi.spyOn(runtime.createdLayers[operation.before], 'resize').mockImplementationOnce(() => { throw new Error('candidate resize failed'); });
    operation.release();
    await expect(operation.pending).rejects.toThrow('candidate resize failed');
    expect(paper.animation.getTime()).toBe(987654);
    expect(paper._layerManager).toBe(previousManager);
    expect(paper.layers.items).toEqual(handles);
    expect(previousManager.layers.every((layer) => !layer.cleaned)).toBe(true);
    expect(runtime.createdLayers.slice(operation.before).every((layer) => layer.cleaned && layer.destroyCalls === 1)).toBe(true);
    expect(paper._compositor.contentDirtyFrom).toBeNull();
    expect(paper.requestRender).not.toHaveBeenCalled();
    expect(events).toEqual([]);
    expect(paper._replacement).toBeNull();
    expect(() => paper.exportPaperFile()).not.toThrow();
    paper.destroy();
  });

  test(`${kind} 等待期间拒绝冲突操作，保留只读、resize 和动画配置`, async () => {
    const paper = importEditor();
    const [bottom, top] = paper.layers.items;
    const material = bottom.getBrushMaterial();
    const operation = gatedReplacement(paper, kind);
    const blocked = /replacement is in progress/;
    for (const mutate of [
      () => paper.beginStroke({ x: 0.5, y: 0.5, radius: 0.01 }),
      () => paper.beginStroke({ x: 0.5, y: 0.5, radius: 0.01 }, 'erase'),
      () => bottom.clear(), () => top.clear(),
      () => paper.undo(), () => paper.redo(),
      () => paper.pan(1, 1), () => paper.zoomAt(2, 0.5, 0.5), () => paper.setViewLinked(false),
      () => paper.layers.add(), () => paper.layers.remove(top), () => paper.layers.move(top, 0),
      () => paper.layers.activate(top), () => bottom.setEnabled(false),
      () => bottom.setBrush({ baseWidth: 0.02 }),
      () => paper.setBrush({ baseWidth: 0.02 }), () => { paper.activeBrush = { baseWidth: 0.02 }; },
      () => paper.exportPaperFile(), () => paper.newPaper(),
      () => paper.newPaper({ layers: [{}] }),
    ]) expect(mutate).toThrow(blocked);
    await expect(paper.layers.duplicate(bottom)).rejects.toThrow(blocked);
    await expect(paper.importPaperFile(encodePaperFile({ layers: [{ id: 'other', file: layerFile(0) }] }))).rejects.toThrow(blocked);
    await expect(material.setShaderSource('blocked shader')).rejects.toThrow(blocked);
    expect(paper.layers.items).toEqual([bottom, top]);
    expect(paper.isStrokeActive).toBe(false);
    expect(paper.getView()).toEqual({ left: 0, top: 0, zoom: 1 });
    expect(() => paper.animation.setFrameRate(30)).not.toThrow();
    expect(() => paper.resize(96, 80)).not.toThrow();
    operation.release();
    await operation.pending;
    expect(paper._replacement).toBeNull();
    paper.destroy();
  });

  test(`${kind} 等待期间 destroy 立即释放候选，恢复执行后不提交或创建后续层`, async () => {
    const paper = importEditor();
    const previousLayers = paper._layerManager.layers;
    const handles = paper.layers.items;
    const events = [];
    paper.addEventListener('contentchange', (event) => events.push(event));
    paper.addEventListener('viewchange', (event) => events.push(event));
    const operation = gatedReplacement(paper, kind);
    const createdCount = runtime.createdLayers.length;
    const candidates = runtime.createdLayers.slice(operation.before);
    paper.destroy();
    expect(paper.destroyed).toBe(true);
    expect(paper._replacement).toBeNull();
    expect([...previousLayers, ...candidates].every((layer) => layer.cleaned && layer.destroyCalls === 1)).toBe(true);
    expect(paper._layerManager.layers).toEqual([]);
    handles.forEach((handle) => expect(() => handle.id).toThrow(/no longer valid/));
    operation.release();
    expect(await operation.outcome).toBeInstanceOf(Error);
    expect(runtime.createdLayers).toHaveLength(createdCount);
    expect(paper._layerManager.layers).toEqual([]);
    expect(events).toEqual([]);
    paper.destroy();
    expect(candidates.every((layer) => layer.destroyCalls === 1)).toBe(true);
  });
}

test('没有 Shader 的描述式新建也不能在 destroy 后提交', async () => {
  const paper = importEditor();
  const before = runtime.createdLayers.length;
  const pending = paper.newPaper({ layers: [{}] });
  const outcome = pending.catch((error) => error);
  paper.destroy();
  expect(await outcome).toBeInstanceOf(Error);
  expect(paper._layerManager.layers).toEqual([]);
  expect(runtime.createdLayers[before].destroyCalls).toBe(1);
});

test('描述式新建后续层构建失败，不提前改变事件、dirty 或动画状态', async () => {
  const paper = importEditor();
  const handles = paper.layers.items;
  paper._compositor.contentDirtyFrom = null;
  const events = [];
  paper.addEventListener('contentchange', (event) => events.push(event));
  paper.addEventListener('viewchange', (event) => events.push(event));
  const scheduler = vi.spyOn(paper._renderScheduler, 'createContinuousSource');
  paper.animation.setFrameRate(30);
  paper._compositor.contentDirtyFrom = null;
  paper.requestRender.mockClear();
  runtime.shaderSourceErrorAt = runtime.shaderSourceCalls + 2;
  await expect(paper.newPaper({ layers: [
    { shaderSource: 'animated grid shader' }, { shaderSource: 'failing shader' },
  ] })).rejects.toThrow('shader source failed');
  expect(paper.layers.items).toEqual(handles);
  expect(paper._compositor.contentDirtyFrom).toBeNull();
  expect(paper._compositor.animatedLayerCount).toBe(0);
  expect(scheduler).not.toHaveBeenCalled();
  expect(paper.requestRender).not.toHaveBeenCalled();
  expect(events).toEqual([]);
  expect(paper._replacement).toBeNull();
  await expect(handles[0].getBrushMaterial().setShaderSource('recovered shader')).resolves.toBeUndefined();
  expect(events).toEqual([{ type: 'contentchange', source: 'material' }]);
  paper.destroy();
});

test('新建成功通知前已解除保护，监听者可导出完整的新集合', async () => {
  const paper = importEditor();
  const exported = [];
  paper.addEventListener('contentchange', (event) => {
    if (event.source === 'new') exported.push(decodePaperFile(paper.exportPaperFile()));
  });
  await paper.newPaper({ layers: [{ shaderSource: 'grid shader' }, {}], activeLayerIndex: 1 });
  expect(exported).toHaveLength(1);
  expect(exported[0].layers.map(({ id }) => id)).toEqual(paper.layers.items.map(({ id }) => id));
  expect(exported[0].activeLayerId).toBe(paper.layers.active.id);
  paper.destroy();
});

test('前一次替换的 finally 不解除成功事件监听者启动的新替换', async () => {
  const paper = importEditor();
  const gate = deferred();
  let nested;
  paper.addEventListener('contentchange', (event) => {
    if (event.source !== 'new' || nested) return;
    runtime.shaderSourceGate = gate.promise;
    nested = paper.newPaper({ layers: [{ shaderSource: 'nested shader' }] });
  });
  await paper.newPaper({ layers: [{ shaderSource: 'first shader' }] });
  expect(nested).toBeInstanceOf(Promise);
  expect(() => paper.newPaper()).toThrow(/replacement is in progress/);
  gate.resolve();
  await nested;
  expect(paper.layers.active.getBrushMaterial().getShaderSource()).toBe('nested shader');
  expect(paper._replacement).toBeNull();
  paper.destroy();
});

test('旧 Layer 清理失败不拒绝已成功采用的新 Paper，并继续清理其他旧 Layer', async () => {
  const paper = importEditor();
  const previous = paper._layerManager.layers;
  const error = new Error('old Layer cleanup failed');
  const report = vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(previous[0], 'destroy').mockImplementationOnce(() => {
    previous[0].cleaned = true;
    previous[0].destroyCalls += 1;
    throw error;
  });
  try {
    await expect(paper.newPaper({ layers: [{}] })).resolves.toBeUndefined();
    expect(previous.every((layer) => layer.cleaned && layer.destroyCalls === 1)).toBe(true);
    expect(report).toHaveBeenCalledWith('Failed to release previous Paper Layers', error);
    expect(paper.layers.items).toHaveLength(1);
    expect(paper._replacement).toBeNull();
  } finally {
    report.mockRestore();
    paper.destroy();
  }
});

test('初始化描述不会提前通知；失败释放候选与 renderer', async () => {
  const gate = deferred();
  runtime.shaderSourceGate = gate.promise;
  const paper = new N1Paper({
    canvas: { width: 64, height: 64, clientWidth: 64, clientHeight: 64 }, wasmUrl: '/n1paper-core.wasm',
    layers: [{ shaderSource: 'animated grid shader' }, { shaderSource: 'failing shader' }],
  });
  runtime.shaderSourceErrorAt = 2;
  const events = [];
  paper.addEventListener('contentchange', (event) => events.push(event));
  paper.addEventListener('viewchange', (event) => events.push(event));
  const pending = paper.init();
  const outcome = pending.catch((error) => error);
  await vi.waitFor(() => expect(runtime.shaderSourceCalls).toBe(1));
  expect(paper._layerManager.layers).toEqual([]);
  expect(paper._renderScheduler.hasPendingFrame).toBe(false);
  expect(events).toEqual([]);
  gate.resolve();
  expect(await outcome).toMatchObject({ message: 'shader source failed' });
  expect(runtime.createdLayers.every((layer) => layer.cleaned && layer.destroyCalls === 1)).toBe(true);
  expect(runtime.rendererDestroy).toHaveBeenCalledOnce();
  expect(events).toEqual([]);
  expect(paper.destroyed).toBe(true);
});

test('初始化候选等待期间 destroy 后不得继续配置或采用 Layer', async () => {
  const gate = deferred();
  runtime.shaderSourceGate = gate.promise;
  const paper = new N1Paper({
    canvas: { width: 64, height: 64 }, wasmUrl: '/n1paper-core.wasm',
    layers: [{ shaderSource: 'first shader' }, { shaderSource: 'second shader' }],
  });
  const outcome = paper.init().catch((error) => error);
  await vi.waitFor(() => expect(runtime.shaderSourceCalls).toBe(1));
  paper.destroy();
  expect(runtime.createdLayers.every((layer) => layer.cleaned && layer.destroyCalls === 1)).toBe(true);
  gate.resolve();
  expect(await outcome).toBeInstanceOf(Error);
  expect(runtime.shaderSourceCalls).toBe(1);
  expect(paper._layerManager.layers).toEqual([]);
});

test('N1Paper 要求 canvas 和非空 wasmUrl', () => {
  expect(() => new N1Paper()).toThrow('N1Paper.create requires a canvas');
  expect(() => new N1Paper({ canvas: {} })).toThrow('N1Paper.create requires wasmUrl');
  expect(() => new N1Paper({ canvas: {}, wasmUrl: '  ' })).toThrow('N1Paper.create requires wasmUrl');
  expect(() => new N1Paper({ canvas: {}, wasmUrl: new URL('https://example.com/n1paper-core.wasm') })).toThrow('N1Paper.create requires wasmUrl');
});

test('N1Paper 不公开已移除的图层与动画 API', () => {
  const paper = new N1Paper({ canvas: {}, wasmUrl: '/n1paper-core.wasm' });

  for (const property of ['activeLayerIndex', 'addLayer', 'removeLayer', 'moveLayer', 'setActiveLayerId', 'setActiveLayer',
    'setAnimationFrameRate', 'pauseAnimation', 'resumeAnimation', 'setAnimationTime', 'getAnimationTime']) {
    expect(property in paper).toBe(false);
  }
});

test('N1Paper animation frame rate 校验并默认关闭', () => {
  const paper = new N1Paper({ canvas: {}, wasmUrl: '/n1paper-core.wasm' });

  expect(paper._animationFrameRate).toBe(0);
  for (const value of [null, undefined, '30', NaN, -1, -Infinity]) {
    expect(() => paper.animation.setFrameRate(value)).toThrow(RangeError);
  }
  expect(() => paper.animation.setFrameRate(0)).not.toThrow();
  expect(() => paper.animation.setFrameRate(30)).not.toThrow();
  expect(() => paper.animation.setFrameRate(Infinity)).not.toThrow();
});

test('N1Paper 只为 dynamic Layer 创建唯一 source，并映射 Infinity 到 display-rate sentinel', () => {
  const paper = importEditor();
  const source = fakeContinuousSource();
  const createSource = vi.spyOn(paper._renderScheduler, 'createContinuousSource').mockReturnValue(source);

  paper.animation.setFrameRate(24);
  expect(createSource).not.toHaveBeenCalled();

  paper._layerManager.layers[0].animationEnabled = true;
  paper._syncDynamicLayerState();
  expect(createSource).toHaveBeenCalledOnce();
  expect(createSource).toHaveBeenCalledWith({ frameRate: 24 });
  expect(paper._continuousRenderSource).toBe(source);

  paper.animation.setFrameRate(60);
  expect(source.setFrameRate).toHaveBeenLastCalledWith(60);
  paper.animation.setFrameRate(Infinity);
  expect(source.setFrameRate).toHaveBeenLastCalledWith(0);
});

test('禁用 dynamic Layer 停止 continuous source，重新启用后恢复且重复设置无副作用', () => {
  const paper = importEditor();
  const [bottom, top] = paper.layers.items;
  const source = fakeContinuousSource();
  const createSource = vi.spyOn(paper._renderScheduler, 'createContinuousSource').mockReturnValue(source);
  paper._layerManager.layers[1].animationEnabled = true;
  paper._syncDynamicLayerState();
  paper.animation.setFrameRate(30);
  expect(createSource).toHaveBeenCalledOnce();

  top.setEnabled(false);
  expect(paper._compositor.animatedLayerCount).toBe(0);
  expect(source.release).toHaveBeenCalledOnce();
  expect(paper._continuousRenderSource).toBeNull();
  top.setEnabled(false);
  expect(source.release).toHaveBeenCalledOnce();

  top.setEnabled(true);
  expect(paper._compositor.animatedLayerCount).toBe(1);
  expect(createSource).toHaveBeenCalledTimes(2);
  expect(paper._continuousRenderSource).toBe(source);
  bottom.setEnabled(false);
  expect(paper._compositor.animatedLayerCount).toBe(1);
});

test('PaperLayer enabled 校验 idle、类型和 handle，no-op 不产生事件或 render', () => {
  const { paper } = editor();
  paper.requestRender = vi.fn();
  const handle = paper.layers.active;
  const events = [];
  paper.addEventListener('contentchange', (event) => events.push(event));
  paper.requestRender.mockClear();
  expect(handle.enabled).toBe(true);
  expect(() => handle.setEnabled(undefined)).toThrow(/boolean/);
  expect(() => handle.setEnabled(null)).toThrow(/boolean/);
  expect(handle.enabled).toBe(true);
  handle.setEnabled(true);
  expect(events).toEqual([]);
  expect(paper.requestRender).not.toHaveBeenCalled();
  paper.beginStroke({ x: 0, y: 0, radius: 0.005 });
  expect(() => handle.setEnabled(false)).toThrow(/stroke is active/);
  expect(handle.enabled).toBe(true);
  paper.cancelStroke();
  paper.requestRender.mockClear();
  handle.setEnabled(false);
  expect(handle.enabled).toBe(false);
  expect(events).toEqual([{ type: 'contentchange', source: 'layerenabled' }]);
  expect(paper.requestRender).toHaveBeenCalledOnce();
  // SDK editing remains possible while the active Layer is hidden.
  expect(() => paper.beginStroke({ x: 0, y: 0, radius: 0.005 })).not.toThrow();
  paper.cancelStroke();
  const foreign = importEditor().layers.items[0];
  expect(() => paper.layers.remove(foreign)).toThrow(/belong/);
  paper.layers.remove(handle);
  expect(() => handle.enabled).toThrow(/no longer valid/);
  expect(() => handle.setEnabled(true)).toThrow(/no longer valid/);
});

test('N1Paper 最后一个 dynamic Layer 消失时释放 source', () => {
  const paper = importEditor();
  const source = fakeContinuousSource();
  vi.spyOn(paper._renderScheduler, 'createContinuousSource').mockReturnValue(source);
  paper._layerManager.layers.forEach((layer) => { layer.animationEnabled = true; });
  paper._syncDynamicLayerState();
  paper.animation.setFrameRate(30);

  paper.layers.remove(paper.layers.items[0]);
  expect(source.release).not.toHaveBeenCalled();
  paper._layerManager.layers[0].animationEnabled = false;
  paper._syncDynamicLayerState();
  expect(source.release).toHaveBeenCalledOnce();
  expect(paper._continuousRenderSource).toBeNull();
});

test('新 Paper 与 newPaper 默认创建一层水性笔 Layer，并选中它', async () => {
  const paper = await N1Paper.create({ canvas: { clientWidth: 1, clientHeight: 1 }, wasmUrl: '/n1paper-core.wasm' });
  for (const reset of [false, true]) {
    if (reset) expect(paper.newPaper()).toBeUndefined();
    expect(paper.layers.items).toHaveLength(1);
    expect(paper.layers.active).toBe(paper.layers.items[0]);
    expect(paper.layers.items[0].getBrushMaterial().getShaderSource()).toBeUndefined();
    expect(paper.layers.items[0].getBrushMaterial().isUsingFallbackPipeline()).toBe(false);
    const added = paper.layers.add();
    expect(added.getBrushMaterial().getShaderSource()).toBeUndefined();
    paper.layers.remove(added);
  }
  paper.destroy();
});

test('创建时可携带层描述与激活层序号', async () => {
  const paper = await N1Paper.create({
    canvas: { clientWidth: 1, clientHeight: 1 },
    wasmUrl: '/n1paper-core.wasm',
    layers: [{ shaderSource: 'grid shader' }, {}],
    activeLayerIndex: 1,
  });

  expect(paper.layers.items).toHaveLength(2);
  expect(paper.layers.items.map((layer) => layer.getBrushMaterial().getShaderSource())).toEqual(['grid shader', undefined]);
  expect(paper.layers.items[0].getBrushMaterial().isUsingFallbackPipeline()).toBe(false);
  expect(paper.layers.active).toBe(paper.layers.items[1]);
  paper.destroy();
});

test('层描述的激活层序号缺省为第一层', async () => {
  const paper = await N1Paper.create({
    canvas: { clientWidth: 1, clientHeight: 1 },
    wasmUrl: '/n1paper-core.wasm',
    layers: [{ }, {}],
  });

  expect(paper.layers.active).toBe(paper.layers.items[0]);
  paper.destroy();
});

test('newPaper 携带层描述时先构建候选层，成功后整体替换', async () => {
  const paper = await N1Paper.create({ canvas: { clientWidth: 1, clientHeight: 1 }, wasmUrl: '/n1paper-core.wasm' });
  const previousRuntimeLayers = paper._layerManager.layers;
  const previousHandles = paper.layers.items;

  const created = paper.newPaper({ layers: [{ shaderSource: 'grid shader' }, {}], activeLayerIndex: 1 });
  expect(created).toBeInstanceOf(Promise);
  await created;

  expect(paper.layers.items).toHaveLength(2);
  expect(paper.layers.items[0].getBrushMaterial().getShaderSource()).toBe('grid shader');
  expect(paper.layers.active).toBe(paper.layers.items[1]);
  expect(previousRuntimeLayers.every((layer) => layer.cleaned)).toBe(true);
  previousHandles.forEach((layer) => expect(() => layer.id).toThrow(/no longer valid/));
  paper.destroy();
});

test('层描述里的 Shader 编译失败仍算成功，源被保留并标记为降级', async () => {
  runtime.fallbackShaderSources = ['broken shader'];
  const paper = await N1Paper.create({
    canvas: { clientWidth: 1, clientHeight: 1 },
    wasmUrl: '/n1paper-core.wasm',
    layers: [{ shaderSource: 'broken shader' }, {}],
    activeLayerIndex: 1,
  });

  expect(paper.layers.items).toHaveLength(2);
  expect(paper.layers.items[0].getBrushMaterial().getShaderSource()).toBe('broken shader');
  expect(paper.layers.items[0].getBrushMaterial().isUsingFallbackPipeline()).toBe(true);
  expect(paper.getShaderFallbackLayers()).toEqual([paper.layers.items[0]]);
  paper.destroy();
});

test('层描述构建失败时释放候选层且运行时保持原状', async () => {
  const paper = await N1Paper.create({ canvas: { clientWidth: 1, clientHeight: 1 }, wasmUrl: '/n1paper-core.wasm' });
  const previousRuntimeLayers = paper._layerManager.layers;
  const previousHandles = paper.layers.items;
  runtime.shaderSourceErrorAt = 2;

  await expect(paper.newPaper({ layers: [{ shaderSource: 'first shader' }, { shaderSource: 'second shader' }] }))
    .rejects.toThrow('shader source failed');

  expect(paper._layerManager.layers).toEqual(previousRuntimeLayers);
  expect(paper.layers.items).toEqual(previousHandles);
  expect(previousRuntimeLayers.every((layer) => !layer.cleaned)).toBe(true);
  expect(runtime.createdLayers.filter((layer) => layer.cleaned)).toHaveLength(2);
  expect(previousHandles[0].getBrushMaterial().getShaderSource()).toBeUndefined();
  paper.destroy();
});

test('拒绝非法的层描述且不创建任何 Layer', async () => {
  const options = { canvas: { clientWidth: 1, clientHeight: 1 }, wasmUrl: '/n1paper-core.wasm' };

  await expect(N1Paper.create({ ...options, layers: [] })).rejects.toThrow(/at least one Layer/);
  await expect(N1Paper.create({ ...options, layers: [null] })).rejects.toThrow(/layers\[0\] must be an object/);
  await expect(N1Paper.create({ ...options, layers: [{ shaderSource: ' ' }] })).rejects.toThrow(/shaderSource/);
  await expect(N1Paper.create({ ...options, layers: [{}], activeLayerIndex: 1 })).rejects.toThrow(/activeLayerIndex/);
  await expect(N1Paper.create({ ...options, layers: [{}], activeLayerIndex: -1 })).rejects.toThrow(/activeLayerIndex/);
  await expect(N1Paper.create({ ...options, layers: [{ strokes: [] }] })).rejects.toThrow(/not supported/);
  expect(runtime.createdLayers).toEqual([]);
  expect(runtime.rendererInit).not.toHaveBeenCalled();

  const paper = await N1Paper.create(options);
  expect(() => paper.newPaper({ layers: [{}], activeLayerIndex: 2 })).toThrow(/activeLayerIndex/);
  expect(paper.layers.items).toHaveLength(1);
  paper.destroy();
});

test.each([undefined, null, {}, { n1_param_color: '#123456FF' }])('新建入口拒绝已删除的 parameterValues 选项 %j，且不创建资源或替换现有 Paper', async (parameterValues) => {
  const options = { canvas: { clientWidth: 1, clientHeight: 1 }, wasmUrl: '/n1paper-core.wasm' };
  const layers = [{ parameterValues }];

  await expect(N1Paper.create({ ...options, layers })).rejects.toThrow('layers[0].parameterValues is not supported');
  expect(runtime.createdLayers).toEqual([]);
  expect(runtime.rendererInit).not.toHaveBeenCalled();

  const paper = await N1Paper.create({ ...options, layers: [{ shaderSource: 'existing shader' }] });
  try {
    const previousRuntimeLayers = paper._layerManager.layers;
    const previousHandles = paper.layers.items;
    const previousActive = paper.layers.active;
    previousActive.setEnabled(false);
    const previousContents = paper.exportPaperFile();
    const createdCount = runtime.createdLayers.length;
    const notify = vi.fn();
    paper.addEventListener('contentchange', notify);
    paper.addEventListener('viewchange', notify);

    expect(() => paper.newPaper({ layers })).toThrow('layers[0].parameterValues is not supported');
    expect(runtime.createdLayers).toHaveLength(createdCount);
    expect(paper._layerManager.layers).toEqual(previousRuntimeLayers);
    expect(paper.layers.items).toEqual(previousHandles);
    expect(paper.layers.active).toBe(previousActive);
    expect(previousActive.getBrushMaterial().getShaderSource()).toBe('existing shader');
    expect(previousActive.enabled).toBe(false);
    expect(previousRuntimeLayers.every((layer) => !layer.cleaned)).toBe(true);
    expect(paper.exportPaperFile()).toEqual(previousContents);
    expect(notify).not.toHaveBeenCalled();
  } finally { paper.destroy(); }
});

test('N1Paper 初始化时记录一致的 SDK 与 WASM 版本', async () => {
  const paper = await N1Paper.create({ canvas: { clientWidth: 1, clientHeight: 1 }, wasmUrl: '/n1paper-core.wasm' });

  expect(N1Paper.version).toMatch(/^\d+\.\d+\.\d+$/);
  expect(paper.wasmVersion).toBe(N1Paper.version);
  expect(paper.version).toBeUndefined();
  expect(runtime.rendererInit).toHaveBeenCalledOnce();
});

test('N1Paper 忽略布局收缩期间的零尺寸 resize', () => {
  const paper = new N1Paper({ canvas: {}, wasmUrl: '/n1paper-core.wasm' });
  const renderer = { resize: vi.fn() };
  const layers = Array.from({ length: 2 }, () => ({ resize: vi.fn(), _getShaderParameters: () => staticParameters }));
  paper.renderer = renderer;
  installManager(paper, layers.map((layer, index) => ({ id: `layer-${index}`, layer })));
  paper.requestRender = vi.fn();

  paper.resize(751, 0);

  expect(renderer.resize).not.toHaveBeenCalled();
  expect(layers[0].resize).not.toHaveBeenCalled();
  expect(paper.requestRender).not.toHaveBeenCalled();
});

test('N1Paper 转发并回放 GPU device loss 诊断信息', async () => {
  const paper = await N1Paper.create({ canvas: { clientWidth: 1, clientHeight: 1 }, wasmUrl: '/n1paper-core.wasm' });
  const events = [];
  runtime.rendererDeviceLost({ reason: 'unknown', message: 'GPU reset by the driver' });
  paper.addEventListener('devicelost', (event) => events.push(event));

  expect(events).toEqual([{
    type: 'devicelost',
    source: 'device',
    reason: 'unknown',
    message: 'GPU reset by the driver',
  }]);
  paper.requestRender();
  expect(paper._renderScheduler.hasPendingFrame).toBe(false);
});

test('N1Paper device loss 后无 active stroke 时仍可导出 Paper', async () => {
  const paper = await N1Paper.create({ canvas: { clientWidth: 1, clientHeight: 1 }, wasmUrl: '/n1paper-core.wasm' });
  await paper.importPaperFile(encodePaperFile({ layers: paperLayers([layerFile(0)]) }));
  runtime.rendererDeviceLost({ reason: 'unknown', message: 'GPU reset by the driver' });

  expect(() => paper.exportPaperFile()).not.toThrow();
});

test('N1Paper device loss 后释放 source 且绝不重建', async () => {
  const paper = await N1Paper.create({ canvas: { clientWidth: 1, clientHeight: 1 }, wasmUrl: '/n1paper-core.wasm' });
  const source = fakeContinuousSource();
  const createSource = vi.spyOn(paper._renderScheduler, 'createContinuousSource').mockReturnValue(source);
  paper._layerManager.layers[0].animationEnabled = true;
  paper._syncDynamicLayerState();
  paper.animation.setFrameRate(30);
  expect(createSource).toHaveBeenCalledOnce();

  runtime.rendererDeviceLost({ reason: 'unknown', message: 'GPU reset by the driver' });
  expect(source.release).toHaveBeenCalledOnce();
  expect(paper._continuousRenderSource).toBeNull();

  paper.animation.setFrameRate(60);
  paper._syncDynamicLayerState();
  expect(createSource).toHaveBeenCalledOnce();
});

test('N1Paper destroy 释放 source 且后续配置不重建', () => {
  const paper = importEditor();
  const source = fakeContinuousSource();
  const createSource = vi.spyOn(paper._renderScheduler, 'createContinuousSource').mockReturnValue(source);
  paper._layerManager.layers[0].animationEnabled = true;
  paper._syncDynamicLayerState();
  paper.animation.setFrameRate(30);
  paper.destroy();

  expect(source.release).toHaveBeenCalledOnce();
  expect(paper._continuousRenderSource).toBeNull();
  paper.animation.setFrameRate(60);
  expect(createSource).toHaveBeenCalledOnce();
});

test('N1Paper 初始化期间发生 GPU device loss 仍会回放诊断信息', async () => {
  runtime.rendererInit.mockImplementationOnce(() => {
    runtime.rendererDeviceLost({ reason: 'unknown', message: 'Lost during initialization' });
  });
  const paper = await N1Paper.create({ canvas: { clientWidth: 1, clientHeight: 1 }, wasmUrl: '/n1paper-core.wasm' });
  const listener = vi.fn();
  paper.addEventListener('devicelost', listener);

  expect(listener).toHaveBeenCalledOnce();
  expect(listener).toHaveBeenCalledWith({
    type: 'devicelost',
    source: 'device',
    reason: 'unknown',
    message: 'Lost during initialization',
  });
});

test('N1Paper 在 WASM 版本不一致时拒绝初始化', async () => {
  runtime.wasmVersion = '0.8.0';

  await expect(N1Paper.create({ canvas: {}, wasmUrl: '/n1paper-core.wasm' })).rejects.toThrow(
    `N1Paper SDK/WASM version mismatch: SDK ${N1Paper.version}, WASM 0.8.0`,
  );
  expect(runtime.rendererInit).not.toHaveBeenCalled();
});

test('N1Paper 笔画默认使用 draw，并按原值向 Layer 转发样本半径', () => {
  const { paper, calls } = editor();
  const changes = [];
  paper._compositor.contentDirtyFrom = null;
  paper.requestRender = vi.fn();
  paper.addEventListener('contentchange', (event) => changes.push(event));
  paper._layerManager.activeLayer.getBrush = () => { throw new Error('draw must not require a Brush'); };

  expect(paper.isStrokeActive).toBe(false);
  paper.beginStroke({ x: 0.2, y: -0.3, radius: 0.004 });
  expect(paper.isStrokeActive).toBe(true);
  expect(() => paper.layers.activate(layerById(paper, 'second'))).toThrow(/stroke is active/);
  paper.addStrokePoint({ x: 0.4, y: -0.5, radius: 0.008 });
  paper.endStroke();

  expect(paper.isStrokeActive).toBe(false);
  expect(calls).toEqual([
    ['start', 0.2, -0.3, 0.004],
    ['point', 0.4, -0.5, 0.008],
    ['end'],
  ]);
  expect(paper._compositor.contentDirtyFrom).toBe(0);
  expect(paper.requestRender).toHaveBeenCalledTimes(3);
  expect(changes).toEqual([{ type: 'contentchange', source: 'stroke' }]);
});

test('N1Paper 拒绝非法 tool 且不调用 Layer、改变状态或发出副作用', () => {
  const { paper, calls } = editor();
  const events = [];
  paper._compositor.contentDirtyFrom = null;
  paper.requestRender = vi.fn();
  paper.addEventListener('contentchange', (event) => events.push(event));

  for (const tool of ['paint', '', {}, null]) {
    expect(() => paper.beginStroke({ x: 0.2, y: -0.3, radius: 0.004 }, tool)).toThrow(/tool/i);
    expect(paper.isStrokeActive).toBe(false);
  }
  expect(calls).toEqual([]);
  expect(paper._compositor.contentDirtyFrom).toBeNull();
  expect(paper.requestRender).not.toHaveBeenCalled();
  expect(events).toEqual([]);
});

test('N1Paper draw 与 erase 互斥，空擦除仍保持活动直到完成', () => {
  const { paper, calls } = editor();
  const events = [];
  paper._compositor.contentDirtyFrom = null;
  paper.requestRender = vi.fn();
  paper.addEventListener('contentchange', (event) => events.push(event));

  paper.beginStroke({ x: 0.2, y: -0.3, radius: 0.004 });
  expect(() => paper.beginStroke({ x: 0.3, y: -0.4, radius: 0.006 }, 'erase')).toThrow(/already active/);
  paper.endStroke();
  paper._compositor.contentDirtyFrom = null;
  paper._layerManager.activeLayer.getBrush = () => { throw new Error('erase must not require a Brush'); };
  paper.beginStroke({ x: 0.3, y: -0.4, radius: 0.006 }, 'erase');
  expect(paper.isStrokeActive).toBe(true);
  expect(() => paper.beginStroke({ x: 0.4, y: -0.5, radius: 0.008 }, 'draw')).toThrow(/already active/);
  expect(() => paper.layers.activate(layerById(paper, 'second'))).toThrow(/stroke is active/);
  expect(() => paper.layers.add()).toThrow(/stroke is active/);
  paper.addStrokePoint({ x: 0.4, y: -0.5, radius: 0.008 });
  paper.endStroke();

  expect(calls).toEqual([
    ['start', 0.2, -0.3, 0.004], ['end'],
    ['erase', 0.3, -0.4, 0.006], ['erase', 0.4, -0.5, 0.008], ['eraseEnd'],
  ]);
  expect(paper.isStrokeActive).toBe(false);
  expect(paper._compositor.contentDirtyFrom).toBeNull();
  expect(events).toEqual([{ type: 'contentchange', source: 'stroke' }]);
  expect(paper.requestRender).toHaveBeenCalledTimes(3);
});

test('N1Paper 无活动笔画时 end/cancel 不调用 Layer，add 被拒绝', () => {
  const { paper, calls } = editor();
  paper._compositor.contentDirtyFrom = null;
  paper.requestRender = vi.fn();

  expect(() => paper.addStrokePoint({ x: 0, y: 0, radius: 0.005 })).toThrow(/No active stroke/i);
  expect(() => paper.endStroke()).toThrow(/No active stroke/i);
  expect(() => paper.cancelStroke()).toThrow(/No active stroke/i);
  expect(calls).toEqual([]);
  expect(paper.isStrokeActive).toBe(false);
  expect(paper._compositor.contentDirtyFrom).toBeNull();
  expect(paper.requestRender).not.toHaveBeenCalled();
});

test('N1Paper 为每个 Layer 保存独立 Brush，切换后恢复各自状态', () => {
  const { paper } = editor();
  const [first, second] = paper.layers.items;
  const firstBrush = { baseWidth: 0.01 };
  const secondBrush = { baseWidth: 0.02 };

  first.setBrush(firstBrush);
  paper.layers.activate(second);
  expect(paper.activeBrush).not.toBe(firstBrush);
  second.setBrush(secondBrush);
  expect(paper.activeBrush).toBe(secondBrush);
  paper.layers.activate(first);
  expect(paper.activeBrush).toBe(firstBrush);
  expect(second.getBrush()).toBe(secondBrush);
});

test.each(['draw', 'erase'])('N1Paper 活动 %s 固定工具和目标 Layer，不从修改后的 Brush 重算半径', (type) => {
  const { paper, calls } = editor(3);
  const layers = paper._layerManager.layers;
  const inactiveDraw = layers.slice(0, 2).map((layer) => vi.spyOn(layer, 'strokeStart'));
  const inactiveErase = layers.slice(0, 2).map((layer) => vi.spyOn(layer, 'eraseStrokes'));
  paper.layers.activate(paper.layers.items[2]);
  const brush = paper.activeBrush;
  const nextBrush = { baseWidth: 0.5 };

  paper.beginStroke({ x: 0.2, y: 0.3, radius: 0.004 }, type);
  brush.baseWidth = 0.7;
  paper.setBrush(nextBrush);
  paper.addStrokePoint({ x: 0.4, y: 0.5, radius: 0.008 });
  paper.endStroke();

  expect(paper.activeBrush).toBe(nextBrush);
  expect(paper.layers.active.id).toBe('third');
  expect(calls).toEqual(type === 'draw' ? [
    ['start', 0.2, 0.3, 0.004], ['point', 0.4, 0.5, 0.008], ['end'],
  ] : [
    ['erase', 0.2, 0.3, 0.004], ['erase', 0.4, 0.5, 0.008], ['eraseEnd'],
  ]);
  for (const spy of [...inactiveDraw, ...inactiveErase]) expect(spy).not.toHaveBeenCalled();
});

test('N1Paper 空擦除期间拒绝集合修改、replacement、历史、视图和导出操作', async () => {
  const { paper } = editor(3);
  const [first, second] = paper.layers.items;
  const blocked = /stroke is active/;
  paper.beginStroke({ x: 0.2, y: 0.3, radius: 0.004 }, 'erase');
  try {
    for (const operation of [
      () => paper.layers.add(), () => paper.layers.remove(second),
      () => paper.layers.move(second, 0), () => paper.layers.activate(second),
      () => first.setEnabled(false), () => paper.newPaper(),
      () => first.clear(), () => paper.undo(), () => paper.redo(),
      () => paper.pan(1, 1), () => paper.zoomAt(2, 0.5, 0.5),
      () => paper.setViewLinked(false), () => paper.exportPaperFile(),
    ]) expect(operation).toThrow(blocked);
    await expect(paper.layers.duplicate(first)).rejects.toThrow(blocked);
    await expect(paper.importPaperFile(new Uint8Array())).rejects.toThrow(blocked);
    expect(paper.layers.items).toHaveLength(3);
    expect(paper.layers.active).toBe(first);
    expect(paper.isStrokeActive).toBe(true);
  } finally {
    paper.cancelStroke();
  }
  expect(paper.isStrokeActive).toBe(false);
  expect(() => paper.layers.activate(second)).not.toThrow();
});

test('N1Paper draw 与 erase 的 begin/add 都拒绝非法样本且不部分转发', () => {
  const { paper, calls } = editor();
  const invalidSamples = [
    null, {}, { y: 0, radius: 0.005 }, { x: 0, radius: 0.005 },
    { x: NaN, y: 0, radius: 0.005 }, { x: 0, y: Infinity, radius: 0.005 },
    { x: 0, y: 0, radius: undefined }, { x: 0, y: 0, radius: null },
    { x: 0, y: 0, radius: NaN }, { x: 0, y: 0, radius: Infinity },
    { x: 0, y: 0, radius: -Infinity }, { x: 0, y: 0, radius: 0 },
    { x: 0, y: 0, radius: -0.01 }, { x: 0, y: 0, radius: Number.MAX_VALUE },
    { x: 0, y: 0, radius: Number.MIN_VALUE },
  ];

  for (const tool of ['draw', 'erase']) {
    for (const sample of invalidSamples) {
      expect(() => paper.beginStroke(sample, tool)).toThrow();
      expect(paper.isStrokeActive).toBe(false);
    }
    expect(calls).toEqual([]);

    paper.beginStroke({ x: 0, y: 0, radius: 0.005 }, tool);
    const inputCount = calls.length;
    for (const sample of invalidSamples) {
      expect(() => paper.addStrokePoint(sample)).toThrow();
      expect(paper.isStrokeActive).toBe(true);
      expect(calls).toHaveLength(inputCount);
    }
    paper.cancelStroke();
    calls.length = 0;
  }
});

test('N1Paper 取消 erase 恢复预览、释放状态且不提交内容事件', () => {
  const { paper, calls } = editor();
  const events = [];
  paper.requestRender = vi.fn();
  paper.addEventListener('contentchange', (event) => events.push(event));
  paper._layerManager.activeLayer.eraserChanged = true;
  paper.beginStroke({ x: 0, y: 0, radius: 0.005 }, 'erase');
  paper.addStrokePoint({ x: 0.1, y: 0.1, radius: 0.006 });
  paper._compositor.contentDirtyFrom = null;
  paper.cancelStroke();
  expect(calls).toEqual([
    ['erase', 0, 0, 0.005], ['erase', 0.1, 0.1, 0.006], ['eraseCancel'],
  ]);
  expect(paper.isStrokeActive).toBe(false);
  expect(paper._compositor.contentDirtyFrom).toBe(0);
  expect(events).toEqual([]);
  expect(paper.requestRender).toHaveBeenCalledTimes(3);
});

test('N1Paper destroy 丢弃活动 erase，不提交内容事件', () => {
  const { paper, calls } = editor();
  const contentchange = vi.fn();
  paper.addEventListener('contentchange', contentchange);
  paper._layerManager.activeLayer.eraserChanged = true;
  paper.beginStroke({ x: 0, y: 0, radius: 0.005 }, 'erase');
  paper.destroy();
  expect(calls).toEqual([['erase', 0, 0, 0.005], ['eraseCancel']]);
  expect(contentchange).not.toHaveBeenCalled();
  expect(paper.isStrokeActive).toBe(false);
  expect(paper.destroyed).toBe(true);
});

test('N1Paper begin 成功后才激活 tool，生命周期异常仍释放活动状态', () => {
  const { paper } = editor();
  const layer = paper._layerManager.activeLayer;
  vi.spyOn(layer, 'strokeStart').mockImplementation(() => { throw new Error('draw start failed'); });
  expect(() => paper.beginStroke({ x: 0, y: 0, radius: 0.005 })).toThrow('draw start failed');
  expect(paper.isStrokeActive).toBe(false);
  layer.strokeStart.mockRestore();

  vi.spyOn(layer, 'eraseStrokes').mockImplementation(() => { throw new Error('erase start failed'); });
  expect(() => paper.beginStroke({ x: 0, y: 0, radius: 0.005 }, 'erase')).toThrow('erase start failed');
  expect(paper.isStrokeActive).toBe(false);
  layer.eraseStrokes.mockRestore();

  vi.spyOn(layer, 'strokeEnd').mockImplementation(() => { throw new Error('draw end failed'); });
  paper.beginStroke({ x: 0, y: 0, radius: 0.005 });
  expect(() => paper.endStroke()).toThrow('draw end failed');
  expect(paper.isStrokeActive).toBe(false);
  layer.strokeEnd.mockRestore();

  vi.spyOn(layer, 'eraseCancel').mockImplementation(() => { throw new Error('erase cancel failed'); });
  paper.beginStroke({ x: 0, y: 0, radius: 0.005 }, 'erase');
  expect(() => paper.cancelStroke()).toThrow('erase cancel failed');
  expect(paper.isStrokeActive).toBe(false);
});

test('N1Paper 返回不可变的当前视图快照', () => {
  const { paper } = editor();
  Object.assign(paper._layerManager.layers[0].viewer, { left: 1, top: -2, zoom: 3 });

  const view = paper.getView();
  view.zoom = 4;

  expect(view).toEqual({ left: 1, top: -2, zoom: 4 });
  expect(paper.getView()).toEqual({ left: 1, top: -2, zoom: 3 });
});

test('N1Paper 原子更新视图缩放和锚点位移', () => {
  const { paper } = editor();
  const changes = [];
  paper._layerManager.layers[0].viewer.viewToWorld = () => {};
  paper.addEventListener('viewchange', (event) => changes.push({ event, view: paper.getView() }));

  paper.transformView({ zoom: 2, anchorX: 0.2, anchorY: -0.1, targetX: 0.25, targetY: -0.1 });

  const view = paper.getView();
  expect(view.left).toBeCloseTo(0.075);
  expect(view.top).toBeCloseTo(-0.05);
  expect(view.zoom).toBe(2);
  expect(changes).toHaveLength(1);
  expect(changes[0]).toEqual({ event: { type: 'viewchange', source: 'view' }, view });
});

test('N1Paper importPaperFile 使用 async Promise contract', async () => {
  const paper = importEditor();
  const pending = paper.importPaperFile(encodePaperFile({ layers: [
    { id: 'bottom', file: layerFile(0, 0) },
    { id: 'top', file: layerFile(1) },
  ] }));
  expect(pending).toBeInstanceOf(Promise);
  await pending;
});

test('N1Paper 导入结果及 Shader 版本 warning 是深度不可变的', async () => {
  const paper = importEditor();
  runtime.layerImportWarnings = [
    { fileShaderApiVersion: 2, materialShaderApiVersion: 8 },
  ];

  const result = await paper.importPaperFile(encodePaperFile({ layers: [
    { id: 'bottom', file: layerFile(0, 0) },
    { id: 'top', file: layerFile(1) },
  ] }));

  expect(result.shaderVersionWarnings).toEqual([{
    layerId: 'bottom',
    fileShaderApiVersion: 2,
    materialShaderApiVersion: 8,
  }]);
  expect(Object.isFrozen(result)).toBe(true);
  expect(Object.isFrozen(result.shaderVersionWarnings)).toBe(true);
  expect(Object.isFrozen(result.shaderVersionWarnings[0])).toBe(true);
});

test('N1Paper 导入包含旧 Shader API Layer 的 Paper 正常加载并逐层汇总 warning', async () => {
  const paper = importEditor();
  runtime.layerImportWarnings = [
    { fileShaderApiVersion: 13, materialShaderApiVersion: SHADER_API_VERSION },
    null,
    { fileShaderApiVersion: 2, materialShaderApiVersion: SHADER_API_VERSION },
  ];

  const result = await paper.importPaperFile(encodePaperFile({ layers: [
    { id: 'bottom', file: layerFile(0, 0) },
    { id: 'middle', file: layerFile(1) },
    { id: 'top', file: layerFile(2) },
  ] }));

  // A stale Shader API warns; it never turns the Paper import into a failure.
  expect(paper._layerManager.layers).toHaveLength(3);
  expect(result.shaderVersionWarnings).toEqual([
    { layerId: 'bottom', fileShaderApiVersion: 13, materialShaderApiVersion: SHADER_API_VERSION },
    { layerId: 'top', fileShaderApiVersion: 2, materialShaderApiVersion: SHADER_API_VERSION },
  ]);
  expect(runtime.layerImportCalls).toBe(3);
});

test('N1Paper 按图层顺序聚合参数恢复 warning 并附加 layerId', async () => {
  const paper = importEditor();
  runtime.layerImportWarnings = [
    { fileShaderApiVersion: 2, materialShaderApiVersion: SHADER_API_VERSION },
    null,
    null,
  ];
  runtime.layerParameterWarnings = [
    [],
    [
      { code: 'invalid-value', parameterName: 'n1_param_gain', message: 'gain fell back' },
      { code: 'unknown-parameter', parameterName: 'n1_param_ghost', message: 'ghost ignored' },
    ],
    [{ code: 'invalid-values', parameterName: null, message: 'collection replaced' }],
  ];

  const result = await paper.importPaperFile(encodePaperFile({ layers: [
    { id: 'bottom', file: layerFile(0, 0) },
    { id: 'middle', file: layerFile(1) },
    { id: 'top', file: layerFile(2) },
  ] }));

  expect(result.shaderParameterWarnings).toEqual([
    { layerId: 'middle', code: 'invalid-value', parameterName: 'n1_param_gain', message: 'gain fell back' },
    { layerId: 'middle', code: 'unknown-parameter', parameterName: 'n1_param_ghost', message: 'ghost ignored' },
    { layerId: 'top', code: 'invalid-values', parameterName: null, message: 'collection replaced' },
  ]);
  // Parameter recovery and Shader API version warnings stay independent.
  expect(result.shaderVersionWarnings).toEqual([
    { layerId: 'bottom', fileShaderApiVersion: 2, materialShaderApiVersion: SHADER_API_VERSION },
  ]);
  expect(Object.isFrozen(result)).toBe(true);
  expect(Object.isFrozen(result.shaderParameterWarnings)).toBe(true);
  expect(result.shaderParameterWarnings.every((warning) => Object.isFrozen(warning))).toBe(true);
  // The result owns its items so later mock or Layer state cannot rewrite them.
  expect(result.shaderParameterWarnings[0]).not.toBe(runtime.layerParameterWarnings[1][0]);
});

test('N1Paper 无参数恢复时返回空的冻结 warning 数组', async () => {
  const paper = importEditor();

  const result = await paper.importPaperFile(encodePaperFile({ layers: [
    { id: 'bottom', file: layerFile(0, 0) },
    { id: 'top', file: layerFile(1) },
  ] }));

  expect(result.shaderParameterWarnings).toEqual([]);
  expect(Object.isFrozen(result.shaderParameterWarnings)).toBe(true);
});

test('N1Paper 导入失败时不泄漏此前的参数恢复 warning', async () => {
  const paper = importEditor();
  const originalLayers = paper._layerManager.layers;
  // The first candidate recovers a value; a later candidate fails, so nothing is adopted.
  runtime.layerParameterWarnings = [
    [{ code: 'invalid-value', parameterName: 'n1_param_gain', message: 'gain fell back' }],
    [],
  ];
  runtime.layerImportErrorAt = 2;

  await expect(paper.importPaperFile(encodePaperFile({ layers: [
    { id: 'bottom', file: layerFile(0, 0) },
    { id: 'top', file: layerFile(1) },
  ] }))).rejects.toThrow('candidate import failed');
  expect(paper._layerManager.layers).toEqual(originalLayers);

  runtime.layerImportErrorAt = null;
  runtime.layerParameterWarnings = [];
  runtime.layerImportCalls = 0;
  const result = await paper.importPaperFile(encodePaperFile({ layers: [
    { id: 'only', file: layerFile(0) },
  ] }));
  expect(result.shaderParameterWarnings).toEqual([]);
});

test('N1Paper 导入后汇总使用 fallback pipeline 的 Layer', async () => {
  const paper = importEditor();
  runtime.fallbackLayerImportCalls = [1, 3];

  await paper.importPaperFile(encodePaperFile({ layers: [
    { id: 'bottom', file: layerFile(0, 0) },
    { id: 'middle', file: layerFile(1) },
    { id: 'top', file: layerFile(2) },
  ] }));

  expect(paper.getShaderFallbackLayers().map((layer) => layer.id)).toEqual(['bottom', 'top']);
});

test('N1Paper 不把导入候选 Layer 提前计入当前动态 Layer 汇总或 source', async () => {
  const paper = importEditor();
  const source = fakeContinuousSource();
  const createSource = vi.spyOn(paper._renderScheduler, 'createContinuousSource').mockReturnValue(source);
  paper.animation.setFrameRate(30);
  let releaseImport;
  runtime.animationLayerImportCalls = [1];
  runtime.layerImportGate = new Promise((resolve) => { releaseImport = resolve; });

  const pending = paper.importPaperFile(encodePaperFile({ layers: [
    { id: 'candidate', file: layerFile(0) },
  ] }));
  await Promise.resolve();
  expect(paper._getDynamicLayerCount()).toBe(0);
  expect(createSource).not.toHaveBeenCalled();

  releaseImport();
  await pending;
  expect(paper._getDynamicLayerCount()).toBe(1);
  expect(createSource).toHaveBeenCalledOnce();
});

test('Ordinary、continuous 和 mixed frame 都逐层全量重建并 present 最上层输出', () => {
  for (const reason of [RenderFrameReason.Ordinary, RenderFrameReason.Continuous, RenderFrameReason.Mixed]) {
    const paper = importEditor();
    const layers = paper._layerManager.layers;
    layers[0].animationEnabled = true;
    layers[1].animationEnabled = false;
    const baseTexture = {};
    const renderer = {
      canvas: paper.canvas,
      beginFrame: vi.fn(),
      getBaseTexture: vi.fn(() => baseTexture),
      endFrame: vi.fn(),
    };
    paper.renderer = renderer;

    paper._renderOnce(100, reason);

    expect(renderer.beginFrame).toHaveBeenCalledOnce();
    expect(renderer.beginFrame.mock.calls[0][0]).toHaveLength(2);
    expect(renderer.getBaseTexture).toHaveBeenCalledOnce();
    expect(layers.map((layer) => layer.fullRebuildInputs)).toEqual([
      [[baseTexture, 0]],
      [[layers[0].persistTex, 1]],
    ]);
    expect(layers.map((layer) => layer.fullRebuildCalls)).toEqual([['full'], ['full']]);
    expect(renderer.endFrame).toHaveBeenCalledWith(layers[1].persistTex);
    expect(renderer).not.toHaveProperty('compositeLayers');
  }
});

test('N1Paper 导入相同 ID 的重排图层且 Viewer 未变化时只发送 contentchange', async () => {
  const paper = importEditor([0, 0, 1], [1, -1, 2]);
  const events = [];
  paper.addEventListener('contentchange', (event) => events.push(event));
  paper.addEventListener('viewchange', (event) => events.push(event));

  await paper.importPaperFile(encodePaperFile({ layers: [
    { id: 'top', file: layerFile(1, -1, 2) },
    { id: 'bottom', file: layerFile(0, 0) },
  ] }));

  expect(events).toEqual([{ type: 'contentchange', source: 'load' }]);
});

test('N1Paper 导入重排图层且某个相同 ID 的 Viewer 变化时发送一次 viewchange', async () => {
  const paper = importEditor();
  paper.layers.activate(layerById(paper, 'top'));
  const events = [];
  paper.addEventListener('contentchange', (event) => events.push(event));
  paper.addEventListener('viewchange', (event) => events.push(event));

  await paper.importPaperFile(encodePaperFile({ layers: [
    { id: 'top', file: layerFile(3) },
    { id: 'bottom', file: layerFile(0, 0) },
  ] }));

  expect(events).toEqual([
    { type: 'contentchange', source: 'load' },
    { type: 'viewchange', source: 'load' },
  ]);
  expect(paper.getView()).toEqual({ left: 3, top: -3, zoom: 1 });
});

test('N1Paper 导入新增 Layer ID 时发送一次 viewchange', async () => {
  const paper = importEditor();
  const events = [];
  paper.addEventListener('contentchange', (event) => events.push(event));
  paper.addEventListener('viewchange', (event) => events.push(event));

  await paper.importPaperFile(encodePaperFile({ layers: [
    { id: 'bottom', file: layerFile(0, 0) },
    { id: 'new', file: layerFile(0, 0) },
  ] }));

  expect(events).toEqual([
    { type: 'contentchange', source: 'load' },
    { type: 'viewchange', source: 'load' },
  ]);
});

test('N1Paper 导入单层时在当前 ID 缺失后回退首层并发送 viewchange', async () => {
  const paper = importEditor();
  paper.layers.activate(layerById(paper, 'top'));
  const events = [];
  paper.addEventListener('contentchange', (event) => events.push(event));
  paper.addEventListener('viewchange', (event) => events.push(event));

  await paper.importPaperFile(encodePaperFile({ layers: [{ id: 'only', file: layerFile(0) }] }));

  expect(paper.layers.items.map((layer) => layer.id)).toEqual(['only']);
  expect(paper.layers.active.id).toBe('only');
  expect(events).toEqual([
    { type: 'contentchange', source: 'load' },
    { type: 'viewchange', source: 'load' },
  ]);
});

test('N1Paper 导入三层时保留顺序并按稳定 ID 保持当前层', async () => {
  const paper = importEditor();
  paper.layers.activate(layerById(paper, 'top'));

  await paper.importPaperFile(encodePaperFile({ layers: [
    { id: 'bottom', file: layerFile(0, 0) },
    { id: 'middle', file: layerFile(1) },
    { id: 'top', file: layerFile(2) },
  ] }));

  expect(paper.layers.items.map((layer) => layer.id)).toEqual(['bottom', 'middle', 'top']);
  expect(paper.layers.active.id).toBe('top');
});

test('N1Paper 导出并跨实例导入时恢复活动层及其运行时状态', async () => {
  const source = importEditor();
  await source.importPaperFile(encodePaperFile({ layers: [
    { id: 'bottom', file: layerFile(0, 0) },
    { id: 'top', file: layerFile(2, -2, 2) },
  ] }));
  source.layers.activate(layerById(source, 'top'));
  const exported = source.exportPaperFile();

  const target = importEditor();
  const events = [];
  target.addEventListener('contentchange', (event) => events.push(event));
  target.addEventListener('viewchange', (event) => events.push(event));
  await target.importPaperFile(exported);

  expect(decodePaperFile(exported).activeLayerId).toBe('top');
  expect(target.layers.items.map((layer) => layer.id)).toEqual(['bottom', 'top']);
  expect(target.layers.active.id).toBe('top');
  expect(target.getView()).toEqual({ left: 2, top: -2, zoom: 2 });
  expect(events).toEqual([
    { type: 'contentchange', source: 'load' },
    { type: 'viewchange', source: 'load' },
  ]);
});

test('N1Paper 导入带活动层字段的文件时覆盖当前活动层', async () => {
  const paper = importEditor();
  paper.layers.activate(layerById(paper, 'top'));
  await paper.importPaperFile(encodePaperFile({
    layers: [
      { id: 'bottom', file: layerFile(0, 0) },
      { id: 'top', file: layerFile(1) },
    ],
    activeLayerId: 'bottom',
  }));

  expect(paper.layers.active.id).toBe('bottom');
});

test('N1Paper 导入无效活动层字段时保留原状态且不发送事件', async () => {
  const paper = importEditor();
  const originalManager = paper._layerManager;
  const events = [];
  paper.addEventListener('contentchange', (event) => events.push(event));
  paper.addEventListener('viewchange', (event) => events.push(event));
  const valid = encodePaperFile({ layers: [
    { id: 'bottom', file: layerFile(0, 0) },
    { id: 'top', file: layerFile(1) },
  ] });
  const malformed = (() => {
    const container = decodeContainer(valid);
    const descriptor = decodeJsonPayload(container.payloads[0]);
    descriptor.activeLayerId = 'missing';
    return encodeContainer({ payloads: [encodeJsonPayload(descriptor), ...container.payloads.slice(1)] });
  })();

  await expect(paper.importPaperFile(malformed)).rejects.toThrow(/activeLayerId/);
  expect(paper._layerManager).toBe(originalManager);
  expect(paper.layers.active.id).toBe('bottom');
  expect(events).toEqual([]);
});

test('PAPER enabled 经导出与候选导入恢复，失败导入保持旧 handle、动画与事件', async () => {
  const paper = importEditor();
  await paper.importPaperFile(encodePaperFile({ layers: [
    { id: 'bottom', file: layerFile(0) }, { id: 'top', file: layerFile(1) },
  ] }));
  const [bottom, top] = paper.layers.items;
  bottom.setEnabled(false);
  const exported = paper.exportPaperFile();
  expect(decodePaperFile(exported).layers.map((layer) => layer.enabled)).toEqual([false, true]);
  await paper.importPaperFile(exported);
  expect(paper.layers.items.map((layer) => layer.enabled)).toEqual([false, true]);
  expect(() => bottom.enabled).toThrow(/no longer valid/);
  const current = paper.layers.items[0];
  const source = fakeContinuousSource();
  vi.spyOn(paper._renderScheduler, 'createContinuousSource').mockReturnValue(source);
  paper._layerManager.layers[0].animationEnabled = true;
  paper._syncDynamicLayerState();
  paper.animation.setFrameRate(30);
  expect(paper._compositor.animatedLayerCount).toBe(0);
  const events = [];
  paper.addEventListener('contentchange', (event) => events.push(event));
  const descriptorContainer = decodeContainer(exported);
  const descriptor = decodeJsonPayload(descriptorContainer.payloads[0]);
  descriptor.layers[0].enabled = null;
  const malformed = encodeContainer({ payloads: [encodeJsonPayload(descriptor), ...descriptorContainer.payloads.slice(1)] });
  await expect(paper.importPaperFile(malformed)).rejects.toThrow(/enabled/);
  expect(paper.layers.items[0]).toBe(current);
  expect(current.enabled).toBe(false);
  expect(paper._compositor.animatedLayerCount).toBe(0);
  expect(paper._continuousRenderSource).toBeNull();
  expect(events).toEqual([]);
  runtime.layerImportErrorAt = runtime.layerImportCalls + 1;
  await expect(paper.importPaperFile(exported)).rejects.toThrow(/candidate import failed/);
  expect(paper.layers.items[0]).toBe(current);
  expect(current.enabled).toBe(false);
  expect(paper._compositor.animatedLayerCount).toBe(0);
  expect(events).toEqual([]);
  expect(() => top.enabled).toThrow(/no longer valid/);
});

test('N1Paper 导入重排后按稳定 ID 保持当前层并更新运行时状态', async () => {
  const paper = importEditor();
  const previousLayers = paper._layerManager.layers;
  paper.layers.activate(layerById(paper, 'top'));

  await paper.importPaperFile(encodePaperFile({ layers: [
    { id: 'top', file: layerFile(0, 0) },
    { id: 'bottom', file: layerFile(1) },
  ] }));

  expect(paper.layers.active.id).toBe('top');
  expect(previousLayers.every((layer) => layer.cleaned)).toBe(true);
});

test('N1Paper 通过 ID 切换活动层时发送一次 viewchange', () => {
  const paper = importEditor();
  const events = [];
  paper.addEventListener('viewchange', (event) => events.push(event));

  paper.layers.activate(layerById(paper, 'top'));
  paper.layers.activate(layerById(paper, 'top'));
  paper.layers.activate(layerById(paper, 'bottom'));

  expect(events).toEqual([
    { type: 'viewchange', source: 'layeractive' },
    { type: 'viewchange', source: 'layeractive' },
  ]);
});

test('N1Paper 切换图层后只操作当前图层的 Viewer', () => {
  const { paper } = editor();
  paper.setViewLinked(false);

  paper.pan(0.2, -0.3);
  expect(paper._layerManager.layers[0].viewer).toMatchObject({ left: -0.2, top: 0.3, zoom: 1 });
  expect(paper._layerManager.layers[1].viewer).toMatchObject({ left: 0, top: 0, zoom: 1 });

  paper.layers.activate(layerById(paper, 'second'));
  expect(paper.getView()).toEqual({ left: 0, top: 0, zoom: 1 });
  paper.zoomAt(2, 0, 0);
  expect(paper._layerManager.layers[1].viewer).toMatchObject({ left: 0, top: 0, zoom: 2 });
  expect(paper._layerManager.layers[0].viewer).toMatchObject({ left: -0.2, top: 0.3, zoom: 1 });

  paper.layers.activate(layerById(paper, 'first'));
  expect(paper.getView()).toEqual({ left: -0.2, top: 0.3, zoom: 1 });
});

test('viewLinked 默认开启，切换不改变任何 Viewer 或请求渲染，重复设置不发送事件', () => {
  const paper = viewEditor([1, -2, 2], [-3, 4, 5]);
  const viewers = paper._layerManager.layers.map((layer) => layer.viewer);
  const before = viewers.map(({ left, top, zoom }) => ({ left, top, zoom }));
  const events = [];
  paper.addEventListener('viewchange', (event) => events.push(event));

  expect(paper.viewLinked).toBe(true);
  paper.setViewLinked(false);
  paper.setViewLinked(false);
  expect(paper.viewLinked).toBe(false);
  paper.setViewLinked(true);
  expect(paper.viewLinked).toBe(true);
  expect(viewers.map(({ left, top, zoom }) => ({ left, top, zoom }))).toEqual(before);
  expect(paper.requestRender).not.toHaveBeenCalled();
  expect(events).toEqual([
    { type: 'viewchange', source: 'viewlink' },
    { type: 'viewchange', source: 'viewlink' },
  ]);
});

test('newPaper 成功时重置为 linked，并在通知时已更新状态', () => {
  const paper = importEditor();
  paper.setViewLinked(false);
  const events = [];
  paper.addEventListener('viewchange', (event) => events.push({ event, linked: paper.viewLinked }));

  paper.newPaper();

  expect(paper.viewLinked).toBe(true);
  expect(events).toEqual([{ event: { type: 'viewchange', source: 'new' }, linked: true }]);
});

test('导入 Paper 成功时重置为 linked，Viewer 不变时只发送 contentchange', async () => {
  const paper = importEditor();
  paper.setViewLinked(false);
  const events = [];
  paper.addEventListener('contentchange', (event) => events.push({ event, linked: paper.viewLinked }));
  paper.addEventListener('viewchange', (event) => events.push({ event, linked: paper.viewLinked }));

  await paper.importPaperFile(encodePaperFile({
    layers: [
      { id: 'bottom', file: layerFile(0, 0) },
      { id: 'top', file: layerFile(0, 0) },
    ],
    activeLayerId: 'bottom',
  }));

  expect(paper.viewLinked).toBe(true);
  expect(paper._layerManager.layers.map(({ viewer }) => ({ left: viewer.left, top: viewer.top, zoom: viewer.zoom })))
    .toEqual([{ left: 0, top: 0, zoom: 1 }, { left: 0, top: 0, zoom: 1 }]);
  expect(events).toEqual([{ event: { type: 'contentchange', source: 'load' }, linked: true }]);
});

test('导入 Paper 失败时保留原 linked 状态', async () => {
  const paper = importEditor();
  paper.setViewLinked(false);
  runtime.layerImportErrorAt = 1;
  const events = [];
  paper.addEventListener('viewchange', (event) => events.push(event));

  await expect(paper.importPaperFile(encodePaperFile({ layers: [{ id: 'only', file: layerFile(2, -3, 4) }] })))
    .rejects.toThrow('candidate import failed');

  expect(paper.viewLinked).toBe(false);
  expect(events).toEqual([]);
});

test('OFF 时 transformView 仅更新 active Layer', () => {
  const paper = viewEditor([1, -2, 2], [-3, 4, 4]);
  const [active, inactive] = paper._layerManager.layers.map((layer) => layer.viewer);
  paper.setViewLinked(false);

  paper.transformView({ zoom: 3, anchorX: 0.25, anchorY: -0.5, targetX: 0.4, targetY: -0.25 });

  expect(active.zoom).toBe(3);
  expect(active.left).toBeCloseTo(1 + 0.25 / 2 - 0.4 / 3);
  expect(active.top).toBeCloseTo(-2 - 0.5 / 2 + 0.25 / 3);
  expect({ left: inactive.left, top: inactive.top, zoom: inactive.zoom }).toEqual({ left: -3, top: 4, zoom: 4 });
});

test('linked pan 对不同 zoom 的 Layer 产生相同屏幕位移并保持错位', () => {
  const paper = viewEditor([1, -2, 2], [-3, 4, 4]);
  const viewers = paper._layerManager.layers.map((layer) => layer.viewer);
  const before = viewers.map((viewer) => {
    const point = [0, 0];
    viewer.worldToView(point);
    return { left: viewer.left, top: viewer.top, zoom: viewer.zoom, point };
  });
  const events = [];
  paper.addEventListener('viewchange', (event) => events.push(event));

  paper.pan(0.5, -0.25);

  viewers.forEach((viewer, index) => {
    expect(viewer.left).toBeCloseTo(before[index].left - 0.5 / before[index].zoom);
    expect(viewer.top).toBeCloseTo(before[index].top + 0.25 / before[index].zoom);
    expect(viewer.zoom).toBe(before[index].zoom);
    const point = [0, 0];
    viewer.worldToView(point);
    expect(point[0] - before[index].point[0]).toBeCloseTo(0.5);
    expect(point[1] - before[index].point[1]).toBeCloseTo(-0.25);
  });
  expect(viewers[0].left).not.toBe(viewers[1].left);
  expect(events).toEqual([{ type: 'viewchange', source: 'view' }]);
  expect(paper.requestRender).toHaveBeenCalledOnce();
});

test('linked view still transforms disabled viewers when the disabled Layer is active', () => {
  const paper = viewEditor([1, -2, 2], [-3, 4, 4]);
  const disabled = paper.layers.active;
  disabled.setEnabled(false);
  const viewers = paper._layerManager.layers.map((layer) => layer.viewer);
  const positions = viewers.map((viewer) => ({ left: viewer.left, top: viewer.top, zoom: viewer.zoom }));

  paper.pan(0.4, -0.2);
  paper.zoomAt(4, 0, 0);

  expect(viewers[0].left).not.toBe(positions[0].left);
  expect(viewers[1].left).not.toBe(positions[1].left);
  expect(viewers.map((viewer) => viewer.zoom)).toEqual([4, 8]);
  expect(disabled.enabled).toBe(false);
});

test('linked zoomAt 和 transformView 使用各层自己的坐标和同一 view-space anchor/target', () => {
  const paper = viewEditor([1, -2, 2], [-3, 4, 4]);
  const viewers = paper._layerManager.layers.map((layer) => layer.viewer);
  const anchor = [0.25, -0.5];
  const target = [0.4, -0.25];
  const worlds = viewers.map((viewer) => {
    const point = [...anchor];
    viewer.viewToWorld(point);
    return point;
  });
  const events = [];
  paper.addEventListener('viewchange', (event) => events.push(event));

  paper.transformView({ zoom: 4, anchorX: anchor[0], anchorY: anchor[1], targetX: target[0], targetY: target[1] });

  expect(viewers.map((viewer) => viewer.zoom)).toEqual([4, 8]);
  viewers.forEach((viewer, index) => {
    const point = [...worlds[index]];
    viewer.worldToView(point);
    expect(point[0]).toBeCloseTo(target[0]);
    expect(point[1]).toBeCloseTo(target[1]);
  });
  expect(viewers[0].left).not.toBe(viewers[1].left);
  expect(events).toHaveLength(1);
  expect(paper.requestRender).toHaveBeenCalledOnce();

  paper.zoomAt(8, ...target);
  expect(viewers.map((viewer) => viewer.zoom)).toEqual([8, 16]);
  viewers.forEach((viewer, index) => {
    const point = [...worlds[index]];
    viewer.worldToView(point);
    expect(point[0]).toBeCloseTo(target[0]);
    expect(point[1]).toBeCloseTo(target[1]);
  });
});

test.each([
  [100, 2, 200, 100, 4],
  [0.01, 2, 0.005, 0.01, 1],
  [2, 100, 4, 4, 100],
  [2, 0.01, 1, 1, 0.01],
])('linked zoom 独立 clamp：active=%s，other=%s，targetZoom=%s', (activeZoom, otherZoom, targetZoom, expectedActive, expectedOther) => {
  const paper = viewEditor([1, -2, activeZoom], [-3, 4, otherZoom]);
  const viewers = paper._layerManager.layers.map((layer) => layer.viewer);
  const anchor = [0.25, 0.5];
  const target = [0.4, 0.75];
  const worlds = viewers.map((viewer) => {
    const point = [...anchor];
    viewer.viewToWorld(point);
    return point;
  });

  paper.transformView({ zoom: targetZoom, anchorX: anchor[0], anchorY: anchor[1], targetX: target[0], targetY: target[1] });

  expect(viewers[0].zoom).toBeCloseTo(expectedActive);
  expect(viewers[1].zoom).toBeCloseTo(expectedOther);
  viewers.forEach((viewer, index) => {
    const point = [...worlds[index]];
    viewer.worldToView(point);
    expect(point[0]).toBeCloseTo(target[0]);
    expect(point[1]).toBeCloseTo(target[1]);
  });
});

test('单 Layer 在默认 linked 模式下仍按原有 view-space 操作', () => {
  const { paper } = editor(1);
  paper._layerManager.layers[0].viewer = new Viewer();
  paper.pan(0.2, -0.3);
  paper.zoomAt(2, 0, 0);
  expect(paper.getView().left).toBeCloseTo(-0.2);
  expect(paper.getView().top).toBeCloseTo(0.3);
  expect(paper.getView().zoom).toBe(2);
});

test.each([1, 2, 3])('N1Paper 保存并加载 %i 层时保留真实图层顺序', async (count) => {
  const paper = importEditor();
  const files = Array.from({ length: count }, (_, index) => layerFile(index + 1));
  const expectedIds = Array.from({ length: count }, (_, index) => `layer-${index}`);

  await paper.importPaperFile(encodePaperFile({ layers: paperLayers(files) }));
  const exported = paper.exportPaperFile();

  expect(decodePaperFile(exported).layers).toEqual(paperLayers(files).map((layer) => ({ ...layer, enabled: true })));
  await paper.importPaperFile(exported);
  expect(paper.layers.items.map((layer) => layer.id)).toEqual(expectedIds);
  expect(paper._layerManager.layers.map((layer) => layer.file)).toEqual(files);
});

test('N1Paper 删除非末尾当前图层时选择其后继层', async () => {
  const paper = importEditor();
  await paper.importPaperFile(encodePaperFile({ layers: paperLayers([layerFile(1), layerFile(2), layerFile(3)]) }));
  const [, middle] = paper._layerManager.layers;
  paper.layers.activate(layerById(paper, 'layer-1'));

  paper.layers.remove(layerById(paper, 'layer-1'));

  expect(middle.cleaned).toBe(true);
  expect(paper.layers.items.map((layer) => layer.id)).toEqual(['layer-0', 'layer-2']);
  expect(paper.layers.active.id).toBe('layer-2');
});

test('N1Paper 导入失败时保留原状态且不发送变化事件', async () => {
  const paper = importEditor([1, -1, 2], [2, -2, 3]);
  const originalLayers = paper._layerManager.layers;
  const events = [];
  paper.addEventListener('contentchange', (event) => events.push(event.type));
  paper.addEventListener('viewchange', (event) => events.push(event.type));
  runtime.layerImportErrorAt = 3;
  const createdBefore = runtime.createdLayers.length;

  paper._compositor.contentDirtyFrom = null;
  await expect(paper.importPaperFile(encodePaperFile({ layers: paperLayers([layerFile(3), layerFile(4), layerFile(5)]) })))
    .rejects.toThrow('candidate import failed');

  expect(paper._compositor.contentDirtyFrom).toBeNull();
  const candidates = runtime.createdLayers.slice(createdBefore);
  expect(candidates).toHaveLength(3);
  expect(candidates.every((layer) => layer.cleaned)).toBe(true);
  expect(paper._layerManager.layers).toEqual(originalLayers);
  expect(paper.getView()).toEqual({ left: 1, top: -1, zoom: 2 });
  expect(originalLayers.every((layer) => !layer.cleaned)).toBe(true);
  expect(events).toEqual([]);
});

test('N1Paper 通过 layers 门面管理稳定 ID 图层并公开只读顺序快照', () => {
  const paper = importEditor();
  const events = [];
  paper.addEventListener('contentchange', (event) => events.push(event));

  const id = paper.layers.add(1);
  const ids = paper.layers.items.map((layer) => layer.id);
  ids.pop();

  expect(paper.layers.items.length).toBe(3);
  expect(paper.layers.items.map((layer) => layer.id)).toEqual(['bottom', id.id, 'top']);
  expect(paper.layers.active.id).toBe('bottom');
  expect(paper.requestRender).toHaveBeenCalledOnce();
  expect(events).toEqual([{ type: 'contentchange', source: 'layeradd' }]);
});

test('layers.add 的新 Layer 继承当前活动 Layer 的 view，linked 变换后仍与其他 Layer 一致', () => {
  const paper = viewEditor([1, -2, 2], [-3, 4, 4]);
  paper.layers.activate(layerById(paper, 'top'));

  const added = paper.layers.add();
  const viewers = () => paper._layerManager.layers.map((layer) => ({
    left: layer.viewer.left, top: layer.viewer.top, zoom: layer.viewer.zoom,
  }));

  // 新 Layer 没有自己的内容，默认 (0, 0, 1) 会把同一 world radius 渲染成另一个 zoom。
  expect(viewers()).toEqual([
    { left: 1, top: -2, zoom: 2 },
    { left: -3, top: 4, zoom: 4 },
    { left: -3, top: 4, zoom: 4 },
  ]);

  paper.layers.activate(added);
  paper.zoomAt(8, 0.5, 0.5);
  const [zoom] = viewers().slice(1).map((viewer) => viewer.zoom);
  expect(viewers().slice(1).every((viewer) => viewer.zoom === zoom)).toBe(true);
  expect(paper.getView()).toEqual(viewers()[2]);
});

test('未 linked 时 layers.add 同样继承活动 Layer 的 view', () => {
  const paper = viewEditor([1, -2, 2], [-3, 4, 4]);
  paper.setViewLinked(false);
  paper.layers.activate(layerById(paper, 'bottom'));

  paper.layers.add();

  const addedViewer = paper._layerManager.layers.at(-1).viewer;
  expect({ left: addedViewer.left, top: addedViewer.top, zoom: addedViewer.zoom })
    .toEqual({ left: 1, top: -2, zoom: 2 });
  expect({ left: paper._layerManager.layers[1].viewer.left, top: paper._layerManager.layers[1].viewer.top }).toEqual({ left: -3, top: 4 });
});

test('duplicate 默认在源之后插入完整 LAYER 快照、继承 enabled、激活独立副本', async () => {
  const paper = importEditor();
  const file = encodeLayerFile({
    view: { left: 3, top: -4, zoom: 2 },
    timeline: { pos: 1, end: 2 },
    brush: { version: 2, baseWidth: 0.02 },
    brushMaterial: { type: 'wgsl', version: 4, shaderApiVersion: SHADER_API_VERSION, shaderSource: '@fragment fn n1_fragment_main() -> @location(0) vec4f { return vec4f(1.0); }', parameterValues: {} },
    pointsData: new Uint8Array(12),
    strokesData: new Uint8Array(16),
  });
  await paper.importPaperFile(encodePaperFile({ layers: [
    { id: 'bottom', file: layerFile(0) }, { id: 'top', file },
  ] }));
  const source = paper.layers.items[1];
  source.setEnabled(false);
  const originalRuntime = paper._layerManager.layers[1];
  const sourceBrush = originalRuntime.getBrush();
  sourceBrush.baseWidth = 0.02;
  paper._compositor.contentDirtyFrom = null;
  paper.requestRender.mockClear();
  const events = [];
  paper.addEventListener('contentchange', (event) => events.push(event));
  paper.addEventListener('viewchange', (event) => events.push(event));

  const pending = paper.layers.duplicate(source);
  expect(pending).toBeInstanceOf(Promise);
  const copy = await pending;
  const copiedRuntime = paper._layerManager.layers[2];
  expect(paper.layers.items).toEqual([paper.layers.items[0], source, copy]);
  expect(paper.layers.active).toBe(copy);
  expect(copy.id).not.toBe(source.id);
  expect(copy.enabled).toBe(false);
  expect(copiedRuntime).not.toBe(originalRuntime);
  expect(copiedRuntime.persistTex).not.toBe(originalRuntime.persistTex);
  expect(copiedRuntime.viewer).not.toBe(originalRuntime.viewer);
  expect(decodeLayerFile(copiedRuntime.file)).toEqual(decodeLayerFile(originalRuntime.exportLayerFile()));
  expect(decodeLayerFile(copiedRuntime.file).brush).toEqual({ version: 2, baseWidth: 0.02 });
  expect(originalRuntime.getBrush()).toBe(sourceBrush);
  expect(sourceBrush).toMatchObject({ baseWidth: 0.02 });
  expect(originalRuntime.cleaned).toBe(false);
  expect(paper._compositor.contentDirtyFrom).toBe(0);
  expect(paper.requestRender).toHaveBeenCalledOnce();
  expect(events).toEqual([
    { type: 'contentchange', source: 'layerduplicate' },
    { type: 'viewchange', source: 'layeractive' },
  ]);
  expect(decodePaperFile(paper.exportPaperFile()).layers.map(({ enabled }) => enabled)).toEqual([true, false, false]);
});

test('duplicate 显式 index 与 add 一致，重排期间默认插入位置跟随源 Layer', async () => {
  const paper = importEditor();
  await paper.importPaperFile(encodePaperFile({ layers: [
    { id: 'bottom', file: layerFile(0) }, { id: 'top', file: layerFile(1) },
  ] }));
  const [bottom, top] = paper.layers.items;
  const first = await paper.layers.duplicate(top, 0);
  expect(paper.layers.items.map(({ id }) => id)).toEqual([first.id, bottom.id, top.id]);
  const last = await paper.layers.duplicate(bottom, 3);
  expect(paper.layers.items.at(-1)).toBe(last);
  expect(paper.layers.active).toBe(last);
  expect(paper._compositor.contentDirtyFrom).toBe(0);

  let release;
  runtime.layerImportGate = new Promise((resolve) => { release = resolve; });
  const pending = paper.layers.duplicate(bottom);
  await Promise.resolve();
  paper.layers.move(bottom, paper.layers.items.length - 1);
  release();
  const copy = await pending;
  expect(paper.layers.items.at(-1)).toBe(copy);
  expect(paper.layers.items.at(-2)).toBe(bottom);
  expect(paper.layers.active).toBe(copy);
});

test('duplicate 的显式 index 按提交时层数重新校验，但可跟随无冲突的集合变化', async () => {
  const paper = importEditor();
  await paper.importPaperFile(encodePaperFile({ layers: [
    { id: 'bottom', file: layerFile(0) }, { id: 'top', file: layerFile(1) },
  ] }));
  const [bottom, top] = paper.layers.items;
  let release;
  runtime.layerImportGate = new Promise((resolve) => { release = resolve; });
  const pending = paper.layers.duplicate(top, 2);
  await Promise.resolve();
  const added = paper.layers.add(0);
  release();
  const copy = await pending;
  expect(paper.layers.items).toEqual([added, bottom, copy, top]);

  let releaseNext;
  runtime.layerImportGate = new Promise((resolve) => { releaseNext = resolve; });
  const next = paper.layers.duplicate(top, 4);
  await Promise.resolve();
  paper.layers.remove(added);
  releaseNext();
  const before = paper.layers.items;
  await expect(next).rejects.toThrow(/Invalid layer index/);
  expect(paper.layers.items).toEqual(before);
});

test('duplicate 等待导入时保持调用瞬间的 enabled 快照', async () => {
  const paper = importEditor();
  await paper.importPaperFile(encodePaperFile({ layers: [{ id: 'source', file: layerFile(0) }] }));
  const source = paper.layers.active;
  source.setEnabled(false);
  let release;
  runtime.layerImportGate = new Promise((resolve) => { release = resolve; });
  const pending = paper.layers.duplicate(source);
  await Promise.resolve();
  source.setEnabled(true);
  release();
  const copy = await pending;
  expect(source.enabled).toBe(true);
  expect(copy.enabled).toBe(false);
});

test('duplicate 保留导入的动画与 shader fallback 行为，只在提交后调度 enabled 动画', async () => {
  const paper = importEditor();
  runtime.fallbackLayerImportCalls = [runtime.layerImportCalls + 1];
  runtime.animationLayerImportCalls = [runtime.layerImportCalls + 1];
  await paper.importPaperFile(encodePaperFile({ layers: [{ id: 'source', file: layerFile(0) }] }));
  const source = paper.layers.active;
  expect(source.getBrushMaterial().isUsingFallbackPipeline()).toBe(true);
  expect(paper._compositor.animatedLayerCount).toBe(1);
  const scheduler = vi.spyOn(paper._renderScheduler, 'createContinuousSource').mockReturnValue(fakeContinuousSource());
  paper.animation.setFrameRate(30);
  expect(scheduler).toHaveBeenCalledOnce();
  runtime.fallbackLayerImportCalls.push(runtime.layerImportCalls + 1);
  runtime.animationLayerImportCalls.push(runtime.layerImportCalls + 1);
  let release;
  runtime.layerImportGate = new Promise((resolve) => { release = resolve; });
  const pending = paper.layers.duplicate(source);
  await Promise.resolve();
  expect(paper._compositor.animatedLayerCount).toBe(1);
  expect(scheduler).toHaveBeenCalledOnce();
  release();
  const copy = await pending;
  expect(copy.getBrushMaterial().isUsingFallbackPipeline()).toBe(true);
  expect(paper._compositor.animatedLayerCount).toBe(2);
  expect(scheduler).toHaveBeenCalledOnce();
  copy.setEnabled(false);
  expect(paper._compositor.animatedLayerCount).toBe(1);
});

test('duplicate 拒绝 invalid/foreign/stale handle、index 和活动笔画', async () => {
  const unready = new N1Paper({ canvas: {}, wasmUrl: '/n1paper-core.wasm' });
  await expect(unready.layers.duplicate(null)).rejects.toThrow(/not been initialized/);
  const paper = importEditor();
  await paper.importPaperFile(encodePaperFile({ layers: [{ id: 'source', file: layerFile(0) }] }));
  const source = paper.layers.active;
  const foreign = importEditor().layers.active;
  for (const handle of [foreign, {}, null]) {
    await expect(paper.layers.duplicate(handle)).rejects.toThrow(/Layer/);
  }
  for (const index of [-1, 2, NaN, Infinity, 0.5, null, '1']) {
    await expect(paper.layers.duplicate(source, index)).rejects.toThrow(/Invalid layer index/);
  }
  paper.beginStroke({ x: 0, y: 0, radius: 0.005 }, 'erase');
  await expect(paper.layers.duplicate(source)).rejects.toThrow(/stroke is active/);
  paper.cancelStroke();
  paper.layers.add();
  paper.layers.remove(source);
  await expect(paper.layers.duplicate(source)).rejects.toThrow(/no longer valid/);
});

test('duplicate 候选创建与导入失败不影响原 handles、dirty、事件和调度', async () => {
  const paper = importEditor();
  await paper.importPaperFile(encodePaperFile({ layers: [{ id: 'source', file: layerFile(0) }] }));
  const source = paper.layers.active;
  const originalRuntime = paper._layerManager.activeLayer;
  paper._compositor.contentDirtyFrom = null;
  paper.requestRender.mockClear();
  const events = [];
  paper.addEventListener('contentchange', (event) => events.push(event));
  paper.addEventListener('viewchange', (event) => events.push(event));
  runtime.layerCreateErrorAt = runtime.createdLayers.length + 1;
  await expect(paper.layers.duplicate(source)).rejects.toThrow('candidate creation failed');
  runtime.layerCreateErrorAt = null;
  runtime.layerImportErrorAt = runtime.layerImportCalls + 1;
  const createdBefore = runtime.createdLayers.length;
  await expect(paper.layers.duplicate(source)).rejects.toThrow('candidate import failed');
  expect(runtime.createdLayers[createdBefore].cleaned).toBe(true);
  expect(paper.layers.items).toEqual([source]);
  expect(paper.layers.active).toBe(source);
  expect(paper._layerManager.activeLayer).toBe(originalRuntime);
  expect(originalRuntime.cleaned).toBe(false);
  expect(paper._compositor.contentDirtyFrom).toBeNull();
  expect(paper.requestRender).not.toHaveBeenCalled();
  expect(paper._renderScheduler.hasPendingFrame).toBe(false);
  expect(events).toEqual([]);
});

test('duplicate 等待期间进入活动笔画时拒绝提交并释放候选', async () => {
  const paper = importEditor();
  await paper.importPaperFile(encodePaperFile({ layers: [{ id: 'source', file: layerFile(0) }] }));
  const source = paper.layers.active;
  let release;
  runtime.layerImportGate = new Promise((resolve) => { release = resolve; });
  const createdBefore = runtime.createdLayers.length;
  const pending = paper.layers.duplicate(source);
  await Promise.resolve();
  paper.beginStroke({ x: 0, y: 0, radius: 0.005 }, 'erase');
  release();
  await expect(pending).rejects.toThrow(/stroke is active/);
  paper.cancelStroke();
  expect(runtime.createdLayers[createdBefore].cleaned).toBe(true);
  expect(paper.layers.items).toEqual([source]);
});

test('duplicate 受控插入拒绝候选时清除暂存 handle 并释放候选', async () => {
  const paper = importEditor();
  await paper.importPaperFile(encodePaperFile({ layers: [{ id: 'source', file: layerFile(0) }] }));
  const source = paper.layers.active;
  const statesBefore = paper._paperLayerStates.size;
  const createdBefore = runtime.createdLayers.length;
  paper._compositor.contentDirtyFrom = null;
  paper.requestRender.mockClear();
  const events = [];
  paper.addEventListener('contentchange', (event) => events.push(event));
  vi.spyOn(paper._layerManager, 'insert').mockImplementationOnce(() => { throw new Error('insert failed'); });

  await expect(paper.layers.duplicate(source)).rejects.toThrow('insert failed');
  expect(runtime.createdLayers[createdBefore].cleaned).toBe(true);
  expect(paper._paperLayerStates.size).toBe(statesBefore);
  expect(paper.layers.items).toEqual([source]);
  expect(paper.layers.active).toBe(source);
  expect(paper._compositor.contentDirtyFrom).toBeNull();
  expect(paper.requestRender).not.toHaveBeenCalled();
  expect(events).toEqual([]);
});

test('duplicate 等待期间源移除、Paper 替换或销毁时拒绝且释放候选', async () => {
  for (const change of ['remove', 'newPaper', 'importPaperFile', 'destroy']) {
    const paper = importEditor();
    await paper.importPaperFile(encodePaperFile({ layers: [
      { id: 'source', file: layerFile(0) }, { id: 'other', file: layerFile(1) },
    ] }));
    const source = paper.layers.items[0];
    const other = paper.layers.items[1];
    const events = [];
    paper.addEventListener('contentchange', (event) => events.push(event));
    paper.addEventListener('viewchange', (event) => events.push(event));
    let release;
    runtime.layerImportGate = new Promise((resolve) => { release = resolve; });
    const createdBefore = runtime.createdLayers.length;
    const pending = paper.layers.duplicate(source);
    await Promise.resolve();
    const candidate = runtime.createdLayers[createdBefore];
    runtime.layerImportGate = null;
    if (change === 'remove') paper.layers.remove(source);
    if (change === 'newPaper') paper.newPaper();
    if (change === 'importPaperFile') await paper.importPaperFile(encodePaperFile({ layers: [
      { id: 'source', file: layerFile(3) }, { id: 'other', file: layerFile(4) },
    ] }));
    if (change === 'destroy') paper.destroy();
    const previousHandles = change === 'destroy' ? [] : paper.layers.items;
    const previousEvents = [...events];
    release();
    await expect(pending).rejects.toThrow();
    expect(candidate.cleaned).toBe(true);
    if (change !== 'destroy') {
      expect(paper.layers.items).toEqual(previousHandles);
      expect(events).toEqual(previousEvents);
      if (change === 'remove') expect(paper.layers.items).toEqual([other]);
    }
  }
});

test('duplicate 的导出沿用 commitInteraction 语义；导出失败不制造成功事件', async () => {
  const paper = importEditor();
  await paper.importPaperFile(encodePaperFile({ layers: [{ id: 'source', file: layerFile(0) }] }));
  const source = paper.layers.active;
  const original = paper._layerManager.activeLayer;
  const exportFile = original.exportLayerFile.bind(original);
  const commit = vi.fn();
  original.exportLayerFile = () => { commit(); return exportFile(); };
  await paper.layers.duplicate(source);
  expect(commit).toHaveBeenCalledOnce();
  const events = [];
  paper.addEventListener('contentchange', (event) => events.push(event));
  original.exportLayerFile = () => { commit(); throw new Error('export failed after commit'); };
  const previous = paper.layers.items;
  await expect(paper.layers.duplicate(source)).rejects.toThrow('export failed after commit');
  expect(commit).toHaveBeenCalledTimes(2);
  expect(paper.layers.items).toEqual(previous);
  expect(events).toEqual([]);
});

test('N1Paper 删除当前图层时释放资源、回退并通知视图变化', () => {
  const paper = importEditor();
  const [bottom, top] = paper._layerManager.layers;
  const events = [];
  paper.layers.activate(layerById(paper, 'top'));
  paper.addEventListener('contentchange', (event) => events.push(event));
  paper.addEventListener('viewchange', (event) => events.push(event));
  paper.requestRender.mockClear();

  paper.layers.remove(layerById(paper, 'top'));

  expect(paper.layers.items.map((layer) => layer.id)).toEqual(['bottom']);
  expect(paper.layers.active.id).toBe('bottom');
  expect(top.cleaned).toBe(true);
  expect(bottom.cleaned).toBe(false);
  expect(paper.requestRender).toHaveBeenCalledOnce();
  expect(events).toEqual([
    { type: 'contentchange', source: 'layerremove' },
    { type: 'viewchange', source: 'layerremove' },
  ]);
  expect(() => paper.layers.remove(layerById(paper, 'bottom'))).toThrow(/at least one/);
});

test('N1Paper 重排不重建图层，且笔画进行中拒绝生命周期变更', () => {
  const { paper } = editor();
  const layers = paper._layerManager.layers;
  const events = [];
  paper.addEventListener('contentchange', (event) => events.push(event));

  expect(paper.layers.move(layerById(paper, 'second'), 0)).toBe(true);
  expect(paper._layerManager.layers).toEqual([layers[1], layers[0]]);
  expect(paper.layers.move(layerById(paper, 'second'), 0)).toBe(false);
  expect(events).toEqual([{ type: 'contentchange', source: 'layerreorder' }]);

  paper.beginStroke({ x: 0, y: 0, radius: 0.005 });
  expect(() => paper.layers.add()).toThrow(/stroke is active/);
  expect(() => paper.layers.remove(layerById(paper, 'first'))).toThrow(/stroke is active/);
  expect(() => paper.layers.move(layerById(paper, 'first'), 0)).toThrow(/stroke is active/);
  paper.cancelStroke();
});

test('PaperLayer Material change emits a Paper change and selects a dirty Layer rebuild', () => {
  const paper = importEditor();
  const activeLayer = paper.layers.active;
  const events = [];
  paper.addEventListener('contentchange', (event) => events.push(event));
  paper.renderer = {
    canvas: paper.canvas,
    beginFrame: vi.fn(),
    getBaseTexture: vi.fn(() => ({})),
    clearCanvasTransparent: vi.fn(),
    endFrame: vi.fn(),
  };
  const runtimeLayer = paper._layerManager.activeLayer;
  activeLayer.getBrushMaterial().setShaderSource('material shader');
  expect(paper.requestRender).toHaveBeenCalledOnce();
  expect(events).toEqual([{ type: 'contentchange', source: 'material' }]);

  paper._renderOnce(0, RenderFrameReason.Ordinary);
  expect(runtimeLayer.fullRebuildCalls).toEqual(['full']);
  expect(paper._compositor.contentDirtyFrom).toBeNull();

  // Animation dirty is updated when the committed Material animation state changes.
  runtimeLayer.animationEnabled = true;
  paper._syncDynamicLayerState();
  paper._renderOnce(0, RenderFrameReason.Continuous);
  expect(runtimeLayer.fullRebuildCalls).toEqual(['full', 'full']);

  activeLayer.getBrushMaterial().setShaderSource('next material shader');
  runtimeLayer.fullRebuildSucceeds = false;
  paper._renderOnce(0, RenderFrameReason.Ordinary);
  expect(paper._compositor.contentDirtyFrom).toBe(0);
  runtimeLayer.fullRebuildSucceeds = true;
  paper._renderOnce(0, RenderFrameReason.Ordinary);
  expect(paper._compositor.contentDirtyFrom).toBeNull();
});

test('禁用 Layer 的 Material 编辑仍重建其后的可见 Layer', async () => {
  const paper = importEditor();
  await paper.importPaperFile(encodePaperFile({ layers: [
    { id: 'bottom', file: layerFile(0) },
    { id: 'middle', file: layerFile(1) },
    { id: 'top', file: layerFile(2) },
  ] }));
  const middleHandle = paper.layers.items[1];
  const [bottom, middle, top] = paper._layerManager.layers;
  paper.renderer = {
    canvas: paper.canvas,
    beginFrame: vi.fn(),
    getBaseTexture: vi.fn(() => ({})),
    clearCanvasTransparent: vi.fn(),
    endFrame: vi.fn(),
  };
  paper._renderOnce(0, RenderFrameReason.Ordinary);
  middleHandle.setEnabled(false);
  paper._renderOnce(1, RenderFrameReason.Ordinary);
  const previousTopCalls = top.fullRebuildCalls.length;
  middleHandle.getBrushMaterial().setShaderSource('middle material shader');

  expect(paper._compositor.contentDirtyFrom).toBe(1);
  paper._renderOnce(2, RenderFrameReason.Ordinary);
  expect(bottom.fullRebuildCalls).toHaveLength(1);
  expect(middle.fullRebuildCalls).toHaveLength(1);
  expect(top.fullRebuildCalls).toHaveLength(previousTopCalls + 1);
  expect(top.fullRebuildInputs.at(-1)[0]).toBe(bottom.persistTex);
});

test('Material 改变按当前位置失效，关闭动画不留下持续 dirty', () => {
  const paper = importEditor();
  const [, top] = paper._layerManager.layers;
  paper._compositor.contentDirtyFrom = null;
  paper.layers.items[1].getBrushMaterial().setShaderSource('material change');
  expect(paper._compositor.contentDirtyFrom).toBe(1);
  paper._compositor.contentDirtyFrom = null;
  top.animationEnabled = true;
  top.onMaterialChange();
  expect(paper._compositor.contentDirtyFrom).toBe(1);
  expect(paper._compositor.animationDirtyFrom).toBe(1);
  paper.layers.move(paper.layers.items[1], 0);
  expect(paper._compositor.animationDirtyFrom).toBe(0);
  paper._compositor.contentDirtyFrom = null;
  top.animationEnabled = false;
  top.onMaterialChange();
  expect(paper._compositor.contentDirtyFrom).toBe(0);
  expect(paper._compositor.animationDirtyFrom).toBeNull();
});

test('笔画及擦除、timeline 操作只使活动 Layer 的后缀失效', () => {
  const { paper } = editor(3);
  paper._compositor.contentDirtyFrom = null;
  paper.layers.activate(paper.layers.items[2]);
  expect(paper._compositor.contentDirtyFrom).toBe(0);
  paper._compositor.contentDirtyFrom = null;
  paper.beginStroke({ x: 0, y: 0, radius: 0.005 });
  expect(paper._compositor.contentDirtyFrom).toBe(2);
  paper._compositor.contentDirtyFrom = null;
  paper.cancelStroke();
  expect(paper._compositor.contentDirtyFrom).toBe(2);

  paper._compositor.contentDirtyFrom = null;
  paper.beginStroke({ x: 0, y: 0, radius: 0.005 }, 'erase');
  expect(paper._compositor.contentDirtyFrom).toBeNull();
  paper.addStrokePoint({ x: 0.1, y: 0.1, radius: 0.005 });
  expect(paper._compositor.contentDirtyFrom).toBeNull();
  paper.cancelStroke();
  expect(paper._compositor.contentDirtyFrom).toBeNull();
  const layer = paper._layerManager.activeLayer;
  layer.eraserChanged = true;
  layer.eraseEndChanged = false;
  paper.beginStroke({ x: 0, y: 0, radius: 0.005 }, 'erase');
  expect(paper._compositor.contentDirtyFrom).toBe(2);
  paper._compositor.contentDirtyFrom = null;
  paper.endStroke();
  expect(paper._compositor.contentDirtyFrom).toBeNull();

  layer.eraserChanged = false;
  layer.eraseEndChanged = true;
  paper.beginStroke({ x: 0, y: 0, radius: 0.005 }, 'erase');
  expect(paper._compositor.contentDirtyFrom).toBeNull();
  paper.endStroke();
  expect(paper._compositor.contentDirtyFrom).toBe(2);
});

test('输入只为画笔预览和有效擦除请求渲染', () => {
  const { paper } = editor();
  const layer = paper._layerManager.activeLayer;
  paper.requestRender = vi.fn();
  paper._compositor.contentDirtyFrom = null;

  paper.beginStroke({ x: 0, y: 0, radius: 0.005 });
  expect(paper.requestRender).toHaveBeenCalledTimes(1);
  paper.addStrokePoint({ x: 0.1, y: 0.1, radius: 0.005 });
  expect(paper.requestRender).toHaveBeenCalledTimes(2);
  paper.cancelStroke();
  paper.requestRender.mockClear();
  paper._compositor.contentDirtyFrom = null;

  paper.beginStroke({ x: 0, y: 0, radius: 0.005 }, 'erase');
  paper.addStrokePoint({ x: 0.1, y: 0.1, radius: 0.005 });
  expect(paper.requestRender).not.toHaveBeenCalled();
  expect(paper._compositor.contentDirtyFrom).toBeNull();
  paper.endStroke();
  paper.requestRender.mockClear();

  layer.eraserChanged = true;
  paper.beginStroke({ x: 0, y: 0, radius: 0.005 }, 'erase');
  expect(paper.requestRender).toHaveBeenCalledOnce();
  expect(paper._compositor.contentDirtyFrom).toBe(0);
  paper.endStroke();
});

test('canUndo / canRedo 查询活动层已提交历史，不受进行中的笔画影响', () => {
  const { paper } = editor(2);
  const [first, second] = paper._layerManager.entries.map(({ layer }) => layer);
  Object.assign(first, { canUndo: true, canRedo: false });
  Object.assign(second, { canUndo: false, canRedo: true });
  expect(paper.canUndo).toBe(true);
  expect(paper.canRedo).toBe(false);
  paper.beginStroke({ x: 0, y: 0, radius: 0.005 });
  expect(paper.canUndo).toBe(true);
  expect(paper.canRedo).toBe(false);
  paper.cancelStroke();
  paper.layers.activate(paper.layers.items[1]);
  expect(paper.canUndo).toBe(false);
  expect(paper.canRedo).toBe(true);
  second.canUndo = true;
  second.canRedo = false;
  expect(paper.canUndo).toBe(true);
  expect(paper.canRedo).toBe(false);
});

test('timeline 的 undo / redo / clear 仅在有效变化时失效活动层', () => {
  const { paper } = editor(3);
  paper.layers.activate(paper.layers.items[2]);
  const active = paper.layers.active;
  const layer = paper._layerManager.activeLayer;
  layer.undo = vi.fn(() => false);
  layer.redo = vi.fn(() => true);
  layer.clear = vi.fn(() => true);
  paper._compositor.contentDirtyFrom = null;
  expect(paper.undo()).toBe(false);
  expect(paper._compositor.contentDirtyFrom).toBeNull();
  expect(paper.redo()).toBe(true);
  expect(paper._compositor.contentDirtyFrom).toBe(2);
  paper._compositor.contentDirtyFrom = null;
  expect(active.clear()).toBe(true);
  expect(paper._compositor.contentDirtyFrom).toBe(2);
});

test('PaperLayer.clear 清空非活动 Layer，不切换激活层并按目标层失效', () => {
  const { paper } = editor(3);
  const [first, second, third] = paper.layers.items;
  paper.layers.activate(third);
  const runtimes = paper._layerManager.layers;
  runtimes.forEach((layer) => { layer.clear = vi.fn(() => false); });
  runtimes[0].clear.mockReturnValue(true);
  const events = [];
  paper.addEventListener('contentchange', (event) => events.push(event.source));
  paper.requestRender = vi.fn();
  paper._compositor.contentDirtyFrom = null;

  expect(first.clear()).toBe(true);
  expect(runtimes[0].clear).toHaveBeenCalledOnce();
  expect(runtimes[1].clear).not.toHaveBeenCalled();
  expect(runtimes[2].clear).not.toHaveBeenCalled();
  expect(paper.layers.active).toBe(third);
  expect(paper._layerManager.activeId).toBe('third');
  expect(paper._compositor.contentDirtyFrom).toBe(0);
  expect(events).toEqual(['clear']);
  expect(paper.requestRender).toHaveBeenCalledOnce();

  // 激活层句柄只按自身位置失效，与是否激活无关。
  paper._compositor.contentDirtyFrom = null;
  runtimes[2].clear.mockReturnValue(true);
  expect(third.clear()).toBe(true);
  expect(runtimes[2].clear).toHaveBeenCalledOnce();
  expect(paper._compositor.contentDirtyFrom).toBe(2);
  expect(events).toEqual(['clear', 'clear']);
  expect(paper.layers.active).toBe(third);
});

test('PaperLayer.clear 可清空 disabled 的非活动 Layer，不改变其 enabled 状态与激活层', () => {
  const { paper } = editor(2);
  const [first, second] = paper.layers.items;
  paper.layers.activate(second);
  first.setEnabled(false);
  expect(first.enabled).toBe(false);
  const [firstRuntime, secondRuntime] = paper._layerManager.layers;
  firstRuntime.clear = vi.fn(() => true);
  secondRuntime.clear = vi.fn(() => true);
  const events = [];
  paper.addEventListener('contentchange', (event) => events.push(event.source));
  paper._compositor.contentDirtyFrom = null;

  expect(first.clear()).toBe(true);
  expect(firstRuntime.clear).toHaveBeenCalledOnce();
  expect(secondRuntime.clear).not.toHaveBeenCalled();
  expect(first.enabled).toBe(false);
  expect(paper.layers.active).toBe(second);
  expect(paper._layerManager.activeId).toBe('second');
  expect(paper._compositor.contentDirtyFrom).toBe(0);
  expect(events).toEqual(['clear']);
});

test('PaperLayer.clear 无变化时返回 false，不失效也不通知', () => {
  const { paper } = editor(2);
  const [first] = paper.layers.items;
  // 清空入口只在 Layer 句柄上，Paper 不再暴露集合级 clearLayer。
  expect('clearLayer' in paper).toBe(false);
  expect(typeof first.clear).toBe('function');
  const runtimes = paper._layerManager.layers;
  runtimes.forEach((layer) => { layer.clear = vi.fn(() => false); });
  const events = [];
  paper.addEventListener('contentchange', (event) => events.push(event.source));
  paper._compositor.contentDirtyFrom = null;

  expect(first.clear()).toBe(false);
  expect(first.clear()).toBe(false);
  expect(runtimes[0].clear).toHaveBeenCalledTimes(2);
  expect(runtimes[1].clear).not.toHaveBeenCalled();
  expect(paper._compositor.contentDirtyFrom).toBeNull();
  expect(events).toEqual([]);
  expect(paper.layers.active).toBe(first);
});

test('PaperLayer.clear 拒绝 stale 句柄与笔画期间请求，foreign 句柄只作用于自己的 Paper', () => {
  const paper = importEditor();
  const foreignPaper = importEditor();
  const foreign = foreignPaper.layers.items[0];
  const [bottom, top] = paper.layers.items;
  const runtimes = paper._layerManager.layers;
  runtimes.forEach((layer) => { layer.clear = vi.fn(() => true); });
  const foreignRuntime = foreignPaper._layerManager.layers[0];
  foreignRuntime.clear = vi.fn(() => true);
  const events = [];
  paper.addEventListener('contentchange', (event) => events.push(event.source));
  const foreignEvents = [];
  foreignPaper.addEventListener('contentchange', (event) => foreignEvents.push(event.source));
  paper._compositor.contentDirtyFrom = null;
  foreignPaper._compositor.contentDirtyFrom = null;

  // 句柄绑定所属 Paper 与运行时，不会跨 Paper 操作。
  expect(foreign.clear()).toBe(true);
  expect(foreignRuntime.clear).toHaveBeenCalledOnce();
  expect(foreignPaper._compositor.contentDirtyFrom).toBe(0);
  expect(foreignEvents).toEqual(['clear']);
  expect(runtimes.every((layer) => layer.clear.mock.calls.length === 0)).toBe(true);
  expect(paper._compositor.contentDirtyFrom).toBeNull();
  expect(events).toEqual([]);
  expect(paper.layers.items).toEqual([bottom, top]);

  paper.beginStroke({ x: 0.5, y: 0.5, radius: 0.005 });
  expect(() => top.clear()).toThrow(/stroke is active/);
  paper.cancelStroke();

  paper.layers.remove(bottom);
  // 移除自身会通知并失效，这里只看被拒绝的清空请求是否产生副作用。
  paper._compositor.contentDirtyFrom = null;
  events.length = 0;
  expect(() => bottom.clear()).toThrow(/no longer valid/);

  expect(runtimes.every((layer) => layer.clear.mock.calls.length === 0)).toBe(true);
  expect(paper._compositor.contentDirtyFrom).toBeNull();
  expect(events).toEqual([]);
  expect(paper.layers.items).toEqual([top]);
  expect(paper.layers.active).toBe(top);

  // destroy 通过句柄的失效状态拦住清空，不需要先读 paper.layers.active。
  const doomedPaper = importEditor();
  const doomed = doomedPaper.layers.items[0];
  doomedPaper.destroy();
  expect(() => doomed.clear()).toThrow(/no longer valid/);
});

test('linked / unlinked Viewer 改变按最早受影响 Layer 失效，空操作不失效', () => {
  const paper = viewEditor();
  paper._compositor.contentDirtyFrom = null;
  paper.setViewLinked(false);
  paper.layers.activate(paper.layers.items[1]);
  expect(paper._compositor.contentDirtyFrom).toBe(0);
  paper._compositor.contentDirtyFrom = null;
  paper.pan(0.1, 0);
  expect(paper._compositor.contentDirtyFrom).toBe(1);
  paper._compositor.contentDirtyFrom = null;
  paper.pan(0, 0);
  expect(paper._compositor.contentDirtyFrom).toBeNull();
  paper.setViewLinked(true);
  paper.pan(0.1, 0);
  expect(paper._compositor.contentDirtyFrom).toBe(0);
});

test('resize 与成功 load 从零失效，load 动画仅扫描提交后的 Layer', async () => {
  const paper = importEditor();
  paper.renderer.resize = vi.fn();
  paper._compositor.contentDirtyFrom = null;
  paper._compositor.resizeDirtyFrom = null;
  paper.resize(8, 8);
  // resize 只从零重渲染颜色后缀，不算普通 content-dirty；固定长度持久缓冲因此保留。
  expect(paper._compositor.resizeDirtyFrom).toBe(0);
  expect(paper._compositor.contentDirtyFrom).toBeNull();
  paper._compositor.contentDirtyFrom = null;
  paper._compositor.resizeDirtyFrom = null;
  runtime.animationLayerImportCalls = [2];
  await paper.importPaperFile(encodePaperFile({ layers: [
    { id: 'bottom', file: layerFile(0) }, { id: 'top', file: layerFile(1) },
  ] }));
  expect(paper._compositor.contentDirtyFrom).toBe(0);
  expect(paper._compositor.animationDirtyFrom).toBe(1);
});

test('N1Paper PaperLayer 保持移动和激活身份，拒绝 foreign 与 stale 对象', () => {
  const paper = importEditor();
  const [bottom, top] = paper.layers.items;
  expect(paper.layers.active).toBe(bottom);
  expect(paper.layers.move(top, 0)).toBe(true);
  expect(paper.layers.items).toEqual([top, bottom]);
  paper.layers.activate(top);
  expect(paper.layers.active).toBe(top);

  const foreign = importEditor().layers.items[0];
  expect(() => paper.layers.activate(foreign)).toThrow(/belong/);
  expect(() => paper.layers.activate({ id: top.id })).toThrow(/current PaperLayer/);
  paper.layers.remove(bottom);
  expect(() => bottom.id).toThrow(/no longer valid/);
  expect(() => paper.layers.activate(bottom)).toThrow(/no longer valid/);
});

test('N1Paper newPaper creates fresh Layer IDs and replaces runtime Layers', () => {
  const paper = importEditor();
  paper._compositor.contentDirtyFrom = null;
  const oldHandles = paper.layers.items;
  const oldRuntimeLayers = paper._layerManager.layers;
  const renderer = paper.renderer;
  const wasmModule = paper.wasmModule;

  paper.newPaper();

  expect(paper._compositor.contentDirtyFrom).toBe(0);
  expect(paper.renderer).toBe(renderer);
  expect(paper.wasmModule).toBe(wasmModule);

  const firstNewHandles = paper.layers.items;
  const firstNewIds = firstNewHandles.map((layer) => layer.id);
  expect(firstNewIds).toHaveLength(1);
  expect(firstNewIds).not.toContain('bottom');
  expect(firstNewIds).not.toContain('top');
  expect(oldRuntimeLayers.every((layer) => layer.cleaned)).toBe(true);
  oldHandles.forEach((layer) => expect(() => layer.id).toThrow(/no longer valid/));

  paper.newPaper();

  const secondNewIds = paper.layers.items.map((layer) => layer.id);
  expect(secondNewIds).not.toEqual(firstNewIds);
  firstNewHandles.forEach((layer) => expect(() => layer.id).toThrow(/no longer valid/));
});

test('N1Paper PaperLayer handles are invalidated only by successful replacement or destroy', async () => {
  const paper = importEditor();
  const old = paper.layers.items[0];
  runtime.layerImportErrorAt = 1;
  await expect(paper.importPaperFile(encodePaperFile({ layers: [{ id: 'bottom', file: layerFile(0) }] }))).rejects.toThrow(/candidate import failed/);
  expect(paper.layers.items[0]).toBe(old);

  runtime.layerImportErrorAt = null;
  await paper.importPaperFile(encodePaperFile({ layers: [
    { id: 'bottom', file: layerFile(0) }, { id: 'top', file: layerFile(1) },
  ] }));
  expect(() => old.id).toThrow(/no longer valid/);
  expect(paper.layers.items[0].id).toBe('bottom');
  const current = paper.layers.items[0];
  paper.destroy();
  expect(() => current.id).toThrow(/no longer valid/);
});

test('N1Paper Layer collection reads require a ready, non-destroyed Paper', () => {
  const paper = new N1Paper({ canvas: {}, wasmUrl: '/n1paper-core.wasm' });
  expect(() => paper.layers.items).toThrow('N1Paper has not been initialized');
  expect(() => paper.layers.active).toThrow('N1Paper has not been initialized');
  const ready = importEditor();
  ready.destroy();
  expect(() => ready.layers.items).toThrow('N1Paper has been destroyed');
  expect(() => ready.layers.active).toThrow('N1Paper has been destroyed');
});

test('updateActiveStrokeRange rejects non-draw gestures and invalid arguments before forwarding', () => {
  const { paper, calls } = editor();
  const sample = { x: 0.1, y: -0.2, radius: 0.01 };
  expect(() => paper.updateActiveStrokeRange(0, [sample])).toThrow(/active draw/);
  paper.beginStroke(sample, 'erase');
  expect(() => paper.updateActiveStrokeRange(0, [sample])).toThrow(/active draw/);
  paper.cancelStroke();
  paper.beginStroke(sample);
  calls.length = 0;
  paper.requestRender = vi.fn();
  paper._compositor.contentDirtyFrom = null;
  const changes = vi.fn();
  paper.addEventListener('contentchange', changes);
  for (const start of [-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    expect(() => paper.updateActiveStrokeRange(start, [sample])).toThrow();
  }
  for (const samples of [[], null, [sample, null], [sample, { ...sample, x: NaN }],
    [sample, { ...sample, y: Infinity }], ...[0, -1, NaN, Infinity, 1e-100, 1e100].map(radius => [sample, { ...sample, radius }])]) {
    expect(() => paper.updateActiveStrokeRange(0, samples)).toThrow();
  }
  expect(calls).toEqual([]);
  expect(paper.requestRender).not.toHaveBeenCalled();
  expect(paper._compositor.contentDirtyFrom).toBeNull();
  expect(changes).not.toHaveBeenCalled();
  expect(paper.isStrokeActive).toBe(true);
});

test('updateActiveStrokeRange invalidates rendering without committing the gesture', () => {
  const { paper, calls } = editor();
  const sample = { x: 0.1, y: -0.2, radius: 0.01 };
  paper.beginStroke(sample);
  paper.addStrokePoint(sample);
  const revision = [{ ...sample, radius: 0.005 }];
  calls.length = 0;
  paper.requestRender = vi.fn();
  paper._compositor.contentDirtyFrom = null;
  const changes = vi.fn();
  paper.addEventListener('contentchange', changes);
  paper.updateActiveStrokeRange(1, revision);
  expect(calls).toEqual([['range', 1, revision]]);
  expect(paper.isStrokeActive).toBe(true);
  expect(paper._compositor.contentDirtyFrom).toBe(0);
  expect(paper.requestRender).toHaveBeenCalledOnce();
  expect(changes).not.toHaveBeenCalled();
  paper.addStrokePoint(sample);
  paper.endStroke();
  expect(calls.slice(1)).toEqual([['point', sample.x, sample.y, sample.radius], ['end']]);
  expect(changes).toHaveBeenCalledOnce();
});

test('replaceActiveStroke rejects idle, erase and all invalid samples before mutation', () => {
  const { paper, calls } = editor();
  const sample = { x: 0.1, y: -0.2, radius: 0.01 };
  expect(() => paper.replaceActiveStroke([sample])).toThrow(/active draw/);
  paper.beginStroke(sample, 'erase');
  expect(() => paper.replaceActiveStroke([sample])).toThrow(/active draw/);
  paper.cancelStroke();
  paper.beginStroke(sample);
  calls.length = 0;
  paper.requestRender = vi.fn();
  paper._compositor.contentDirtyFrom = null;
  const changes = vi.fn();
  paper.addEventListener('contentchange', changes);
  for (const samples of [[], null, [sample, null], [sample, { ...sample, x: NaN }],
    [sample, { ...sample, y: Infinity }], ...[0, -1, NaN, Infinity, 1e-100, 1e100].map(radius => [sample, { ...sample, radius }])]) {
    expect(() => paper.replaceActiveStroke(samples)).toThrow();
  }
  expect(calls).toEqual([]);
  expect(paper.requestRender).not.toHaveBeenCalled();
  expect(paper._compositor.contentDirtyFrom).toBeNull();
  expect(changes).not.toHaveBeenCalled();
  expect(paper.isStrokeActive).toBe(true);
});

test('replaceActiveStroke preserves the gesture, invalidates rendering and emits contentchange only on end', () => {
  const { paper, calls } = editor();
  const sample = { x: 0.1, y: -0.2, radius: 0.01 };
  paper.beginStroke(sample);
  paper.addStrokePoint(sample);
  const replacement = [{ ...sample, radius: 0.005 }];
  calls.length = 0;
  paper.requestRender = vi.fn();
  paper._compositor.contentDirtyFrom = null;
  const changes = vi.fn();
  paper.addEventListener('contentchange', changes);
  paper.replaceActiveStroke(replacement);
  expect(calls).toEqual([['replace', replacement]]);
  expect(paper.isStrokeActive).toBe(true);
  expect(paper._compositor.contentDirtyFrom).toBe(0);
  expect(paper.requestRender).toHaveBeenCalledOnce();
  expect(changes).not.toHaveBeenCalled();
  paper.addStrokePoint(sample);
  paper.endStroke();
  expect(calls.slice(1)).toEqual([['point', sample.x, sample.y, sample.radius], ['end']]);
  expect(changes).toHaveBeenCalledOnce();
});
