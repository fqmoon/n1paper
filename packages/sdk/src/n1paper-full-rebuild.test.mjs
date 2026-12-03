// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { beforeEach, expect, test, vi } from 'vitest';

const staticParameters = Object.freeze({ n1_animation_continuous: false, n1_animation_layer_switch_time: 0, n1_animation_pointer: false, n1_persist_pixel: null, n1_persist_memory: null });
const continuousParameters = Object.freeze({ ...staticParameters, n1_animation_continuous: true });

vi.mock('#n1paper-core', () => ({ default: vi.fn() }));
vi.mock('./layer.ts', () => ({ Layer: class {} }));

import { LayerManager } from './layer-manager.ts';
import { N1Paper } from './n1paper.ts';
import { RenderFrameReason } from './render-scheduler.ts';

const baseTexture = { name: 'base' };
let renderer;

beforeEach(() => {
  renderer = {
    canvas: { width: 480, height: 300 },
    resize: vi.fn(),
    beginFrame: vi.fn(),
    getBaseTexture: vi.fn(() => baseTexture),
    clearCanvasTransparent: vi.fn(),
    endFrame: vi.fn(),
    destroy: vi.fn(),
  };
});

function makeLayer(spec) {
  const layer = {
    persistTex: { name: spec.name },
    viewer: {
      left: 0, top: 0, zoom: 1,
      copyFrom(other) { this.left = other.left; this.top = other.top; this.zoom = other.zoom; },
    },
    fullCalls: [],
    fullRebuildSucceeds: true,
    animationEnabled: false,
    _getShaderParameters() { return this.shaderParameters ?? (this.animationEnabled ? continuousParameters : staticParameters); },
    _renderFullRebuild(previousTexture, layerIndex) {
      this.fullCalls.push([previousTexture, layerIndex]);
      if (!this.fullRebuildSucceeds) return false;
      return true;
    },
    _resetPersist: vi.fn(), _advancePersist: vi.fn(), _handlePersistFailure: vi.fn(),
    getBrush() { return { baseWidth: 0.003 }; },
    setBrush() {},
    destroy() {},
  };
  return Object.assign(layer, spec);
}

function paperWithLayers(names) {
  const paper = new N1Paper({ canvas: {}, wasmUrl: '/n1paper-core.wasm' });
  paper.renderer = renderer;
  paper.wasmModule = {};
  const entries = names.map((name) => ({ id: name, layer: makeLayer({ name }) }));
  paper._layerManager = LayerManager.fromEntries(() => makeLayer({ name: 'added' }), entries);
  paper._createPaperLayers();
  paper.requestRender = vi.fn();
  return { paper, entries, layers: entries.map(({ layer }) => layer) };
}

function clearCalls(layers) {
  layers.forEach((layer) => { layer.fullCalls.length = 0; });
  renderer.beginFrame.mockClear();
  renderer.getBaseTexture.mockClear();
  renderer.clearCanvasTransparent.mockClear();
  renderer.endFrame.mockClear();
}

test.each([[5, 8], [8, 5]])('激活 %i → %i 复用 L0..L4，重建完整 enabled 后缀', (oldIndex, newIndex) => {
  const { paper, layers } = paperWithLayers(Array.from({ length: 10 }, (_, index) => `L${index}`));
  paper._layerManager.setActiveId(`L${oldIndex}`, 0);
  paper.layers.items[6].setEnabled(false);
  paper._renderOnce(100, RenderFrameReason.Ordinary);
  clearCalls(layers);
  const before = paper._layerManager.entries.map(({ stateChangedAtUs }) => stateChangedAtUs);
  paper.layers.activate(paper.layers.items[newIndex]);
  expect(paper._compositor.contentDirtyFrom).toBe(5);
  expect(paper._layerManager.entries.map(({ stateChangedAtUs }, index) =>
    stateChangedAtUs !== before[index])).toEqual(layers.map((_, index) => index === oldIndex || index === newIndex));
  paper._renderOnce(101, RenderFrameReason.Ordinary);
  expect(layers.slice(0, 5).every((layer) => layer.fullCalls.length === 0)).toBe(true);
  expect(layers[5].fullCalls).toEqual([[layers[4].persistTex, 5]]);
  expect(layers[6].fullCalls).toEqual([]);
  expect(layers[7].fullCalls).toEqual([[layers[5].persistTex, 7]]);
  expect(layers[8].fullCalls).toEqual([[layers[7].persistTex, 8]]);
  expect(layers[9].fullCalls).toEqual([[layers[8].persistTex, 9]]);
  expect(renderer.endFrame).toHaveBeenLastCalledWith(layers[9].persistTex);
  clearCalls(layers);
  paper.layers.activate(paper.layers.active);
  paper._renderOnce(102, RenderFrameReason.Ordinary);
  expect(renderer.beginFrame).not.toHaveBeenCalled();
});

test('首次全链重建后，任意 frame reason 的无 dirty 请求均不创建 GPU frame', () => {
  const { paper, layers } = paperWithLayers(['bottom', 'middle', 'top']);
  paper._renderOnce(100, RenderFrameReason.Ordinary);
  expect(layers.map((layer) => layer.fullCalls)).toEqual([
    [[baseTexture, 0]], [[layers[0].persistTex, 1]], [[layers[1].persistTex, 2]],
  ]);
  expect(renderer.endFrame).toHaveBeenCalledWith(layers[2].persistTex);
  expect(paper._compositor.contentDirtyFrom).toBeNull();
  clearCalls(layers);
  for (const reason of [RenderFrameReason.Ordinary, RenderFrameReason.Continuous, RenderFrameReason.Mixed]) {
    paper._renderOnce(101, reason);
  }
  expect(layers.map((layer) => layer.fullCalls)).toEqual([[], [], []]);
  expect(renderer.beginFrame).not.toHaveBeenCalled();
  expect(renderer.endFrame).not.toHaveBeenCalled();
});

