// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { afterEach, beforeEach, expect, test, vi } from 'vitest';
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
let strokeOutput: any[];
let strokeSnapshots: any[][];

beforeEach(() => {
  strokeOutput = [];
  strokeSnapshots = [];
  eraserWidth = 0.003;
  const metadata = { acceptStrokes: true };
  const material = { getShaderMetadata: () => metadata };
  paper = {
    layers: { active: { enabled: true, getBrushMaterial: () => material } }, viewLinked: true,
    activeBrush: { baseWidth: 0.01 },
    updateActiveStrokeRange: vi.fn((start: number, points: any[]) => {
      strokeOutput.splice(start, points.length, ...points);
      strokeSnapshots.push(structuredClone(strokeOutput));
    }),
    addStrokePoint: vi.fn((point: any) => strokeOutput.push(point)),
    beginStroke: vi.fn((point: any) => { strokeOutput = [point]; }), cancelStroke: vi.fn(), endStroke: vi.fn(),
    getView: vi.fn(() => ({ zoom: 2 })), pan: vi.fn(), transformView: vi.fn(), zoomAt: vi.fn(),
  };
  machine = new InteractionMachine({ getPositionWindowMs: () => 0, paper, setCursor: vi.fn(), getEraserWidth: () => eraserWidth });
});

afterEach(() => machine.reset());

