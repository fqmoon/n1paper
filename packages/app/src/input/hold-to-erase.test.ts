// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { HOLD_TO_ERASE_DELAY_MS, InteractionMachine } from './interaction-machine';

const origin = { id: 1, type: 'pointerdown', x: 0.1, y: -0.1, pressure: 0.5, timestampUs: 1000 };
const second = { ...origin, id: 2, x: 0.4 };
/** 6 CSS pixels on a 200px-wide canvas. */
const tolerance = 0.03;

let paper: ReturnType<typeof makePaper>;
let machine: InteractionMachine;
const eraserWidth = 0.003;
let calls: string[];

function makeLayer(enabled = true, acceptStrokes = true) {
  const metadata = { acceptStrokes };
  const material = { getShaderMetadata: vi.fn(() => metadata) };
  return { enabled, getBrushMaterial: () => material };
}

function makePaper() {
  return {
    layers: { active: makeLayer() }, viewLinked: true, activeBrush: { baseWidth: 0.01 },
    beginStroke: vi.fn((point: unknown, tool: string) => { calls.push(`begin:${tool}`); }),
    addStrokePoint: vi.fn(),
    updateActiveStrokeRange: vi.fn(),
    endStroke: vi.fn(() => { calls.push('end'); }),
    cancelStroke: vi.fn(() => { calls.push('cancel'); }),
    pan: vi.fn(), transformView: vi.fn(), zoomAt: vi.fn(), getView: () => ({ zoom: 2 }),
  };
}