test('修改 L3 只重建 L3..top，前缀纹理直接作为输入', () => {
  const { paper, layers } = paperWithLayers(['L0', 'L1', 'L2', 'L3', 'L4']);
  paper._renderOnce(100, RenderFrameReason.Ordinary);
  clearCalls(layers);
  paper.invalidateFrom(3);
  paper._renderOnce(101, RenderFrameReason.Ordinary);
  expect(layers.map((layer) => layer.fullCalls)).toEqual([
    [], [], [], [[layers[2].persistTex, 3]], [[layers[3].persistTex, 4]],
  ]);
  expect(renderer.getBaseTexture).not.toHaveBeenCalled();
  expect(renderer.endFrame).toHaveBeenCalledWith(layers[4].persistTex);
  expect(paper._compositor.contentDirtyFrom).toBeNull();
});

test('L4 与 L2 连续内容变化合并为 L2 起点', () => {
  const { paper, layers } = paperWithLayers(['L0', 'L1', 'L2', 'L3', 'L4']);
  paper._renderOnce(100, RenderFrameReason.Ordinary);
  clearCalls(layers);
  paper.invalidateFrom(4);
  paper.invalidateFrom(2);
  expect(paper._compositor.contentDirtyFrom).toBe(2);
  paper._renderOnce(101, RenderFrameReason.Mixed);
  expect(layers.map((layer) => layer.fullCalls)).toEqual([
    [], [], [[layers[1].persistTex, 2]], [[layers[2].persistTex, 3]], [[layers[3].persistTex, 4]],
  ]);
});

test('只有 L2 动画时每帧只重建 L2..top；L4 内容变化仍从 L2 开始', () => {
  const { paper, layers } = paperWithLayers(['L0', 'L1', 'L2', 'L3', 'L4']);
  paper._renderOnce(100, RenderFrameReason.Ordinary);
  layers[2].animationEnabled = true;
  paper._syncDynamicLayerState();
  expect(paper._compositor.animationDirtyFrom).toBe(2);
  for (const [reason, dirty] of [[RenderFrameReason.Continuous, false], [RenderFrameReason.Mixed, true]]) {
    clearCalls(layers);
    if (dirty) paper.invalidateFrom(4);
    paper._renderOnce(101, reason);
    expect(layers.map((layer) => layer.fullCalls)).toEqual([
      [], [], [[layers[1].persistTex, 2]], [[layers[2].persistTex, 3]], [[layers[3].persistTex, 4]],
    ]);
    expect(paper._compositor.contentDirtyFrom).toBeNull();
    expect(paper._compositor.animationDirtyFrom).toBe(2);
  }
  layers[2].animationEnabled = false;
  paper._syncDynamicLayerState();
  clearCalls(layers);
  paper._renderOnce(102, RenderFrameReason.Continuous);
  expect(paper._compositor.animationDirtyFrom).toBeNull();
  expect(renderer.beginFrame).not.toHaveBeenCalled();
});

test.each([
  { disabled: [1], rebuilt: [2] },
  { disabled: [2], rebuilt: [] },
])('关闭物理 Layer $disabled 后只重建可见后缀并保留物理 stage index', ({ disabled, rebuilt }) => {
  const { paper, layers } = paperWithLayers(['bottom', 'middle', 'top']);
  paper._renderOnce(100, RenderFrameReason.Ordinary);
  clearCalls(layers);

  for (const index of disabled) paper.layers.items[index].setEnabled(false);
  paper._renderOnce(101, RenderFrameReason.Ordinary);

  expect(layers.map((layer) => layer.fullCalls)).toEqual([
    [], [], ...(rebuilt.includes(2) ? [[[layers[0].persistTex, 2]]] : [[]]),
  ]);
  if (rebuilt.length) expect(renderer.endFrame).toHaveBeenCalledWith(layers[2].persistTex);
  else expect(renderer.endFrame).toHaveBeenCalledWith(layers[1].persistTex);
  expect(paper._compositor.contentDirtyFrom).toBeNull();
});

test('关闭物理第 0 层时更高 index 读透明 base；重新启用及移动后恢复正确合成链', () => {
  const { paper, layers } = paperWithLayers(['bottom', 'middle', 'top']);
  paper._renderOnce(100, RenderFrameReason.Ordinary);
  clearCalls(layers);

  paper.layers.items[0].setEnabled(false);
  paper._renderOnce(101, RenderFrameReason.Ordinary);
  expect(layers.map((layer) => layer.fullCalls)).toEqual([
    [], [[baseTexture, 1]], [[layers[1].persistTex, 2]],
  ]);
  clearCalls(layers);

  paper.layers.items[0].setEnabled(true);
  paper._renderOnce(102, RenderFrameReason.Ordinary);
  expect(layers.map((layer) => layer.fullCalls)).toEqual([
    [[baseTexture, 0]], [[layers[0].persistTex, 1]], [[layers[1].persistTex, 2]],
  ]);
  clearCalls(layers);

  paper.layers.move(paper.layers.items[2], 0);
  paper._renderOnce(103, RenderFrameReason.Ordinary);
  expect(layers[2].fullCalls).toEqual([[baseTexture, 0]]);
  expect(layers[0].fullCalls).toEqual([[layers[2].persistTex, 1]]);
  expect(layers[1].fullCalls).toEqual([[layers[0].persistTex, 2]]);
  expect(renderer.endFrame).toHaveBeenCalledWith(layers[1].persistTex);
});

