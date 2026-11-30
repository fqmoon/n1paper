// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import { scanShaderParameters } from 'n1paper';
import { PAPER_BACKGROUND_SHADER_SOURCE } from './paper-background';
import { PAPER_POINTER_RING_SHADER_SOURCE } from './paper-pointer-ring';
import GHOST_PEN_SHADER_SOURCE from './shaders/ghost-pen.wgsl?raw';
import RAINBOW_SHADER_SOURCE from './shaders/rainbow.wgsl?raw';
import FALLING_LEAVES_SHADER_SOURCE from './shaders/falling-leaves.wgsl?raw';
import {
  LOGO_PAPER_ACTIVE_LAYER_INDEX,
  LOGO_PAPER_GHOST_LAYER_INDEX,
  LOGO_PAPER_INK_LAYER_INDICES,
  LOGO_PAPER_RAINBOW_LAYER_INDEX,
  newLogoPaperOptions,
  replayLogoPaperStrokes,
} from './logo-paper';

test('Logo Paper 描述为网格纸、重影笔、彩虹、水性笔和落叶特效，并选中水性笔层', () => {
  const options = newLogoPaperOptions();

  expect(options.layers).toHaveLength(5);
  expect(options.layers?.[0]).toEqual({ shaderSource: PAPER_BACKGROUND_SHADER_SOURCE });
  expect(options.layers?.[1]).toEqual({ shaderSource: GHOST_PEN_SHADER_SOURCE });
  expect(options.layers?.[2]).toEqual({ shaderSource: RAINBOW_SHADER_SOURCE });
  expect(options.layers?.[3]).toEqual({});
  expect(options.layers?.[4]).toEqual({ shaderSource: FALLING_LEAVES_SHADER_SOURCE });
  expect(options.activeLayerIndex).toBe(3);
});

test('Logo 笔画落在重影笔与彩虹层，叠放顺序为重影在下、彩虹在上，激活层保持空白', () => {
  const options = newLogoPaperOptions();
  const layers = options.layers ?? [];

  expect(LOGO_PAPER_GHOST_LAYER_INDEX).toBe(1);
  expect(LOGO_PAPER_RAINBOW_LAYER_INDEX).toBe(2);
  expect(LOGO_PAPER_GHOST_LAYER_INDEX).toBeLessThan(LOGO_PAPER_RAINBOW_LAYER_INDEX);
  expect([...LOGO_PAPER_INK_LAYER_INDICES]).toEqual([1, 2]);
  expect(LOGO_PAPER_ACTIVE_LAYER_INDEX).toBe(3);
  // The Logo Layers are the two brush Layers; the active Layer holds no Shader
  // of its own, so the user draws with the default ink.
  expect(layers[LOGO_PAPER_GHOST_LAYER_INDEX]).toEqual({ shaderSource: GHOST_PEN_SHADER_SOURCE });
  expect(layers[LOGO_PAPER_RAINBOW_LAYER_INDEX]).toEqual({ shaderSource: RAINBOW_SHADER_SOURCE });
  expect(layers[LOGO_PAPER_ACTIVE_LAYER_INDEX]).toEqual({});
});

test('Logo Paper 没有指针光圈层，落叶特效默认启用并持续动画', () => {
  const options = newLogoPaperOptions();
  const sources = (options.layers ?? []).map((layer) => layer.shaderSource);

  expect(sources).not.toContain(PAPER_POINTER_RING_SHADER_SOURCE);
  expect(sources.filter((source) => source === PAPER_BACKGROUND_SHADER_SOURCE)).toHaveLength(1);
  // Every Logo Paper Layer starts enabled: NewPaperOptions carries no disabled
  // Layers, so the leaves effect animates as soon as the Paper opens.
  const leaves = scanShaderParameters(FALLING_LEAVES_SHADER_SOURCE);
  expect(leaves.diagnostics).toEqual([]);
  expect(leaves.parameters.n1_animation_continuous).toBe(true);
});

test('重影笔与彩虹接受笔画，否则重放的 Logo 不会被画出来', () => {
  expect(scanShaderParameters(GHOST_PEN_SHADER_SOURCE).metadata.acceptStrokes).toBe(true);
  expect(scanShaderParameters(RAINBOW_SHADER_SOURCE).metadata.acceptStrokes).toBe(true);
});

test('每次返回独立的描述，调用方修改不会影响下一次新建', () => {
  const first = newLogoPaperOptions();
  first.layers = [{ shaderSource: 'caller-owned shader' }];

  expect(newLogoPaperOptions().layers).toHaveLength(5);
});

test('重放 Logo 只落在重影笔与彩虹层，并回到入口的活动层', () => {
  type Layer = { name: string };
  const layers: Layer[] = ['grid', 'ghost', 'rainbow', 'ink', 'leaves'].map((name) => ({ name }));
  const state = { active: layers[3] };
  const drawnOn: string[] = [];
  const activated: string[] = [];
  const paper = {
    layers: {
      items: layers,
      get active() { return state.active; },
      activate(layer: Layer) {
        activated.push(layer.name);
        state.active = layer;
      },
    },
    beginStroke() { drawnOn.push(state.active.name); },
    addStrokePoint() {},
    endStroke() {},
  };

  replayLogoPaperStrokes(paper);

  expect([...new Set(drawnOn)]).toEqual(['ghost', 'rainbow']);
  expect(activated).toEqual(['ghost', 'rainbow', 'ink']);
  expect(paper.layers.active).toBe(layers[3]);
});
