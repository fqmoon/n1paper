// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { beforeEach, expect, test, vi } from 'vitest';

vi.mock('#n1paper-core', () => ({ default: vi.fn() }));
vi.mock('./layer.ts', () => ({ Layer: class {} }));

import { LayerManager } from './layer-manager.ts';
import { N1Paper } from './n1paper.ts';
import { RenderFrameReason } from './render-scheduler.ts';

const baseTexture = { name: 'base' };
let renderer;

beforeEach(() => {
  renderer = {
    beginFrame: vi.fn(),
    getBaseTexture: vi.fn(() => baseTexture),
    endFrame: vi.fn(),
  };
});

function makeViewer() {
  return {
    left: 0,
    top: 0,
    zoom: 1,
    copyFrom(other) {
      this.left = other.left;
      this.top = other.top;
      this.zoom = other.zoom;
    },
  };
}

function makeLayer(spec) {
  const layer = {
    viewer: makeViewer(),
    lastViewer: makeViewer(),
    persistTex: { name: spec.name },
    fullCalls: [],
    fullRebuildSucceeds: true,
    animationEnabled: false,
    _isAnimationEnabled() { return this.animationEnabled; },
    _renderFullRebuild(previousTexture, layerIndex) {
      this.fullCalls.push([previousTexture, layerIndex]);
      if (!this.fullRebuildSucceeds) return false;
      return true;
    },
    getBrush() { return { type: 'brush' }; },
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
  renderer.endFrame.mockClear();
}

test('首次全链重建后，任意 frame reason 的无 dirty 请求均不创建 GPU frame', () => {
  const { paper, layers } = paperWithLayers(['bottom', 'middle', 'top']);
  paper._renderOnce(100, RenderFrameReason.Ordinary);
  expect(layers.map((layer) => layer.fullCalls)).toEqual([
    [[baseTexture, 0]], [[layers[0].persistTex, 1]], [[layers[1].persistTex, 2]],
  ]);
  expect(renderer.endFrame).toHaveBeenCalledWith(layers[2].persistTex);
  expect(paper.contentDirtyFrom).toBeNull();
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
  expect(paper.contentDirtyFrom).toBeNull();
});

test('L4 与 L2 连续内容变化合并为 L2 起点', () => {
  const { paper, layers } = paperWithLayers(['L0', 'L1', 'L2', 'L3', 'L4']);
  paper._renderOnce(100, RenderFrameReason.Ordinary);
  clearCalls(layers);
  paper.invalidateFrom(4);
  paper.invalidateFrom(2);
  expect(paper.contentDirtyFrom).toBe(2);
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
  expect(paper.animationDirtyFrom).toBe(2);
  for (const [reason, dirty] of [[RenderFrameReason.Continuous, false], [RenderFrameReason.Mixed, true]]) {
    clearCalls(layers);
    if (dirty) paper.invalidateFrom(4);
    paper._renderOnce(101, reason);
    expect(layers.map((layer) => layer.fullCalls)).toEqual([
      [], [], [[layers[1].persistTex, 2]], [[layers[2].persistTex, 3]], [[layers[3].persistTex, 4]],
    ]);
    expect(paper.contentDirtyFrom).toBeNull();
    expect(paper.animationDirtyFrom).toBe(2);
  }
  layers[2].animationEnabled = false;
  paper._syncDynamicLayerState();
  clearCalls(layers);
  paper._renderOnce(102, RenderFrameReason.Continuous);
  expect(paper.animationDirtyFrom).toBeNull();
  expect(renderer.beginFrame).not.toHaveBeenCalled();
});

test('reorder / insert / remove 使用最早受影响索引，并跟随新顺序更新动画起点', () => {
  const { paper, layers } = paperWithLayers(['L0', 'L1', 'L2', 'L3', 'L4']);
  paper._renderOnce(100, RenderFrameReason.Ordinary);
  layers[3].animationEnabled = true;
  paper._syncDynamicLayerState();
  paper.layers.move(paper.layers.items[3], 1);
  expect(paper.contentDirtyFrom).toBe(1);
  expect(paper.animationDirtyFrom).toBe(1);
  clearCalls(layers);
  paper._renderOnce(101, RenderFrameReason.Ordinary);
  expect(layers[0].fullCalls).toEqual([]);
  expect(paper.contentDirtyFrom).toBeNull();
  paper.layers.add(2);
  expect(paper.contentDirtyFrom).toBe(2);
  expect(paper.animationDirtyFrom).toBe(1);
  paper._renderOnce(102, RenderFrameReason.Ordinary);
  paper.layers.remove(paper.layers.items[2]);
  expect(paper.contentDirtyFrom).toBe(2);
  paper._renderOnce(103, RenderFrameReason.Ordinary);
  paper.layers.remove(paper.layers.items.at(-1));
  expect(paper.contentDirtyFrom).toBe(paper.layers.items.length - 1);
});

test('删除唯一的动画 Layer 释放 continuous source 并用新的顶层输出', () => {
  const { paper, layers } = paperWithLayers(['L0', 'L1', 'L2']);
  paper._renderOnce(100, RenderFrameReason.Ordinary);
  const source = { release: vi.fn(), setFrameRate: vi.fn() };
  vi.spyOn(paper._renderScheduler, 'createContinuousSource').mockReturnValue(source);
  layers[2].animationEnabled = true;
  paper._syncDynamicLayerState();
  paper.setAnimationFrameRate(30);
  paper.layers.remove(paper.layers.items[2]);
  expect(source.release).toHaveBeenCalledOnce();
  expect(paper.animationDirtyFrom).toBeNull();
  expect(paper.contentDirtyFrom).toBe(1);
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
  expect(paper.contentDirtyFrom).toBe(0);
  clearCalls(layers);
  paper._renderOnce(101, RenderFrameReason.Ordinary);
  expect(layers[0].fullCalls).toEqual([[baseTexture, 0]]);
  expect(paper.contentDirtyFrom).toBeNull();
});

test('Layer 重建失败时停止后续 Layer，并以 null 结束帧而不 present', () => {
  const { paper, layers } = paperWithLayers(['bottom', 'middle', 'top']);
  layers[1].fullRebuildSucceeds = false;
  layers[0].viewer.left = 4;
  layers[1].viewer.left = 5;
  layers[2].viewer.left = 6;

  paper._renderOnce(100, RenderFrameReason.Ordinary);

  expect(layers.map((layer) => layer.fullCalls)).toEqual([
    [[baseTexture, 0]],
    [[layers[0].persistTex, 1]],
    [],
  ]);
  expect(layers[0].lastViewer.left).toBe(4);
  expect(layers[1].lastViewer.left).toBe(0);
  expect(layers[2].lastViewer.left).toBe(0);
  expect(renderer.endFrame).toHaveBeenCalledOnce();
  expect(renderer.endFrame).toHaveBeenCalledWith(null);
  expect(paper.contentDirtyFrom).toBe(0);
  layers[1].fullRebuildSucceeds = true;
  clearCalls(layers);
  paper._renderOnce(101, RenderFrameReason.Ordinary);
  expect(layers[2].fullCalls).toEqual([[layers[1].persistTex, 2]]);
  expect(paper.contentDirtyFrom).toBeNull();
});