test('关闭全部 Layer 后清除画布为透明，重复设置相同状态不产生新 dirty', () => {
  const { paper, layers } = paperWithLayers(['bottom', 'middle', 'top']);
  paper._renderOnce(100, RenderFrameReason.Ordinary);
  clearCalls(layers);

  for (const handle of paper.layers.items) handle.setEnabled(false);
  paper._renderOnce(101, RenderFrameReason.Ordinary);
  expect(renderer.clearCanvasTransparent).toHaveBeenCalledOnce();
  expect(renderer.endFrame).toHaveBeenCalledWith(null);
  expect(layers.map((layer) => layer.fullCalls)).toEqual([[], [], []]);
  expect(paper._compositor.contentDirtyFrom).toBeNull();

  clearCalls(layers);
  paper.layers.items[0].setEnabled(false);
  paper._renderOnce(102, RenderFrameReason.Ordinary);
  expect(renderer.beginFrame).not.toHaveBeenCalled();
  expect(renderer.clearCanvasTransparent).not.toHaveBeenCalled();
});

test('透明清除失败时保留 dirty，重试后才提交无可见 Layer 状态', () => {
  const { paper } = paperWithLayers(['bottom', 'top']);
  paper._renderOnce(100, RenderFrameReason.Ordinary);
  paper.layers.items.forEach((handle) => handle.setEnabled(false));
  renderer.clearCanvasTransparent.mockImplementationOnce(() => { throw new Error('clear failed'); });

  expect(() => paper._renderOnce(101, RenderFrameReason.Ordinary)).toThrow('clear failed');
  expect(paper._compositor.contentDirtyFrom).toBe(0);
  expect(renderer.endFrame).toHaveBeenCalledWith(null);

  clearCalls([]);
  paper._renderOnce(102, RenderFrameReason.Ordinary);
  expect(renderer.clearCanvasTransparent).toHaveBeenCalledOnce();
  expect(paper._compositor.contentDirtyFrom).toBeNull();
});

test('禁用 Layer 的 SDK 内容改变仍从其物理位置失效并复用可见前缀', () => {
  const { paper, layers } = paperWithLayers(['bottom', 'middle', 'top']);
  paper._renderOnce(100, RenderFrameReason.Ordinary);
  paper.layers.items[1].setEnabled(false);
  paper._renderOnce(101, RenderFrameReason.Ordinary);
  clearCalls(layers);

  paper.invalidateFrom(1);
  paper._renderOnce(102, RenderFrameReason.Ordinary);

  expect(layers.map((layer) => layer.fullCalls)).toEqual([
    [], [], [[layers[0].persistTex, 2]],
  ]);
  expect(renderer.getBaseTexture).not.toHaveBeenCalled();
  expect(renderer.endFrame).toHaveBeenCalledWith(layers[2].persistTex);
});

test('reorder / insert / remove 使用最早受影响索引，并跟随新顺序更新动画起点', () => {
  const { paper, layers } = paperWithLayers(['L0', 'L1', 'L2', 'L3', 'L4']);
  paper._renderOnce(100, RenderFrameReason.Ordinary);
  layers[3].animationEnabled = true;
  paper._syncDynamicLayerState();
  paper.layers.move(paper.layers.items[3], 1);
  expect(paper._compositor.contentDirtyFrom).toBe(1);
  expect(paper._compositor.animationDirtyFrom).toBe(1);
  clearCalls(layers);
  paper._renderOnce(101, RenderFrameReason.Ordinary);
  expect(layers[0].fullCalls).toEqual([]);
  expect(paper._compositor.contentDirtyFrom).toBeNull();
  paper.layers.add(2);
  expect(paper._compositor.contentDirtyFrom).toBe(2);
  expect(paper._compositor.animationDirtyFrom).toBe(1);
  paper._renderOnce(102, RenderFrameReason.Ordinary);
  paper.layers.remove(paper.layers.items[2]);
  expect(paper._compositor.contentDirtyFrom).toBe(2);
  paper._renderOnce(103, RenderFrameReason.Ordinary);
  paper.layers.remove(paper.layers.items.at(-1));
  expect(paper._compositor.contentDirtyFrom).toBe(paper.layers.items.length - 1);
});

