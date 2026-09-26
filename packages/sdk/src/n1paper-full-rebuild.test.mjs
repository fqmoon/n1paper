// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { beforeEach, expect, test, vi } from 'vitest';
import breathingShaderSource from '../../app/src/templates/breathing.wgsl?raw';
import { scanShaderAnimationDirective } from './shader-abi.ts';

vi.mock('#n1paper-core', () => ({ default: vi.fn() }));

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

vi.mock('./layer.ts', () => ({ Layer: class {} }));

import { LayerManager } from './layer-manager.ts';
import { N1Paper } from './n1paper.ts';
import { RenderFrameReason } from './render-scheduler.ts';

let renderer;

beforeEach(() => {
  renderer = {
    beginFrame: vi.fn(),
    compositeLayers: vi.fn(),
    endFrame: vi.fn(),
  };
});

// Keep the test focused on Paper's private render work-set routing.
function makeLayer(spec) {
  const shaderSource = spec.shaderSource ?? '// test static shader';
  return Object.assign({
    viewer: makeViewer(),
    lastViewer: makeViewer(),
    fullDirty: false,
    shaderSource,
    animationEnabled: scanShaderAnimationDirective(shaderSource).animationEnabled,
    fullCalls: [],
    fullRebuildSucceeds: true,
    _isFullRebuildDirty() { return this.fullDirty; },
    _isAnimationEnabled() { return this.animationEnabled; },
    _renderFullRebuild() {
      if (this.viewer.left !== this.lastViewer.left
        || this.viewer.top !== this.lastViewer.top
        || this.viewer.zoom !== this.lastViewer.zoom) this.fullDirty = true;
      this.fullCalls.push('full');
      if (!this.fullRebuildSucceeds) return false;
      this.fullDirty = false;
      return true;
    },
    setOpacity() {},
    getBrush() { return { type: 'brush' }; },
    setBrush() {},
    destroy() {},
  }, spec);
}

function paperWithLayers(specs) {
  const paper = new N1Paper({ canvas: {}, wasmUrl: '/n1paper-core.wasm' });
  paper.renderer = renderer;
  paper.wasmModule = {};
  const entries = specs.map((spec, index) => ({ id: `layer-${index}`, layer: makeLayer(spec) }));
  paper._layerManager = LayerManager.fromEntries(() => { throw new Error('unused factory'); }, entries);
  paper._createPaperLayers();
  return { paper, layers: entries.map(({ layer }) => layer) };
}

test('continuous 与 mixed 都按动画和 dirty 并集 full-rebuild，每个 Layer 最多一次', () => {
  const { paper, layers } = paperWithLayers([
    { fullDirty: true },
    { shaderSource: breathingShaderSource },
    {},
  ]);

  expect(layers[1].shaderSource).toBe(breathingShaderSource);
  expect(layers[1]._isAnimationEnabled()).toBe(true);

  paper._renderOnce(100, RenderFrameReason.Ordinary);
  expect(layers.map((layer) => layer.fullCalls)).toEqual([['full'], [], []]);

  layers.forEach((layer) => { layer.fullCalls.length = 0; });
  layers[0].fullDirty = false;
  paper._renderOnce(100, RenderFrameReason.Continuous);
  expect(layers.map((layer) => layer.fullCalls)).toEqual([[], ['full'], []]);

  layers.forEach((layer) => { layer.fullCalls.length = 0; });
  layers[0].fullDirty = true;
  layers[0].animationEnabled = true;
  paper._renderOnce(100, RenderFrameReason.Mixed);
  expect(layers.map((layer) => layer.fullCalls)).toEqual([['full'], ['full'], []]);
  expect(layers.map((layer) => layer.fullCalls.length)).toEqual([1, 1, 0]);
});

test('viewer changed 时选择全部 Layer，并仅在成功重建后确认视图快照', () => {
  const { paper, layers } = paperWithLayers([{}, {}, {}]);
  layers[1].viewer.left = 3;

  paper._renderOnce(100, RenderFrameReason.Ordinary);

  expect(layers.map((layer) => layer.fullCalls)).toEqual([['full'], ['full'], ['full']]);
  expect(renderer.beginFrame).toHaveBeenCalledWith(expect.any(Array), true);
  expect(renderer.compositeLayers).toHaveBeenCalledWith(layers);
  expect(layers.every((layer) => layer.lastViewer.left === layer.viewer.left)).toBe(true);
});

test('full-rebuild 失败保留 dirty 与旧 view 快照，后续帧可重试', () => {
  const { paper, layers } = paperWithLayers([{}, {}]);
  layers[0].viewer.left = 9;
  layers[0].fullRebuildSucceeds = false;

  paper._renderOnce(100, RenderFrameReason.Ordinary);

  expect(layers[0].fullDirty).toBe(true);
  expect(layers[0].lastViewer.left).toBe(0);
  expect(layers[1].lastViewer.left).toBe(0);
  expect(renderer.beginFrame).toHaveBeenCalledWith(expect.any(Array), true);

  layers[0].fullRebuildSucceeds = true;
  paper._renderOnce(101, RenderFrameReason.Ordinary);

  expect(layers[0].fullDirty).toBe(false);
  expect(layers[0].lastViewer.left).toBe(9);
  expect(layers[0].fullCalls).toEqual(['full', 'full']);
});
