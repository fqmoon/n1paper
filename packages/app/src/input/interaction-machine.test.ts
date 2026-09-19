// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { beforeEach, expect, test, vi } from 'vitest';
import { InteractionMachine } from './interaction-machine';

const first = {
  id: 1,
  type: 'pointerdown',
  x: 0.1,
  y: -0.1,
  pressure: -1,
  tilt: -1,
  ori: -1,
  timestampUs: 1_000,
  viewportSpeed: 0,
};
const second = { ...first, id: 2, x: 0.2 };

let paper: any;
let eraserBrush: object;
let machine: InteractionMachine;

beforeEach(() => {
  paper = {
    addStrokePoint: vi.fn(), beginStroke: vi.fn(), cancelStroke: vi.fn(), endStroke: vi.fn(),
    getView: vi.fn(() => ({ zoom: 2 })), pan: vi.fn(), transformView: vi.fn(), zoomAt: vi.fn(),
  };
  eraserBrush = { type: 'eraser' };
  machine = new InteractionMachine({ paper, getEraserBrush: () => eraserBrush, setCursor: vi.fn() });
});

test('draw and erase share a stroke lifecycle while pan does not start a stroke', () => {
  machine.pointerDown([first], 'draw');
  machine.pointerMove([first], { ...first, x: 0.15 });
  machine.pointerEnd([], 'up');
  machine.pointerDown([first], 'erase');
  machine.pointerEnd([], 'cancel');
  machine.pointerDown([first], 'pan');
  machine.pointerMove([first], { ...first, x: 0.15 });

  expect(paper.beginStroke.mock.calls).toEqual([[first], [first, eraserBrush]]);
  expect(paper.addStrokePoint).toHaveBeenCalledOnce();
  expect(paper.endStroke).toHaveBeenCalledOnce();
  expect(paper.cancelStroke).toHaveBeenCalledOnce();
  expect(paper.pan.mock.calls[0][0]).toBeCloseTo(0.05);
  expect(paper.pan.mock.calls[0][1]).toBe(0);
});

test('a second pointer cancels drawing and transitions through two-pointer drag', () => {
  machine.pointerDown([first], 'draw');
  machine.pointerDown([first, second], 'draw');
  machine.pointerEnd([first], 'up');
  machine.pointerMove([first], { ...first, x: 0.15 });

  expect(paper.cancelStroke).toHaveBeenCalledOnce();
  expect(paper.pan.mock.calls[0][0]).toBeCloseTo(0.05);
  expect(paper.pan.mock.calls[0][1]).toBe(0);
});

test('reset cancels an active stroke', () => {
  machine.pointerDown([first], 'erase');
  machine.reset();

  expect(paper.cancelStroke).toHaveBeenCalledOnce();
});