test('复制激活后从零重建，并在随后的 move 中保持正确物理 stage index', async () => {
  const { paper, layers } = paperWithLayers(['L0', 'L1', 'L2']);
  paper._renderOnce(100, RenderFrameReason.Ordinary);
  clearCalls(layers);
  let serial = 0;
  paper._createLayer = () => makeLayer({
    name: `copy-${serial++}`,
    exportLayerFile() { return this.name; },
    async importLayerFile(file) { this.imported = file; },
  });
  layers[1].exportLayerFile = () => 'L1';

  const copy = await paper.layers.duplicate(paper.layers.items[1]);
  const duplicate = paper._layerManager.layers[2];
  expect(duplicate.imported).toBe('L1');
  expect(paper._compositor.contentDirtyFrom).toBe(0);
  paper._renderOnce(101, RenderFrameReason.Ordinary);
  expect(layers[0].fullCalls).toEqual([[baseTexture, 0]]);
  expect(layers[1].fullCalls).toEqual([[layers[0].persistTex, 1]]);
  expect(duplicate.fullCalls).toEqual([[layers[1].persistTex, 2]]);
  expect(layers[2].fullCalls).toEqual([[duplicate.persistTex, 3]]);
  expect(renderer.endFrame).toHaveBeenCalledWith(layers[2].persistTex);

  clearCalls([...layers, duplicate]);
  paper.layers.move(copy, 0);
  expect(paper._compositor.contentDirtyFrom).toBe(0);
  paper._renderOnce(102, RenderFrameReason.Ordinary);
  expect(duplicate.fullCalls).toEqual([[baseTexture, 0]]);
  expect(layers[0].fullCalls).toEqual([[duplicate.persistTex, 1]]);
  expect(layers[1].fullCalls).toEqual([[layers[0].persistTex, 2]]);
  expect(layers[2].fullCalls).toEqual([[layers[1].persistTex, 3]]);
});

test('删除唯一的动画 Layer 释放 continuous source 并用新的顶层输出', () => {
  const { paper, layers } = paperWithLayers(['L0', 'L1', 'L2']);
  paper._renderOnce(100, RenderFrameReason.Ordinary);
  const source = { release: vi.fn(), setFrameRate: vi.fn() };
  vi.spyOn(paper._renderScheduler, 'createContinuousSource').mockReturnValue(source);
  layers[2].animationEnabled = true;
  paper._syncDynamicLayerState();
  paper.animation.setFrameRate(30);
  paper._renderOnce(100, RenderFrameReason.Ordinary);
  paper.layers.remove(paper.layers.items[2]);
  expect(source.release).toHaveBeenCalledOnce();
  expect(paper._compositor.animationDirtyFrom).toBeNull();
  expect(paper._compositor.contentDirtyFrom).toBe(1);
  clearCalls(layers);
  paper._renderOnce(101, RenderFrameReason.Ordinary);
  expect(layers[0].fullCalls).toEqual([]);
  expect(layers[1].fullCalls).toEqual([[layers[0].persistTex, 1]]);
  expect(renderer.endFrame).toHaveBeenCalledWith(layers[1].persistTex);
  clearCalls(layers);
  paper._renderOnce(102, RenderFrameReason.Continuous);
  expect(renderer.beginFrame).not.toHaveBeenCalled();
});

test('GPU frame 提交失败时不消费内容 dirty', () => {
  const { paper, layers } = paperWithLayers(['bottom', 'top']);
  renderer.endFrame.mockImplementationOnce(() => { throw new Error('submit failed'); });
  expect(() => paper._renderOnce(100, RenderFrameReason.Ordinary)).toThrow('submit failed');
  expect(paper._compositor.contentDirtyFrom).toBe(0);
  clearCalls(layers);
  paper._renderOnce(101, RenderFrameReason.Ordinary);
  expect(layers[0].fullCalls).toEqual([[baseTexture, 0]]);
  expect(paper._compositor.contentDirtyFrom).toBeNull();
});

test('Layer 重建失败时停止后续 Layer，并以 null 结束帧而不 present', () => {
  const { paper, layers } = paperWithLayers(['bottom', 'middle', 'top']);
  layers[1].fullRebuildSucceeds = false;
  paper._renderOnce(100, RenderFrameReason.Ordinary);

  expect(layers.map((layer) => layer.fullCalls)).toEqual([
    [[baseTexture, 0]],
    [[layers[0].persistTex, 1]],
    [],
  ]);
  expect(renderer.endFrame).toHaveBeenCalledOnce();
  expect(renderer.endFrame).toHaveBeenCalledWith(null);
  expect(paper._compositor.contentDirtyFrom).toBe(0);
  layers[1].fullRebuildSucceeds = true;
  clearCalls(layers);
  paper._renderOnce(101, RenderFrameReason.Ordinary);
  expect(layers[2].fullCalls).toEqual([[layers[1].persistTex, 2]]);
  expect(paper._compositor.contentDirtyFrom).toBeNull();
});

test('成功事件在输出记录建立后发出，失败使旧输出失效并通知', async () => {
  const { paper, layers } = paperWithLayers(['bottom', 'top']);
  const outputs = [];
  const errors = [];
  paper.addEventListener('frame', () => outputs.push(paper._compositor.getOutput()));
  paper.addEventListener('rendererror', (event) => errors.push(event.error));
  paper._renderOnce(100, RenderFrameReason.Ordinary);
  expect(outputs).toEqual([{ texture: layers[1].persistTex, width: 480, height: 300, realTimeUs: expect.any(Number), animationTimeUs: 0 }]);
  paper._renderOnce(101, RenderFrameReason.Ordinary);
  expect(outputs).toHaveLength(1);
  paper.invalidateFrom(0);
  layers[1].fullRebuildSucceeds = false;
  paper._renderOnce(102, RenderFrameReason.Ordinary);
  expect(paper._compositor.getOutput()).toBeNull();
  expect(errors).toHaveLength(1);
  await expect(paper.captureImage()).rejects.toThrow('No valid rendered');
});

