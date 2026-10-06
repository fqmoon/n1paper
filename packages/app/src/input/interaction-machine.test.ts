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
  timestampUs: 1_000,
  viewportSpeed: 0,
};
const second = { ...first, id: 2, x: 0.2 };

let paper: any;
let machine: InteractionMachine;
let eraserWidth: number;

beforeEach(() => {
  eraserWidth = 0.003;
  paper = {
    layers: { active: { enabled: true } }, viewLinked: true,
    activeBrush: { baseWidth: 0.01 },
    addStrokePoint: vi.fn(), beginStroke: vi.fn(), cancelStroke: vi.fn(), endStroke: vi.fn(),
    getView: vi.fn(() => ({ zoom: 2 })), pan: vi.fn(), transformView: vi.fn(), zoomAt: vi.fn(),
  };
  machine = new InteractionMachine({ paper, setCursor: vi.fn(), getEraserWidth: () => eraserWidth });
});

test('draw and erase share a stroke lifecycle while pan does not start a stroke', () => {
  machine.pointerDown([first], 'draw');
  machine.pointerMove([first], { ...first, x: 0.15 });
  machine.pointerEnd([], 'up');
  machine.pointerDown([first], 'erase');
  machine.pointerEnd([], 'cancel');
  machine.pointerDown([first], 'pan');
  machine.pointerMove([first], { ...first, x: 0.15 });

  expect(paper.beginStroke.mock.calls).toEqual([
    [{ x: first.x, y: first.y, radius: 0.01 }, 'draw'],
    [{ x: first.x, y: first.y, radius: 0.003 }, 'erase'],
  ]);
  expect(paper.addStrokePoint).toHaveBeenCalledOnce();
  expect(paper.addStrokePoint).toHaveBeenCalledWith({ x: 0.15, y: first.y, radius: 0.01 });
  expect(paper.endStroke).toHaveBeenCalledOnce();
  expect(paper.cancelStroke).toHaveBeenCalledOnce();
  expect(paper.pan.mock.calls[0][0]).toBeCloseTo(0.05);
  expect(paper.pan.mock.calls[0][1]).toBe(0);
});

test('locks the width for a stroke and calculates pressure/window-speed radius per sample', () => {
  machine.pointerDown([{ ...first, pressure: 0, viewportSpeed: 100 }], 'draw');
  paper.activeBrush = { baseWidth: 0.05 };
  machine.pointerMove([first], { ...first, x: 0.116, timestampUs: 9_000, pressure: 1, viewportSpeed: 100 });
  machine.pointerMove([first], { ...first, x: 1.7, timestampUs: 17_000, pressure: -1, viewportSpeed: 0 });
  machine.pointerEnd([], 'up');

  expect(paper.beginStroke).toHaveBeenCalledWith({ x: first.x, y: first.y, radius: 0.004 }, 'draw');
  const [normal, fast] = paper.addStrokePoint.mock.calls.map(([point]: any[]) => point);
  expect(normal).toMatchObject({ x: 0.116, y: first.y });
  expect(normal.radius).toBeCloseTo(0.008);
  expect(fast).toMatchObject({ x: 1.7, y: first.y });
  expect(fast.radius).toBeCloseTo(0.003);
  expect(paper.activeBrush.baseWidth).toBe(0.05);
});

test('erase uses the configured width without a Brush or pressure/speed effects', () => {
  paper.activeBrush = null;
  machine.pointerDown([{ ...first, pressure: 0 }], 'erase');
  paper.activeBrush = { baseWidth: 0.1 };
  machine.pointerMove([first], { ...first, viewportSpeed: 7, pressure: 0 });
  machine.pointerMove([first], { ...first, viewportSpeed: 100, pressure: 1 });
  expect(paper.beginStroke).toHaveBeenCalledWith({ x: first.x, y: first.y, radius: 0.003 }, 'erase');
  expect(paper.addStrokePoint.mock.calls).toEqual([
    [{ x: first.x, y: first.y, radius: 0.003 }],
    [{ x: first.x, y: first.y, radius: 0.003 }],
  ]);
});

test('erase never reads the active Layer Brush', () => {
  Object.defineProperty(paper, 'activeBrush', {
    get() { throw new Error('Erase must not read Brush'); },
  });
  machine.pointerDown([first], 'erase');
  machine.pointerMove([first], first);
  machine.pointerEnd([], 'up');
  expect(paper.beginStroke).toHaveBeenCalledWith({ x: first.x, y: first.y, radius: 0.003 }, 'erase');
});

