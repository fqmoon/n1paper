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
    replaceActiveStroke: vi.fn(),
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
  machine.pointerDown([{ ...first, pressure: 0 }], 'draw');
  paper.activeBrush = { baseWidth: 0.05 };
  machine.pointerMove([first], { ...first, x: 0.116, timestampUs: 9_000, pressure: 1 });
  machine.pointerMove([first], { ...first, x: 1.7, timestampUs: 17_000, pressure: -1 });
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
  machine.pointerMove([first], { ...first, x: 0.116, timestampUs: 9_000, pressure: 0 });
  machine.pointerMove([first], { ...first, x: 1.7, timestampUs: 17_000, pressure: 1 });
  expect(paper.beginStroke).toHaveBeenCalledWith({ x: first.x, y: first.y, radius: 0.003 }, 'erase');
  expect(paper.addStrokePoint.mock.calls).toEqual([
    [{ x: 0.116, y: first.y, radius: 0.003 }],
    [{ x: 1.7, y: first.y, radius: 0.003 }],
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
  machine.pointerMove([first], { ...first, pressure: 0 });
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

    const next = { ...first, x: 10, timestampUs: 0 };
    machine.pointerDown([next], 'draw');
    expect(paper.beginStroke).toHaveBeenLastCalledWith({ x: 10, y: first.y, radius: 0.01 }, 'draw');
    machine.pointerMove([next], { ...next, x: 10.008, timestampUs: 8_000 });
    const point = paper.addStrokePoint.mock.calls.at(-1)[0];
    expect(point).toMatchObject({ x: 10.008, y: first.y });
    expect(point.radius).toBeCloseTo(0.009);
    paper.replaceActiveStroke.mockClear();
    const mature = { ...next, x: 10.02, timestampUs: 20_000 };
    machine.pointerMove([mature], mature);
    expect(paper.replaceActiveStroke).toHaveBeenCalledOnce();
    const replacement = paper.replaceActiveStroke.mock.calls[0][0];
    expect(replacement).toHaveLength(3);
    expect(replacement[0].x).toBe(next.x);
    expect(replacement[0].radius).toBeCloseTo(0.009);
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

test.each([0.1, 2, 6])('backfills a constant-speed start once (%s viewport widths/s)', (speed) => {
  machine.pointerDown([first], 'draw');
  expect(paper.beginStroke).toHaveBeenCalledWith({ x: first.x, y: first.y, radius: 0.01 }, 'draw');
  for (const elapsed of [10_000, 20_000, 30_000]) {
    const point = { ...first, x: first.x + speed * elapsed / 1_000_000, timestampUs: first.timestampUs + elapsed };
    machine.pointerMove([point], point);
  }
  expect(paper.replaceActiveStroke).toHaveBeenCalledOnce();
  const points = paper.replaceActiveStroke.mock.calls[0][0];
  expect(points).toHaveLength(3);
  for (const point of points) expect(point.radius).toBeCloseTo(0.01 * (1 - speed * 0.1));
  expect(points[2]).toEqual(paper.addStrokePoint.mock.calls[1][0]);
  expect(paper.addStrokePoint).toHaveBeenCalledTimes(3);
  expect(paper.replaceActiveStroke.mock.invocationCallOrder[0]).toBeGreaterThan(paper.addStrokePoint.mock.invocationCallOrder[1]);
});

test('uses path distance and progressively blends original speeds with locked width and pressure', () => {
  const origin = { ...first, x: 0, y: 0, pressure: 0 };
  machine.pointerDown([origin], 'draw');
  paper.activeBrush.baseWidth = 0.1;
  const middle = { ...origin, x: 0.02, pressure: 0.5, timestampUs: 11_000 };
  const end = { ...origin, pressure: 1, timestampUs: 21_000 };
  machine.pointerMove([middle], middle);
  machine.pointerMove([end], end);
  const [p0, p1, p2] = paper.replaceActiveStroke.mock.calls[0][0];
  // Returning to the origin has zero chord distance but path speed 2.
  expect(p0.radius).toBeCloseTo(0.004 * 0.8);
  expect(p1.radius).toBeCloseTo(0.007 * 0.8);
  expect(p2.radius).toBeCloseTo(0.01 * 0.8);
  expect([p0, p1, p2].map(({ x, y }: any) => [x, y])).toEqual([[0, 0], [0.02, 0], [0, 0]]);
  expect(origin.pressure).toBe(0);
});

test('blends a changing startup speed and preserves an overshooting window endpoint', () => {
  machine.pointerDown([first], 'draw');
  const middle = { ...first, x: first.x + 0.01, timestampUs: 11_000 };
  const end = { ...first, x: first.x + 0.1, timestampUs: 26_000 };
  machine.pointerMove([middle], middle);
  machine.pointerMove([end], end);
  const points = paper.replaceActiveStroke.mock.calls[0][0];
  expect(points[0].radius).toBeCloseTo(0.006); // initial path speed = 4
  expect(points[1].radius).toBeCloseTo(0.0075); // t=.5, online speed=1 -> 2.5
  expect(points[2]).toEqual(paper.addStrokePoint.mock.calls[1][0]);
});

test.each([NaN, Infinity, 1_000, 0])('abandons startup after timestamp rebase (%s)', (timestampUs) => {
  machine.pointerDown([first], 'draw');
  for (const point of [{ ...first, timestampUs }, { ...first, x: 0.15, timestampUs: 51_000 }]) {
    machine.pointerMove([point], point);
  }
  expect(paper.replaceActiveStroke).not.toHaveBeenCalled();
  for (const [point] of paper.addStrokePoint.mock.calls) expect(Number.isFinite(point.radius)).toBe(true);
});

test.each(['draw', 'erase'] as const)('a short %s stroke never replaces', (tool) => {
  machine.pointerDown([first], tool);
  const point = { ...first, x: 0.11, timestampUs: 11_000 };
  machine.pointerMove([point], point);
  machine.pointerEnd([], 'up');
  expect(paper.replaceActiveStroke).not.toHaveBeenCalled();
  expect(paper.endStroke).toHaveBeenCalledOnce();
});

test('disabled smoothing uses adjacent speeds without startup replacement', () => {
  machine = new InteractionMachine({ paper, setCursor: vi.fn(), getEraserWidth: () => eraserWidth, getSpeedWindowMs: () => 0 });
  machine.pointerDown([first], 'draw');
  const point = { ...first, x: 0.12, timestampUs: 21_000 };
  machine.pointerMove([point], point);
  expect(paper.replaceActiveStroke).not.toHaveBeenCalled();
  expect(paper.addStrokePoint.mock.calls[0][0].radius).toBeCloseTo(0.009);
});

test('startup locks the normalized window once per stroke', () => {
  const getSpeedWindowMs = vi.fn(() => 40);
  machine = new InteractionMachine({ paper, setCursor: vi.fn(), getEraserWidth: () => eraserWidth, getSpeedWindowMs });
  machine.pointerDown([first], 'draw');
  getSpeedWindowMs.mockReturnValue(10);
  for (const elapsed of [20_000, 40_000]) {
    const point = { ...first, x: first.x + elapsed / 1_000_000, timestampUs: first.timestampUs + elapsed };
    machine.pointerMove([point], point);
    expect(paper.replaceActiveStroke).toHaveBeenCalledTimes(elapsed === 20_000 ? 0 : 1);
  }
  expect(getSpeedWindowMs).toHaveBeenCalledOnce();
});


test('erase never replaces even after the draw startup window would mature', () => {
  machine.pointerDown([first], 'erase');
  const point = { ...first, x: 0.9, timestampUs: 101_000 };
  machine.pointerMove([point], point);
  expect(paper.replaceActiveStroke).not.toHaveBeenCalled();
  expect(paper.addStrokePoint).toHaveBeenCalledWith({ x: point.x, y: point.y, radius: eraserWidth });
});

test('invalid window settings use the same default for estimator and startup', () => {
  machine = new InteractionMachine({ paper, setCursor: vi.fn(), getEraserWidth: () => eraserWidth, getSpeedWindowMs: () => NaN });
  machine.pointerDown([first], 'draw');
  const point = { ...first, x: 0.12, timestampUs: 21_000 };
  machine.pointerMove([point], point);
  expect(paper.replaceActiveStroke).toHaveBeenCalledOnce();
  expect(paper.replaceActiveStroke.mock.calls[0][0][0].radius).toBeCloseTo(0.009);
});

test('a stroke with no finite starting timestamp never invents a new startup origin', () => {
  const origin = { ...first, timestampUs: NaN };
  machine.pointerDown([origin], 'draw');
  for (const timestampUs of [1_000, 21_000, 41_000]) {
    const point = { ...first, x: 0.12, timestampUs };
    machine.pointerMove([point], point);
  }
  expect(paper.replaceActiveStroke).not.toHaveBeenCalled();
  for (const [point] of paper.addStrokePoint.mock.calls) expect(Number.isFinite(point.radius)).toBe(true);
});