test('提交异常不发成功事件，通知失败且保留 dirty', () => {
  const { paper } = paperWithLayers(['top']);
  const frame = vi.fn();
  const failed = vi.fn();
  paper.addEventListener('frame', frame);
  paper.addEventListener('rendererror', failed);
  renderer.endFrame.mockImplementationOnce(() => { throw new Error('submit failed'); });
  expect(() => paper._renderOnce(100, RenderFrameReason.Ordinary)).toThrow('submit failed');
  expect(frame).not.toHaveBeenCalled();
  expect(failed.mock.calls[0][0].error.message).toBe('submit failed');
  expect(paper._compositor.getOutput()).toBeNull();
  expect(paper._compositor.contentDirtyFrom).toBe(0);
});

test('真实时间与零起点动画独立，定位保留旧输出', () => {
  const { paper } = paperWithLayers(['top']);
  const realNow = vi.spyOn(Date, 'now').mockReturnValue(1700000000123);
  const frames = [];
  paper.addEventListener('frame', (event) => frames.push(event));
  paper._renderOnce(100, RenderFrameReason.Ordinary);
  expect(frames.at(-1).animationTimeUs).toBe(0);
  expect(frames.at(-1).realTimeUs).toBe(1700000000123000);
  paper.animation.pause();
  const output = paper._compositor.getOutput();
  const frozen = 0x1_0000_0000 + 123;
  paper.animation.setTime(frozen);
  expect(paper.animation.getTime()).toBe(frozen);
  expect(paper._compositor.getOutput()).toBe(output);
  expect(output.animationTimeUs).not.toBe(frozen);
  paper._renderOnce(200, RenderFrameReason.Ordinary);
  expect(renderer.beginFrame).toHaveBeenLastCalledWith(expect.any(Array), [123, 1], 0,
    { x: 0, y: 0, device: 0, action: 0, toolType: 0, toolSize: 0 });
  expect(frames.at(-1).animationTimeUs).toBe(frozen);
  paper.invalidateFrom(0);
  realNow.mockReturnValue(1700000000999);
  paper._renderOnce(10000, RenderFrameReason.Ordinary);
  expect(frames.at(-1).animationTimeUs).toBe(frozen);
  expect(frames.at(-1).realTimeUs).toBe(1700000000999000);
  realNow.mockRestore();
  paper.destroy();
  expect(() => paper.animation.getTime()).toThrow('destroyed');
});

test('关闭 FPS 或最后可见动画 Layer 冻结，重新启用首帧续播而非补算', () => {
  const { paper, layers } = paperWithLayers(['top']);
  try {
    layers[0].animationEnabled = true;
    paper._syncDynamicLayerState();
    paper.animation.setFrameRate(30);
    paper._renderOnce(100, RenderFrameReason.Continuous);
    paper._renderOnce(134, RenderFrameReason.Continuous);
    expect(paper._compositor.getOutput().animationTimeUs).toBe(34000);
    paper.animation.setFrameRate(0);
    expect(paper.animation.getTime()).toBe(34000);
    paper._renderOnce(10000, RenderFrameReason.Ordinary);
    expect(paper._compositor.getOutput().animationTimeUs).toBe(34000);
    paper.animation.resume();
    expect(paper._continuousRenderSource).toBeNull();
    paper.animation.setFrameRate(30);
    paper._renderOnce(20000, RenderFrameReason.Continuous);
    expect(paper._compositor.getOutput().animationTimeUs).toBe(34000);
    paper._renderOnce(20034, RenderFrameReason.Continuous);
    expect(paper._compositor.getOutput().animationTimeUs).toBe(68000);
    paper.layers.active.setEnabled(false);
    expect(paper.animation.getTime()).toBe(68000);
    paper.layers.active.setEnabled(true);
    paper._renderOnce(30000, RenderFrameReason.Continuous);
    expect(paper._compositor.getOutput().animationTimeUs).toBe(68000);
    paper._renderOnce(30034, RenderFrameReason.Continuous);
    expect(paper._compositor.getOutput().animationTimeUs).toBe(102000);
  } finally { paper.destroy(); }
});

test('页面隐藏冻结并续播，自动恢复不撤销显式暂停，destroy 移除监听', () => {
  const { paper, layers } = paperWithLayers(['top']);
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  const remove = vi.spyOn(document, 'removeEventListener');
  try {
    layers[0].animationEnabled = true;
    paper._syncDynamicLayerState();
    paper.animation.setFrameRate(Infinity);
    paper._renderOnce(100, RenderFrameReason.Continuous);
    paper._renderOnce(134, RenderFrameReason.Continuous);
    hidden.mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(paper.animation.getTime()).toBe(34000);
    expect(paper._continuousRenderSource).toBeNull();
    paper._renderOnce(10000, RenderFrameReason.Ordinary);
    expect(paper._compositor.getOutput().animationTimeUs).toBe(34000);
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    paper._renderOnce(20000, RenderFrameReason.Continuous);
    expect(paper._compositor.getOutput().animationTimeUs).toBe(34000);
    paper._renderOnce(20034, RenderFrameReason.Continuous);
    expect(paper._compositor.getOutput().animationTimeUs).toBe(68000);
    paper.animation.pause();
    hidden.mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    paper.animation.setFrameRate(30);
    expect(paper._continuousRenderSource).toBeNull();
    expect(paper.animation.getTime()).toBe(68000);
    paper.destroy();
    expect(remove).toHaveBeenCalledWith('visibilitychange', paper._visibilityChanged);
  } finally { paper.destroy(); hidden.mockRestore(); remove.mockRestore(); }
});

