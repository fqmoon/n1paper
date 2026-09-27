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
  paper._layerManager = LayerManager.fromEntries(() => { throw new Error('unused factory'); }, entries);
  paper._createPaperLayers();
  return { paper, entries, layers: entries.map(({ layer }) => layer) };
}

test('每种 frame reason 都按当前 Layer 顺序全量重建，并将前层纹理传给下一层', () => {
  const { paper, layers } = paperWithLayers(['bottom', 'middle', 'top']);
  paper._layerManager.move('top', 0);
  const orderedLayers = paper._layerManager.layers;
  const reasons = [RenderFrameReason.Ordinary, RenderFrameReason.Continuous, RenderFrameReason.Mixed];

  for (const reason of reasons) {
    orderedLayers.forEach((layer) => { layer.fullCalls.length = 0; });
    renderer.endFrame.mockClear();
    renderer.getBaseTexture.mockClear();

    paper._renderOnce(100, reason);

    expect(orderedLayers.map((layer) => layer.fullCalls)).toEqual([
      [[baseTexture, 0]],
      [[orderedLayers[0].persistTex, 1]],
      [[orderedLayers[1].persistTex, 2]],
    ]);
    expect(renderer.getBaseTexture).toHaveBeenCalledOnce();
    expect(renderer.endFrame).toHaveBeenCalledWith(orderedLayers[2].persistTex);
  }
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
});
