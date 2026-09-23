// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { beforeEach, expect, test, vi } from 'vitest';
import breathingShaderSource from '../../app/src/templates/breathing.wgsl?raw';
import { scanShaderAnimationDirective } from './shader-abi.ts';

vi.mock('./render-policy.ts', () => ({ DRAWING_RENDER_MODE: 'full-rebuild' }));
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
    incrementalCalls: [],
    redraw: false,
    _isFullRebuildDirty() { return this.fullDirty; },
    _isColorRebuildDirty() { return false; },
    _clearColorRebuildDirty() {},
    _hasActiveDrawing() { return false; },
    _isAnimationEnabled() { return this.animationEnabled; },
    _renderFullRebuild() {
      this.fullCalls.push('full');
      this.fullDirty = false;
      return true;
    },
    render(clear) { this.incrementalCalls.push(clear); },
    getNeedsRedraw() { return this.redraw; },
    setNeedsRedraw(value) { this.redraw = value; },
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

test('full-rebuild breathing animation 在 continuous 与 mixed 都走同一入口，dirty/animation union 各一次', () => {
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
  expect(layers.every((layer) => layer.incrementalCalls.length === 0)).toBe(true);

  layers.forEach((layer) => { layer.fullCalls.length = 0; });
  layers[0].fullDirty = true;
  paper._renderOnce(100, RenderFrameReason.Mixed);
  expect(layers.map((layer) => layer.fullCalls)).toEqual([['full'], ['full'], []]);
  expect(layers.map((layer) => layer.fullCalls.length)).toEqual([1, 1, 0]);
});

test('full-rebuild viewer changed 时选择全部 Layer，即使没有 dirty 或 animation', () => {
  const { paper, layers } = paperWithLayers([{}, {}, {}]);
  layers[1].viewer.left = 3;

  paper._renderOnce(100, RenderFrameReason.Ordinary);

  expect(layers.map((layer) => layer.fullCalls)).toEqual([['full'], ['full'], ['full']]);
  expect(renderer.beginFrame).toHaveBeenCalledWith(expect.any(Array), true);
  expect(renderer.compositeLayers).toHaveBeenCalledWith(layers);
});