test('pause/resume 保留 FPS、冻结实际帧，恢复不补算间隔且重复调用不重置', () => {
  const { paper, layers } = paperWithLayers(['top']);
  const now = vi.spyOn(performance, 'now').mockReturnValue(0);
  try {
    expect(paper.animation.pause()).toBeUndefined();
    paper.animation.setTime(123456);
    layers[0].animationEnabled = true;
    paper._syncDynamicLayerState();
    paper.animation.setFrameRate(30);
    expect(paper._continuousRenderSource).toBeNull();
    paper.animation.resume();
    paper._renderOnce(100, RenderFrameReason.Continuous);
    expect(paper._compositor.getOutput().animationTimeUs).toBe(123456);
    now.mockReturnValue(120);
    expect(paper.animation.getTime()).toBe(143456);
    paper.animation.resume();
    paper._renderOnce(134, RenderFrameReason.Continuous);
    expect(paper._compositor.getOutput().animationTimeUs).toBe(157456);
    now.mockReturnValue(150);
    const output = paper._compositor.getOutput();
    const submits = renderer.endFrame.mock.calls.length;
    const requests = paper.requestRender.mock.calls.length;
    expect(paper.animation.pause()).toBeUndefined();
    expect(paper.animation.getTime()).toBe(157456);
    expect(paper._animationFrameRate).toBe(30);
    expect(paper._continuousRenderSource).toBeNull();
    expect(paper._compositor.getOutput()).toBe(output);
    expect(paper._compositor.contentDirtyFrom).toBe(0);
    expect(paper.requestRender).toHaveBeenCalledTimes(requests + 1);
    expect(renderer.endFrame).toHaveBeenCalledTimes(submits);
    paper._renderOnce(10000, RenderFrameReason.Ordinary);
    expect(paper._compositor.getOutput().animationTimeUs).toBe(157456);
    paper.animation.pause();
    paper.animation.resume();
    paper._renderOnce(20000, RenderFrameReason.Continuous);
    expect(paper._compositor.getOutput().animationTimeUs).toBe(157456);
    paper._renderOnce(20034, RenderFrameReason.Continuous);
    expect(paper._compositor.getOutput().animationTimeUs).toBe(191456);
    // Seeking while playing preserves playback; pausing before its output preserves the seek.
    paper.animation.setTime(42);
    paper.animation.pause();
    expect(paper.animation.getTime()).toBe(42);
  } finally { now.mockRestore(); paper.destroy(); }
  expect(() => paper.animation.pause()).toThrow('destroyed');
  expect(() => paper.animation.resume()).toThrow('destroyed');
  expect(() => paper.animation.setTime(0)).toThrow('destroyed');
});

test.each([-1, NaN, Infinity, 1.5, Number.MAX_SAFE_INTEGER + 1, '42'])('非法动画位置 %s 同步拒绝，不改变时钟或有效输出', (value) => {
  const { paper } = paperWithLayers(['top']);
  paper.animation.pause();
  paper.animation.setTime(42);
  paper._renderOnce(0, RenderFrameReason.Ordinary);
  const output = paper._compositor.getOutput();
  expect(() => paper.animation.setTime(value)).toThrow('safe integer');
  expect(paper.animation.getTime()).toBe(42);
  expect(paper._compositor.getOutput()).toBe(output);
  paper.animation.setTime(Number.MAX_SAFE_INTEGER);
  paper._renderOnce(2, RenderFrameReason.Ordinary);
  expect(paper._compositor.getOutput().animationTimeUs).toBe(Number.MAX_SAFE_INTEGER);
  paper.destroy();
});

test('播放时间溢出通知 rendererror，失败不能建立恢复锚点', () => {
  const { paper, layers } = paperWithLayers(['top']);
  const failed = vi.fn();
  paper.addEventListener('rendererror', failed);
  try {
    paper.animation.pause();
    paper.animation.setTime(Number.MAX_SAFE_INTEGER);
    layers[0].animationEnabled = true;
    paper._syncDynamicLayerState();
    paper.animation.setFrameRate(Infinity);
    paper.animation.resume();
    renderer.endFrame.mockImplementationOnce(() => { throw new Error('submit failed'); });
    expect(() => paper._renderOnce(100, RenderFrameReason.Ordinary)).toThrow('submit failed');
    expect(paper._animationClock.startedAt).toBeNull();
    paper._renderOnce(200, RenderFrameReason.Ordinary);
    expect(paper._compositor.getOutput().animationTimeUs).toBe(Number.MAX_SAFE_INTEGER);
    expect(() => paper._renderOnce(201, RenderFrameReason.Ordinary)).toThrow('safe integer');
    expect(failed).toHaveBeenCalledTimes(2);
    expect(paper._compositor.getOutput()).toBeNull();
    paper.animation.pause();
    expect(paper._continuousRenderSource).toBeNull();
    expect(paper.animation.getTime()).toBe(Number.MAX_SAFE_INTEGER);
  } finally { paper.destroy(); }
});

