// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import { N1Paper } from './n1paper.js';

function editor() {
  const paper = new N1Paper({ canvas: {} });
  const calls = [];
  const layer = {
    strokeStart: (...args) => calls.push(['start', ...args]),
    strokeDrawing: (...args) => calls.push(['point', ...args]),
    strokeEnd: () => true,
    strokeCancel: () => false,
    setOpacity: () => {},
    setNeedsRedraw: () => {},
  };
  paper.layers = [layer, { ...layer }];
  paper._mutableViewer = { left: 0, top: 0, zoom: 1, viewToWorld: () => {} };
  paper.activeBrush = { type: 'brush' };
  paper.requestRender = () => {};
  return { paper, calls };
}

test('N1Paper 笔画生命周期使用独立的当前 Brush 与 Layer', () => {
  const { paper, calls } = editor();
  const changes = [];
  paper.addEventListener('contentchange', (event) => changes.push(event.type));
  paper.beginStroke({ x: 0.2, y: -0.3, time: 1 });
  expect(() => paper.setActiveLayer(1)).toThrow(/stroke is active/);
  paper.addStrokePoint({ x: 0.4, y: -0.5, time: 2 });
  paper.endStroke();
  expect(calls.map(([type]) => type)).toEqual(['start', 'point']);
  expect(changes).toEqual(['contentchange']);
});

test('N1Paper 拒绝失序笔画调用和不完整样本', () => {
  const { paper } = editor();
  expect(() => paper.addStrokePoint({ x: 0, y: 0 })).toThrow(/No active stroke/);
  expect(() => paper.beginStroke({ x: 0 })).toThrow(/normalized x and y/);
});