test('draw and erase share a stroke lifecycle while pan does not start a stroke', () => {
  machine.pointerDown([first], 'draw');
  machine.pointerMove([first], { ...first, x: 0.15 });
  machine.pointerEnd([], 'up');
  machine.pointerDown([first], 'erase');
  machine.pointerEnd([], 'cancel');
  machine.pointerDown([first], 'pan');
  machine.pointerMove([first], { ...first, x: 0.15 });

  expect(paper.beginStroke.mock.calls).toEqual([
    [{ x: first.x, y: first.y, radius: 0.004 }, 'draw'],
    [{ x: first.x, y: first.y, radius: 0.003 }, 'erase'],
  ]);
  expect(paper.addStrokePoint).toHaveBeenCalledOnce();
  expect(paper.addStrokePoint).toHaveBeenCalledWith({ x: 0.15, y: first.y, radius: 0.004 });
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
  expect(fast.radius).toBeCloseTo(0.0012);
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
  expect(paper.beginStroke).toHaveBeenLastCalledWith({ x: first.x, y: first.y, radius: 0.05 * 0.4 }, 'draw');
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

test.each([0, 20].flatMap(positionWindowMs =>
  ['up', 'cancel', 'second-pointer', 'disabled-layer', 'reset', 'active-end'].map(exit => ({ exit, positionWindowMs }))))(
  '$exit clears both histories before a new stroke (position window $positionWindowMs)', ({ exit, positionWindowMs }) => {
    machine = new InteractionMachine({ paper, getPositionWindowMs: () => positionWindowMs, setCursor: vi.fn(), getEraserWidth: () => eraserWidth });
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
    expect(paper.beginStroke).toHaveBeenLastCalledWith({ x: 10, y: first.y, radius: 0.004 }, 'draw');
    machine.pointerMove([next], { ...next, x: 10.008, timestampUs: 8_000 });
    const point = paper.addStrokePoint.mock.calls.at(-1)[0];
    expect(point).toMatchObject({ x: 10.008, y: first.y });
    expect(point.radius).toBeCloseTo(0.0036);
    paper.updateActiveStrokeRange.mockClear();
    const mature = { ...next, x: 10.02, timestampUs: 20_000 };
    machine.pointerMove([mature], mature);
    expect(paper.updateActiveStrokeRange).toHaveBeenCalledOnce();
    const replacement = strokeOutput;
    expect(replacement).toHaveLength(3);
    expect(replacement[0].x).toBe(next.x);
    expect(replacement[0].radius).toBeCloseTo(0.0036);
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
  for (const [point] of paper.addStrokePoint.mock.calls) expect(point.radius).toBeCloseTo(0.0036);
});

test.each([0.1, 2, 6])('keeps constant-speed radius correct and replaces only changed history (%s)', (speed) => {
  machine.pointerDown([first], 'draw');
  let output: any[] = [paper.beginStroke.mock.calls[0][0]];
  for (const [i, elapsed] of [5_000, 10_000, 20_000, 30_000, 40_000].entries()) {
    const before = output;
    const count = paper.updateActiveStrokeRange.mock.calls.length;
    const point = { ...first, x: first.x + speed * elapsed / 1_000_000, timestampUs: first.timestampUs + elapsed };
    machine.pointerMove([point], point);
    const appended = paper.addStrokePoint.mock.calls.at(-1)[0];
    if (paper.updateActiveStrokeRange.mock.calls.length > count) {
      expect(paper.updateActiveStrokeRange.mock.calls.length).toBe(count + 1);
      output = strokeOutput.slice();
      expect(output.slice(0, -1)).not.toEqual(before);
    } else output = [...output, appended];
    expect(output).toHaveLength(i + 2);
    for (const point of output) expect(point.radius).toBeCloseTo(0.004 * (1 - speed * 0.1));
    expect(output[output.length - 1]).toEqual(appended);
  }
});

test('uses path distance and preserves per-point pressure and locked width', () => {
  const origin = { ...first, x: 0, y: 0, pressure: 0 };
  machine.pointerDown([origin], 'draw');
  paper.activeBrush.baseWidth = 0.1;
  const middle = { ...origin, x: 0.02, pressure: 0.5, timestampUs: 11_000 };
  const end = { ...origin, pressure: 1, timestampUs: 21_000 };
  machine.pointerMove([middle], middle);
  machine.pointerMove([end], end);
  const [p0, p1] = strokeOutput;
  const p2 = paper.addStrokePoint.mock.calls.at(-1)[0];
  expect(paper.updateActiveStrokeRange).toHaveBeenCalledOnce();
  // A return to the origin has zero chord distance but path speed 2.
  expect(p0.radius).toBeCloseTo(0.004 * 0.8);
  expect(p1.radius).toBeCloseTo(0.007 * 0.8);
  expect(p2.radius).toBeCloseTo(0.01 * 0.8);
  expect([p0, p1, p2].map(({ x, y }: any) => [x, y])).toEqual([[0, 0], [0.02, 0], [0, 0]]);
  expect(origin.pressure).toBe(0);
});

test('revises the moving tail repeatedly while freezing points outside the window', () => {
  const origin = { ...first, x: 0, timestampUs: 0 };
  machine.pointerDown([origin], 'draw');
  for (const [x, timestampUs] of [[0.01, 10_000], [0.04, 20_000], [0.09, 30_000], [0.10, 40_000]]) {
    const point = { ...origin, x, timestampUs };
    machine.pointerMove([point], point);
  }
  const snapshots = strokeSnapshots;
  expect(snapshots).toHaveLength(4);
  expect(snapshots[0][0].radius).toBeCloseTo(0.0036); // available 10ms is enough
  expect(snapshots[1][0].radius).toBeCloseTo(0.0032); // window speed 2
  expect(snapshots[1][1].radius).toBeCloseTo(0.0034); // online 1 blended halfway to 2
  expect(snapshots[2][0]).toEqual(snapshots[1][0]); // frozen after leaving
  expect(snapshots[2][1].radius).toBeCloseTo(0.0024); // window speed 4
  expect(snapshots[2][2].radius).toBeCloseTo(0.0028); // online 2 blended halfway to 4
  expect(snapshots[3][1]).toEqual(snapshots[2][1]);
  expect(snapshots[3][2].radius).toBeCloseTo(0.0028);
  expect(snapshots[3][3].radius).toBeCloseTo(0.0026); // online 4 blended halfway to 3
  expect(snapshots[3].at(-1)).toEqual(paper.addStrokePoint.mock.calls.at(-1)[0]);
});

test('clips window distance at the boundary without inserting or changing samples', () => {
  const origin = { ...first, x: 0, timestampUs: 0 };
  machine.pointerDown([origin], 'draw');
  const middle = { ...origin, x: 0.01, timestampUs: 10_000 };
  const end = { ...origin, x: 0.1, timestampUs: 25_000 };
  machine.pointerMove([middle], middle);
  const before = structuredClone(strokeOutput);
  machine.pointerMove([end], end);
  const points = strokeOutput;
  expect(points[0]).toEqual(before[0]);
  // Only 5ms of the first segment and all 15ms of the next: .095 / .020 = 4.75.
  expect(points[1].radius).toBeCloseTo(0.004 * (1 - (1 * 0.25 + 4.75 * 0.75) * 0.1));
  expect(points.map(({ x }: any) => x)).toEqual([0, 0.01, 0.1]);
  expect(points[2]).toEqual(paper.addStrokePoint.mock.calls.at(-1)[0]);
  expect(middle.timestampUs).toBe(10_000);
});

test.each([NaN, Infinity, 1_000, 0])('freezes old points at timestamp rebase and resumes on valid history (%s)', (timestampUs) => {
  machine.pointerDown([first], 'draw');
  const invalid = { ...first, x: 0.11, timestampUs };
  machine.pointerMove([invalid], invalid);
  expect(paper.updateActiveStrokeRange).not.toHaveBeenCalled();
  for (const point of [{ ...first, x: 0.12, timestampUs: 11_000 }, { ...first, x: 0.13, timestampUs: 21_000 }]) {
    machine.pointerMove([point], point);
  }
  const points = strokeOutput;
  expect(points).toHaveLength(4);
  expect(points[0]).toEqual(paper.beginStroke.mock.calls[0][0]);
  for (const point of points) expect(Number.isFinite(point.radius)).toBe(true);
  const count = paper.updateActiveStrokeRange.mock.calls.length;
  machine.pointerEnd([], 'up');
  expect(paper.updateActiveStrokeRange).toHaveBeenCalledTimes(count);
});

test('a short stroke keeps its latest revision on end; a dot has no invented speed', () => {
  machine.pointerDown([first], 'draw');
  const point = { ...first, x: 0.11, timestampUs: 11_000 };
  machine.pointerMove([point], point);
  expect(paper.updateActiveStrokeRange).toHaveBeenCalledOnce();
  expect(strokeOutput[0].radius).toBeCloseTo(0.0036);
  machine.pointerEnd([], 'up');
  expect(paper.updateActiveStrokeRange).toHaveBeenCalledOnce();
  expect(paper.endStroke).toHaveBeenCalledOnce();
  paper.updateActiveStrokeRange.mockClear();
  machine.pointerDown([first], 'draw');
  machine.pointerEnd([], 'up');
  expect(paper.updateActiveStrokeRange).not.toHaveBeenCalled();
});

test('disabled smoothing uses adjacent speeds without retrospective replacement', () => {
  machine = new InteractionMachine({ getPositionWindowMs: () => 0, paper, setCursor: vi.fn(), getEraserWidth: () => eraserWidth, getSpeedWindowMs: () => 0 });
  machine.pointerDown([first], 'draw');
  const point = { ...first, x: 0.12, timestampUs: 21_000 };
  machine.pointerMove([point], point);
  expect(paper.updateActiveStrokeRange).not.toHaveBeenCalled();
  expect(paper.addStrokePoint.mock.calls[0][0].radius).toBeCloseTo(0.0036);
});

test('locks the normalized window once per stroke', () => {
  const getSpeedWindowMs = vi.fn(() => 40);
  machine = new InteractionMachine({ getPositionWindowMs: () => 0, paper, setCursor: vi.fn(), getEraserWidth: () => eraserWidth, getSpeedWindowMs });
  machine.pointerDown([first], 'draw');
  getSpeedWindowMs.mockReturnValue(10);
  for (const [x, elapsed] of [[0.02, 20_000], [0.10, 40_000]]) {
    const point = { ...first, x: first.x + x, timestampUs: first.timestampUs + elapsed };
    machine.pointerMove([point], point);
  }
  expect(paper.updateActiveStrokeRange).toHaveBeenCalledTimes(2);
  expect(strokeOutput[0].radius).toBeCloseTo(0.003);
  expect(getSpeedWindowMs).toHaveBeenCalledOnce();
});

test('erase never replaces even after the draw window would mature', () => {
  machine.pointerDown([first], 'erase');
  const point = { ...first, x: 0.9, timestampUs: 101_000 };
  machine.pointerMove([point], point);
  expect(paper.updateActiveStrokeRange).not.toHaveBeenCalled();
  expect(paper.addStrokePoint).toHaveBeenCalledWith({ x: point.x, y: point.y, radius: eraserWidth });
});

test('invalid window settings use the same default for estimator and revisions', () => {
  machine = new InteractionMachine({ getPositionWindowMs: () => 0, paper, setCursor: vi.fn(), getEraserWidth: () => eraserWidth, getSpeedWindowMs: () => NaN });
  machine.pointerDown([first], 'draw');
  const point = { ...first, x: 0.12, timestampUs: 21_000 };
  machine.pointerMove([point], point);
  expect(paper.updateActiveStrokeRange).toHaveBeenCalledOnce();
  expect(strokeOutput[0].radius).toBeCloseTo(0.0036);
});

test('an invalid origin stays fixed while later valid points may be revised', () => {
  const origin = { ...first, timestampUs: NaN };
  machine.pointerDown([origin], 'draw');
  for (const [x, timestampUs] of [[0.11, 1_000], [0.12, 11_000], [0.13, 21_000]]) {
    const point = { ...first, x, timestampUs };
    machine.pointerMove([point], point);
  }
  expect(paper.updateActiveStrokeRange.mock.calls.length).toBeGreaterThanOrEqual(1);
  expect(paper.updateActiveStrokeRange.mock.calls.length).toBeLessThanOrEqual(2);
  const points = strokeOutput;
  expect(points[0]).toEqual(paper.beginStroke.mock.calls[0][0]);
  expect(points[1].radius).toBeCloseTo(0.0036);
});

test('merges simultaneous position and radius hindsight into one replacement per sample', () => {
  machine = new InteractionMachine({ paper, setCursor: vi.fn(), getEraserWidth: () => eraserWidth });
  const inputs = [0, 1, 2, 3, 4].map(i => ({ ...first, x: i * 0.001,
    y: i % 2 ? -0.002 : 0.002, timestampUs: i * 5000 }));
  machine.pointerDown([inputs[0]], 'draw');
  for (const input of inputs.slice(1)) {
    paper.updateActiveStrokeRange.mockClear();
    machine.pointerMove([input], input);
    expect(paper.updateActiveStrokeRange).toHaveBeenCalledOnce();
    const output = strokeOutput;
    expect(output.at(-1)).toEqual(paper.addStrokePoint.mock.calls.at(-1)[0]);
    expect(output[0].radius).toBeLessThan(0.004);
    if (output.length >= 3) expect(output[1].y).not.toBe(inputs[1].y);
    expect(paper.addStrokePoint.mock.invocationCallOrder.at(-1))
      .toBeLessThan(paper.updateActiveStrokeRange.mock.invocationCallOrder[0]);
  }
  const calls = paper.updateActiveStrokeRange.mock.calls.length;
  machine.pointerEnd([], 'up');
  expect(paper.updateActiveStrokeRange).toHaveBeenCalledTimes(calls);
});

test('position hindsight still works with speed smoothing disabled', () => {
  machine = new InteractionMachine({ paper, setCursor: vi.fn(), getEraserWidth: () => eraserWidth, getSpeedWindowMs: () => 0 });
  const inputs = [0, 1, 2].map(i => ({ ...first, x: i * 0.001, y: i === 1 ? 0.01 : 0, timestampUs: i * 5000 }));
  machine.pointerDown([inputs[0]], 'draw');
  for (const input of inputs.slice(1)) machine.pointerMove([input], input);
  const output = strokeOutput;
  expect(output[0].radius).toBe(0.004);
  expect(output[1].radius).toBe(paper.addStrokePoint.mock.calls[0][0].radius);
  expect(output[1].y).toBeLessThan(inputs[1].y);
  expect(output[2]).toEqual(paper.addStrokePoint.mock.calls[1][0]);
});

test('unchanged draw geometry skips replacement and erase bypasses position fitting', () => {
  machine = new InteractionMachine({ paper, setCursor: vi.fn(), getEraserWidth: () => eraserWidth });
  machine.pointerDown([first], 'draw');
  for (let i = 1; i <= 5; i++) {
    const input = { ...first, timestampUs: first.timestampUs + i * 5000 };
    machine.pointerMove([input], input);
  }
  expect(paper.updateActiveStrokeRange).not.toHaveBeenCalled();
  machine.pointerEnd([], 'up');
  machine.pointerDown([first], 'erase');
  for (let i = 1; i <= 5; i++) {
    const input = { ...first, x: i * 0.002, y: i % 2 * 0.02, timestampUs: i * 5000 };
    machine.pointerMove([input], input);
    expect(paper.addStrokePoint).toHaveBeenLastCalledWith({ x: input.x, y: input.y, radius: eraserWidth });
  }
  expect(paper.updateActiveStrokeRange).not.toHaveBeenCalled();
});