function createMachine(getHoldToEraseTolerance: () => number | null = () => tolerance) {
  return new InteractionMachine({
    paper,
    setCursor: () => {},
    getEraserWidth: () => eraserWidth,
    getPositionWindowMs: () => 0,
    getHoldToEraseTolerance,
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  calls = [];
  paper = makePaper();
  machine = createMachine();
});

afterEach(() => {
  machine.reset();
  vi.useRealTimers();
});

test('converts the held stroke into an Erase gesture exactly at the delay', () => {
  machine.pointerDown([origin], 'draw');
  vi.advanceTimersByTime(HOLD_TO_ERASE_DELAY_MS - 1);
  expect(paper.cancelStroke).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(paper.cancelStroke).toHaveBeenCalledOnce();
  expect(paper.beginStroke).toHaveBeenCalledTimes(2);
  expect(paper.beginStroke).toHaveBeenLastCalledWith({ x: origin.x, y: origin.y, radius: eraserWidth }, 'erase');
  expect(calls).toEqual(['begin:draw', 'cancel', 'begin:erase']);
});

test('erases from the pen tip even after drift inside the tolerance', () => {
  machine.pointerDown([origin], 'draw');
  const drifted = { ...origin, x: origin.x + tolerance * 0.5, y: origin.y - tolerance * 0.3 };
  machine.pointerMove([drifted], drifted);
  vi.advanceTimersByTime(HOLD_TO_ERASE_DELAY_MS);
  expect(paper.beginStroke).toHaveBeenLastCalledWith({ x: drifted.x, y: drifted.y, radius: eraserWidth }, 'erase');
});

test.each(['draw-moved', 'erase', 'pan'])('does not convert a %s gesture', (kind) => {
  if (kind === 'draw-moved') {
    machine.pointerDown([origin], 'draw');
    const moved = { ...origin, x: origin.x + tolerance * 2 };
    machine.pointerMove([moved], moved);
    vi.advanceTimersByTime(HOLD_TO_ERASE_DELAY_MS);
    expect(paper.cancelStroke).not.toHaveBeenCalled();
    expect(paper.beginStroke).toHaveBeenCalledOnce();
  } else if (kind === 'erase') {
    machine.pointerDown([origin], 'erase');
    vi.advanceTimersByTime(HOLD_TO_ERASE_DELAY_MS);
    expect(paper.cancelStroke).not.toHaveBeenCalled();
    expect(paper.beginStroke).toHaveBeenCalledOnce();
    expect(paper.beginStroke).toHaveBeenCalledWith(expect.anything(), 'erase');
  } else {
    machine.pointerDown([origin], 'pan');
    vi.advanceTimersByTime(HOLD_TO_ERASE_DELAY_MS);
    expect(paper.cancelStroke).not.toHaveBeenCalled();
    expect(paper.beginStroke).not.toHaveBeenCalled();
  }
});

test('leaving the start point forfeits the conversion for the rest of the stroke', () => {
  machine.pointerDown([origin], 'draw');
  const far = { ...origin, x: origin.x + tolerance * 2 };
  machine.pointerMove([far], far);
  const back = { ...origin, x: origin.x + tolerance * 0.1 };
  machine.pointerMove([back], back);
  vi.advanceTimersByTime(HOLD_TO_ERASE_DELAY_MS * 2);
  expect(paper.cancelStroke).not.toHaveBeenCalled();
  expect(paper.beginStroke).toHaveBeenCalledOnce();
});

test('stays out of the way when the input layer reports the gesture as unavailable', () => {
  machine = createMachine(() => null);
  machine.pointerDown([origin], 'draw');
  vi.advanceTimersByTime(HOLD_TO_ERASE_DELAY_MS * 2);
  expect(paper.cancelStroke).not.toHaveBeenCalled();
  expect(paper.beginStroke).toHaveBeenCalledOnce();
});

test('rechecks the setting when the timer fires instead of trusting the armed gesture', () => {
  let tolerance: number | null = 0.03;
  machine = createMachine(() => tolerance);
  machine.pointerDown([origin], 'draw');
  tolerance = null;
  vi.advanceTimersByTime(HOLD_TO_ERASE_DELAY_MS);
  expect(paper.cancelStroke).not.toHaveBeenCalled();
  expect(paper.beginStroke).toHaveBeenCalledOnce();
});

test('abandons the conversion when the Layer stops accepting strokes during the hold', () => {
  machine.pointerDown([origin], 'draw');
  paper.layers.active = makeLayer(false);
  vi.advanceTimersByTime(HOLD_TO_ERASE_DELAY_MS);
  expect(paper.cancelStroke).not.toHaveBeenCalled();
  expect(paper.beginStroke).toHaveBeenCalledOnce();
  machine.pointerEnd([], 'up');
  // The provisional Draw preview is discarded by the blocked policy, not committed.
  expect(paper.endStroke).not.toHaveBeenCalled();
});

test.each(['up', 'cancel', 'second-pointer', 'reset', 'finish'])('never converts after %s', (kind) => {
  machine.pointerDown([origin], 'draw');
  if (kind === 'up' || kind === 'cancel') machine.pointerEnd([], kind as 'up' | 'cancel');
  if (kind === 'second-pointer') machine.pointerDown([origin, second], 'draw');
  if (kind === 'reset') machine.reset();
  if (kind === 'finish') machine.endActiveStroke();
  vi.advanceTimersByTime(HOLD_TO_ERASE_DELAY_MS * 2);
  expect(paper.beginStroke).toHaveBeenCalledOnce();
  expect(paper.beginStroke).toHaveBeenCalledWith(expect.anything(), 'draw');
});

test('a short contact still commits the ordinary dot', () => {
  machine.pointerDown([origin], 'draw');
  vi.advanceTimersByTime(HOLD_TO_ERASE_DELAY_MS - 1);
  machine.pointerEnd([], 'up');
  expect(paper.cancelStroke).not.toHaveBeenCalled();
  expect(paper.endStroke).toHaveBeenCalledOnce();
});

test('continues as an Erase gesture until the pen lifts, then commits one erase step', () => {
  machine.pointerDown([origin], 'draw');
  vi.advanceTimersByTime(HOLD_TO_ERASE_DELAY_MS);
  const moved = { ...origin, x: 0.25 };
  machine.pointerMove([moved], moved);
  expect(paper.addStrokePoint).toHaveBeenCalledWith({ x: moved.x, y: moved.y, radius: eraserWidth });
  // Erase never goes through the Draw smoothing pipeline.
  expect(paper.updateActiveStrokeRange).not.toHaveBeenCalled();
  machine.pointerEnd([], 'up');
  expect(paper.endStroke).toHaveBeenCalledOnce();
  expect(calls).toEqual(['begin:draw', 'cancel', 'begin:erase', 'end']);
  vi.advanceTimersByTime(HOLD_TO_ERASE_DELAY_MS * 2);
  expect(paper.beginStroke).toHaveBeenCalledTimes(2);
});

test('returns to the Draw tool for the next stroke', () => {
  machine.pointerDown([origin], 'draw');
  vi.advanceTimersByTime(HOLD_TO_ERASE_DELAY_MS);
  machine.pointerEnd([], 'up');
  machine.pointerDown([origin], 'draw');
  vi.advanceTimersByTime(HOLD_TO_ERASE_DELAY_MS - 1);
  expect(paper.beginStroke).toHaveBeenLastCalledWith(expect.anything(), 'draw');
});

test('leaves the machine idle when the Erase gesture cannot start', () => {
  paper.beginStroke.mockImplementationOnce(() => {}).mockImplementationOnce(() => { throw new Error('device lost'); });
  machine.pointerDown([origin], 'draw');
  expect(() => vi.advanceTimersByTime(HOLD_TO_ERASE_DELAY_MS)).toThrow('device lost');
  expect(paper.cancelStroke).toHaveBeenCalledOnce();
  // A failed conversion must not leave a half-open gesture behind.
  expect(() => machine.pointerMove([origin], origin)).not.toThrow();
  machine.pointerDown([origin], 'draw');
  expect(paper.beginStroke).toHaveBeenLastCalledWith(expect.anything(), 'draw');
});