test('动画时间不影响 scheduler 30 FPS 使用真实 RAF 时钟判断', () => {
  const { paper, layers } = paperWithLayers(['top']);
  let handle = 0;
  const pending = new Map();
  const raf = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((callback) => { pending.set(++handle, callback); return handle; });
  const cancel = vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation((id) => pending.delete(id));
  paper.requestRender = N1Paper.prototype.requestRender.bind(paper);
  const tick = (timestamp) => {
    const [id, callback] = pending.entries().next().value;
    pending.delete(id);
    callback(timestamp);
  };
  try {
    paper.animation.pause();
    paper.animation.setTime(42);
    layers[0].animationEnabled = true;
    paper._syncDynamicLayerState();
    paper.animation.setFrameRate(30);
    paper.animation.resume();
    tick(0);
    tick(16);
    expect(renderer.beginFrame).toHaveBeenCalledTimes(1);
    tick(34);
    expect(renderer.beginFrame).toHaveBeenCalledTimes(2);
    expect(paper._compositor.getOutput().animationTimeUs).toBe(34042);
    const output = paper._compositor.getOutput();
    paper.animation.pause();
    expect(paper._continuousRenderSource).toBeNull();
    expect(pending.size).toBe(1);
    expect(paper._compositor.getOutput()).toBe(output);
    expect(renderer.beginFrame).toHaveBeenCalledTimes(2);

    // Pausing preserves ordinary work already requested by an edit.
    paper.animation.resume();
    paper.invalidateFrom(0);
    paper.requestRender();
    paper.animation.pause();
    expect(pending.size).toBe(1);
    tick(100);
    expect(paper._compositor.getOutput().animationTimeUs).toBe(34042);
    expect(renderer.beginFrame).toHaveBeenCalledTimes(3);
    expect(pending.size).toBe(0);
  } finally { paper.destroy(); raf.mockRestore(); cancel.mockRestore(); }
});

test('resume 保留零 FPS，非动画 Layer 不创建持续 source，播放时定位保留状态', () => {
  const { paper, layers } = paperWithLayers(['top']);
  try {
    paper.animation.pause();
    paper.animation.setTime(0);
    paper.animation.resume();
    expect(paper._animationFrameRate).toBe(0);
    paper.animation.setFrameRate(Infinity);
    expect(paper._continuousRenderSource).toBeNull();
    layers[0].animationEnabled = true;
    paper._syncDynamicLayerState();
    paper._renderOnce(100, RenderFrameReason.Ordinary);
    paper.animation.setTime(500);
    expect(paper._animationClock.paused).toBe(false);
    expect(paper._continuousRenderSource).not.toBeNull();
    paper._renderOnce(5000, RenderFrameReason.Ordinary);
    expect(paper._compositor.getOutput().animationTimeUs).toBe(500);
  } finally { paper.destroy(); }
});


test('激活切换按旧新下标失效，重排从受影响区间起点重建', () => {
  const { paper, layers } = paperWithLayers(['bottom', 'middle', 'top']);
  paper._renderOnce(100, RenderFrameReason.Ordinary);
  clearCalls(layers);
  paper.layers.activate(paper.layers.items[2]);
  const timestamp = paper._layerManager.entries[2].stateChangedAtUs;
  paper._renderOnce(101, RenderFrameReason.Ordinary);
  expect(layers.every((layer) => layer.fullCalls.length === 1)).toBe(true);
  expect(renderer.beginFrame.mock.calls.at(-1)[2]).toBe(0);
  clearCalls(layers);
  paper.layers.activate(paper.layers.active);
  expect(paper._layerManager.entries[2].stateChangedAtUs).toBe(timestamp);
  expect(paper._compositor.contentDirtyFrom).toBeNull();
  paper.layers.move(paper.layers.items[1], 2);
  expect(paper._compositor.contentDirtyFrom).toBe(1);
  paper._renderOnce(102, RenderFrameReason.Ordinary);
  paper.layers.add(1);
  expect(paper._compositor.contentDirtyFrom).toBe(0);
  paper._renderOnce(103, RenderFrameReason.Ordinary);
  paper.layers.remove(paper.layers.items[1]);
  expect(paper._compositor.contentDirtyFrom).toBe(0);
});

test('暂停与零帧率提交静态状态，正帧率和不限帧率不依赖动画声明', () => {
  const { paper } = paperWithLayers(['static']);
  paper._renderOnce(100, RenderFrameReason.Ordinary);
  for (const [fps, expected] of [[30, 30], [Infinity, -1], [0, 0], [24, 24]]) {
    paper.animation.setFrameRate(fps);
    expect(paper._compositor.contentDirtyFrom).toBe(0);
    paper._renderOnce(101, RenderFrameReason.Ordinary);
    expect(renderer.beginFrame.mock.calls.at(-1)[2]).toBe(expected);
    expect(paper._continuousRenderSource).toBeNull();
  }
  paper.animation.pause();
  paper._renderOnce(102, RenderFrameReason.Ordinary);
  expect(renderer.beginFrame.mock.calls.at(-1)[2]).toBe(0);
  const requests = paper.requestRender.mock.calls.length;
  paper.animation.pause();
  expect(paper.requestRender).toHaveBeenCalledTimes(requests);
  paper.animation.resume();
  paper._renderOnce(103, RenderFrameReason.Ordinary);
  expect(renderer.beginFrame.mock.calls.at(-1)[2]).toBe(24);
});