test('eraser width changes apply to the next gesture and stay locked for the current one', () => {
  machine.pointerDown([first], 'erase');
  eraserWidth = 0.007;
  machine.pointerMove([first], { ...first, pressure: 0, viewportSpeed: 100 });
  machine.pointerEnd([], 'up');
  machine.pointerDown([first], 'erase');

  expect(paper.beginStroke.mock.calls.slice(-2)).toEqual([
    [{ x: first.x, y: first.y, radius: 0.003 }, 'erase'],
    [{ x: first.x, y: first.y, radius: 0.007 }, 'erase'],
  ]);
  expect(paper.addStrokePoint).toHaveBeenCalledWith({ x: first.x, y: first.y, radius: 0.003 });
  expect(paper.activeBrush).toEqual({ baseWidth: 0.01 });
});

test('the next Draw stroke uses the current Layer width', () => {
  machine.pointerDown([first], 'draw');
  machine.pointerEnd([], 'up');
  paper.activeBrush = { baseWidth: 0.05 };
  machine.pointerDown([first], 'draw');
  expect(paper.beginStroke).toHaveBeenLastCalledWith({ x: first.x, y: first.y, radius: 0.05 }, 'draw');
});

test('rejects invalid drawing pressure rather than silently encoding another radius', () => {
  expect(() => machine.pointerDown([{ ...first, pressure: 2 }], 'draw')).toThrow(/pressure/);
  expect(paper.beginStroke).not.toHaveBeenCalled();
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

test('rechecks current Layer and link state during a pan gesture', () => {
  paper.viewLinked = false;
  machine.pointerDown([first], 'pan');
  paper.layers.active.enabled = false;
  machine.pointerMove([first], { ...first, x: 0.15 });
  expect(paper.pan).not.toHaveBeenCalled();
  paper.viewLinked = true;
  machine.pointerMove([first], { ...first, x: 0.2 });
  expect(paper.pan.mock.calls[0][0]).toBeCloseTo(0.05);
});

test('reset cancels an active stroke', () => {
  machine.pointerDown([first], 'erase');
  machine.reset();

  expect(paper.cancelStroke).toHaveBeenCalledOnce();
});

test.each(['up', 'cancel', 'second-pointer', 'disabled-layer', 'reset', 'active-end'])(
  '%s clears drawing speed history before a new stroke', (exit) => {
    machine.pointerDown([first], 'draw');
    machine.pointerMove([first], { ...first, x: 0.116, timestampUs: 9_000 });
    if (exit === 'up' || exit === 'cancel') machine.pointerEnd([], exit);
    else if (exit === 'second-pointer') {
      machine.pointerDown([first, second], 'draw');
      machine.pointerEnd([first], 'up');
      machine.pointerEnd([], 'up');
    } else if (exit === 'disabled-layer') {
      paper.layers.active.enabled = false;
      machine.pointerMove([first], { ...first, x: 0.132, timestampUs: 17_000 });
      machine.pointerEnd([], 'up');
      paper.layers.active.enabled = true;
    } else if (exit === 'reset') machine.reset();
    else machine.endActiveStroke();

    const next = { ...first, x: 10, timestampUs: 0, viewportSpeed: 100 };
    machine.pointerDown([next], 'draw');
    expect(paper.beginStroke).toHaveBeenLastCalledWith({ x: 10, y: first.y, radius: 0.01 }, 'draw');
    machine.pointerMove([next], { ...next, x: 10.008, timestampUs: 8_000 });
    const point = paper.addStrokePoint.mock.calls.at(-1)[0];
    expect(point).toMatchObject({ x: 10.008, y: first.y });
    expect(point.radius).toBeCloseTo(0.009);
  },
);

test('an invalid timestamp retains the last finite radius response and then recovers', () => {
  machine.pointerDown([first], 'draw');
  for (const point of [
    { ...first, x: 0.108, timestampUs: 9_000 },
    { ...first, x: 0.116, timestampUs: 9_000 },
    { ...first, x: 0.124, timestampUs: 8_000 },
    { ...first, x: 0.132, timestampUs: 16_000 },
  ]) machine.pointerMove([point], point);
  expect(paper.addStrokePoint).toHaveBeenCalledTimes(4);
  for (const [point] of paper.addStrokePoint.mock.calls) expect(point.radius).toBeCloseTo(0.009);
});