test('持久缓冲在内容变化时不清除、动画帧只推进，失败帧不推进且重试不清除', () => {
  const { paper, layers } = paperWithLayers(['bottom', 'middle', 'top']);
  const advanceCounts = () => layers.map((layer) => layer._advancePersist.mock.calls.length);
  const clearPersistCalls = () => layers.forEach((layer) => {
    layer._advancePersist.mockClear(); layer._handlePersistFailure.mockClear();
  });

  // 首次渲染只推进。内容变化不再清缓冲。
  paper._renderOnce(100, RenderFrameReason.Ordinary);
  expect(advanceCounts()).toEqual([1, 1, 1]);
  expect(layers.every((layer) => layer._handlePersistFailure.mock.calls.length === 0)).toBe(true);
  clearPersistCalls();

  // 只有动画脏：只从动画层起推进。
  layers[1].animationEnabled = true;
  paper._syncDynamicLayerState();
  paper._renderOnce(101, RenderFrameReason.Continuous);
  expect(advanceCounts()).toEqual([0, 1, 1]);
  clearPersistCalls();

  // 内容脏从该层起：重绘并推进，不清任何一份缓冲。
  paper.invalidateFrom(1);
  paper._renderOnce(102, RenderFrameReason.Ordinary);
  expect(advanceCounts()).toEqual([0, 1, 1]);
  expect(layers.every((layer) => layer._handlePersistFailure.mock.calls.length === 0)).toBe(true);
  clearPersistCalls();

  // 失败帧不推进，调用失败语义；重试帧不视为历史重置。
  layers[1].fullRebuildSucceeds = false;
  paper._renderOnce(103, RenderFrameReason.Ordinary);
  expect(layers[1]._handlePersistFailure).toHaveBeenCalledTimes(1);
  expect(layers[1]._advancePersist).not.toHaveBeenCalled();
  expect(paper._compositor.failedFrom).toBe(1);
  clearPersistCalls();
  layers[1].fullRebuildSucceeds = true;
  paper._renderOnce(104, RenderFrameReason.Ordinary);
  expect(advanceCounts()).toEqual([0, 1, 1]);
  expect(layers.every((layer) => layer._handlePersistFailure.mock.calls.length === 0)).toBe(true);
  expect(paper._compositor.failedFrom).toBeNull();
});

const persistParameters = Object.freeze({
  ...staticParameters,
  n1_persist_memory: Object.freeze({ elementType: 'f32', elementSize: 4, length: 16 }),
});

const canvasPersistParameters = Object.freeze({
  ...staticParameters,
  n1_persist_pixel: Object.freeze({ elementType: 'f32', elementSize: 4, length: 'canvas' }),
});

test('声明持久缓冲本身不请求持续帧：静态输入下不进入动态层、不标记动画脏', () => {
  const { paper, layers } = paperWithLayers(['bottom', 'persist']);
  layers[1].shaderParameters = persistParameters;
  paper._syncDynamicLayerState();
  // 持久缓冲是数据，不是调度声明：没有持续动画声明就不计入动态层，也不标记动画脏。
  expect(paper._compositor.animatedLayerCount).toBe(0);
  expect(paper._compositor.animationDirtyFrom).toBeNull();
  // 即使显式开启 FPS，没有动态层也不创建连续 source，缓冲因此不会自己推进。
  const createSource = vi.spyOn(paper._renderScheduler, 'createContinuousSource');
  paper.animation.setFrameRate(30);
  expect(createSource).not.toHaveBeenCalled();
  expect(paper._canPlayAnimation()).toBe(false);
  createSource.mockRestore();
});

test('持久缓冲加持续动画声明时仍计入动态层，暂停或零帧率时不播放', () => {
  const { paper, layers } = paperWithLayers(['bottom', 'persist']);
  layers[1].shaderParameters = Object.freeze({ ...persistParameters, n1_animation_continuous: true });
  paper._syncDynamicLayerState();
  expect(paper._compositor.animatedLayerCount).toBe(1);
  expect(paper._compositor.animationDirtyFrom).toBe(1);
  // 缺省帧率为 0：有动态层也不播放，持久缓冲不推进。
  expect(paper._getEffectiveAnimationRate()).toBe(0);
  expect(paper._canPlayAnimation()).toBe(false);
  const source = { release: vi.fn(), setFrameRate: vi.fn() };
  const createSource = vi.spyOn(paper._renderScheduler, 'createContinuousSource').mockReturnValue(source);
  paper.animation.setFrameRate(30);
  expect(createSource).toHaveBeenCalledTimes(1);
  expect(paper._canPlayAnimation()).toBe(true);
  // 暂停后释放连续 source，持久缓冲不再自行推进。
  paper.animation.pause();
  expect(source.release).toHaveBeenCalledOnce();
  expect(paper._canPlayAnimation()).toBe(false);
  createSource.mockRestore();
});

test('画布 resize 保留固定长度持久缓冲，只重置画布长度缓冲', () => {
  const { paper, layers } = paperWithLayers(['fixed', 'canvas']);
  layers[0].shaderParameters = persistParameters;
  layers[1].shaderParameters = canvasPersistParameters;
  // 真实 Layer.resize 只重分配画布长度的像素缓冲。这里用 mock 记录这次清零，合成器自己不再清除。
  layers[0].resize = vi.fn();
  layers[1].resize = vi.fn(() => layers[1]._resetPersist());

  paper._renderOnce(100, RenderFrameReason.Ordinary);
  layers.forEach((layer) => { layer._resetPersist.mockClear(); layer._advancePersist.mockClear(); });

  paper.resize(800, 600);
  paper._renderOnce(101, RenderFrameReason.Ordinary);

  // 固定长度：resize 不重置，帧计数继续推进。
  expect(layers[0]._resetPersist).not.toHaveBeenCalled();
  expect(layers[0]._advancePersist).toHaveBeenCalledTimes(1);
  // 画布长度：Layer.resize 负责重分配/清零，帧号归零后本帧再推进。
  expect(layers[1]._resetPersist).toHaveBeenCalledTimes(1);
  expect(layers[1]._advancePersist).toHaveBeenCalledTimes(1);
});
