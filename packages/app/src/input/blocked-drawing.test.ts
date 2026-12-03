// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { BLOCKED_DRAW_DELAY_MS, InteractionMachine } from './interaction-machine';
import { CanvasInput } from './canvas-input';
import type { DrawingBlockedListener, DrawingBlockedReason } from './drawing-feedback';

const first = { id: 1, type: 'pointerdown', x: 0.1, y: -0.1, pressure: 0.5, timestampUs: 1000 };
const second = { ...first, id: 2, x: 0.3 };
let machine: InteractionMachine;
let input: CanvasInput | undefined;
let paper: ReturnType<typeof makePaper>;
let feedback: ReturnType<typeof vi.fn<DrawingBlockedListener>>;

function makeLayer(enabled = true, acceptStrokes = false) {
  const metadata = { acceptStrokes };
  const material = { getShaderMetadata: vi.fn(() => metadata) };
  return { enabled, getBrushMaterial: () => material };
}

function makePaper() {
  const events = new EventTarget();
  return {
    layers: { active: makeLayer() }, viewLinked: true, activeBrush: { baseWidth: 0.01 },
    beginStroke: vi.fn(), addStrokePoint: vi.fn(), updateActiveStrokeRange: vi.fn(),
    endStroke: vi.fn(), cancelStroke: vi.fn(), pan: vi.fn(), transformView: vi.fn(), zoomAt: vi.fn(),
    getView: () => ({ zoom: 2 }), setPointerState: vi.fn(), clearPointerState: vi.fn(),
    addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events),
    dispatchEvent: events.dispatchEvent.bind(events),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  paper = makePaper();
  feedback = vi.fn<DrawingBlockedListener>();
  machine = new InteractionMachine({ paper, setCursor: () => {}, getEraserWidth: () => 0.01, onDrawingBlocked: feedback });
});

afterEach(() => {
  input?.destroy(); input = undefined;
  machine.reset();
  vi.useRealTimers();
});

const policies: { enabled: boolean; acceptStrokes: boolean; reason: DrawingBlockedReason }[] = [
  { enabled: true, acceptStrokes: false, reason: 'shader-does-not-accept-strokes' },
  { enabled: false, acceptStrokes: true, reason: 'layer-disabled' },
  { enabled: false, acceptStrokes: false, reason: 'layer-disabled' },
];

test.each(policies)('delays $reason feedback and blocks both tools without touching SDK history', ({ enabled, acceptStrokes, reason }) => {
  paper.layers.active = makeLayer(enabled, acceptStrokes);
  for (const tool of ['draw', 'erase'] as const) {
    feedback.mockClear();
    machine.pointerDown([first], tool);
    machine.pointerMove([first], first);
    vi.advanceTimersByTime(BLOCKED_DRAW_DELAY_MS - 1);
    expect(feedback).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(feedback).toHaveBeenCalledExactlyOnceWith({ reason });
    machine.pointerMove([first], first);
    vi.advanceTimersByTime(500);
    machine.pointerEnd([], 'up');
    expect(feedback).toHaveBeenCalledTimes(1);
    machine.endActiveStroke();
  }
  expect(paper.beginStroke).not.toHaveBeenCalled();
  expect(paper.addStrokePoint).not.toHaveBeenCalled();
  expect(paper.endStroke).not.toHaveBeenCalled();
  expect(paper.cancelStroke).not.toHaveBeenCalled();
});

test.each(policies)('suppresses $reason feedback for a pinch, including its remaining single finger', ({ enabled, acceptStrokes }) => {
  paper.layers.active = makeLayer(enabled, acceptStrokes);
  machine.pointerDown([first], 'draw');
  vi.advanceTimersByTime(100);
  machine.pointerDown([first, second], 'draw');
  machine.pointerMove([first, { ...second, x: 0.4 }], second);
  machine.pointerEnd([first], 'up');
  machine.pointerMove([first], { ...first, x: 0.2 });
  machine.pointerEnd([], 'up');
  vi.advanceTimersByTime(500);
  expect(feedback).not.toHaveBeenCalled();
  expect(paper.transformView).toHaveBeenCalledOnce();
  expect(paper.pan).toHaveBeenCalledOnce();
  expect(paper.beginStroke).not.toHaveBeenCalled();
});

test('keeps disabled Unlink view restrictions without mistaking a pinch for writing', () => {
  paper.layers.active = makeLayer(false, true);
  paper.viewLinked = false;
  machine.pointerDown([first], 'erase');
  machine.pointerDown([first, second], 'erase');
  machine.pointerMove([first, { ...second, x: 0.5 }], second);
  machine.pointerEnd([first], 'up');
  machine.pointerMove([first], { ...first, x: 0.2 });
  machine.wheel(first, 100);
  vi.advanceTimersByTime(500);
  expect(paper.transformView).not.toHaveBeenCalled();
  expect(paper.pan).not.toHaveBeenCalled();
  expect(paper.zoomAt).not.toHaveBeenCalled();
  expect(feedback).not.toHaveBeenCalled();
});

test('allows unlinked view operations on enabled non-stroke layers and clears late pinch feedback', () => {
  paper.viewLinked = false;
  machine.pointerDown([first], 'draw');
  vi.advanceTimersByTime(BLOCKED_DRAW_DELAY_MS);
  expect(feedback).toHaveBeenCalledTimes(1);
  machine.pointerDown([first, second], 'draw');
  expect(feedback).toHaveBeenLastCalledWith(null);
  machine.pointerMove([first, { ...second, x: 0.5 }], second);
  machine.wheel(first, 100);
  expect(paper.transformView).toHaveBeenCalledOnce();
  expect(paper.zoomAt).toHaveBeenCalledOnce();
});

test('reports a short single contact on release, but never reports cancellation or forced finish', () => {
  machine.pointerDown([first], 'draw');
  machine.pointerEnd([], 'up');
  expect(feedback).toHaveBeenCalledExactlyOnceWith({ reason: 'shader-does-not-accept-strokes' });
  machine.reset(); feedback.mockClear();
  machine.pointerDown([first], 'draw');
  machine.pointerEnd([], 'cancel');
  vi.advanceTimersByTime(500);
  expect(feedback).not.toHaveBeenCalled();
  machine.pointerDown([first], 'draw');
  machine.endActiveStroke();
  vi.advanceTimersByTime(500);
  expect(feedback).not.toHaveBeenCalled();
  paper.layers.active = makeLayer(true, true);
  machine.pointerDown([first], 'draw');
  expect(paper.beginStroke).toHaveBeenCalledOnce();
});

test('rechecks identity before delayed feedback even when the Paper object is reused', () => {
  machine.pointerDown([first], 'draw');
  paper.layers.active = makeLayer();
  vi.advanceTimersByTime(500);
  expect(feedback).not.toHaveBeenCalled();
  machine.pointerEnd([], 'up');
  expect(feedback).not.toHaveBeenCalled();
});

function bindInput() {
  const canvas = document.createElement('canvas');
  canvas.width = 200; canvas.height = 100;
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 100 } as DOMRect);
  const captured = new Set<number>();
  canvas.setPointerCapture = (id) => { captured.add(id); };
  canvas.hasPointerCapture = (id) => captured.has(id);
  canvas.releasePointerCapture = (id) => { captured.delete(id); };
  input = new CanvasInput({ canvas, paper, getActiveTool: () => 'draw', getEraserWidth: () => 0.01, onDrawingBlocked: feedback });
  return (type: string, pointerId = 1, clientX = 20) => canvas.dispatchEvent(new PointerEvent(type, {
    pointerId, pointerType: 'touch', clientX, clientY: 20, buttons: type === 'pointerup' ? 0 : 1,
  }));
}

test('CanvasInput still publishes Pointer and converts real events to a pinch while writes are blocked', () => {
  const send = bindInput();
  send('pointerdown'); send('pointermove');
  // A refused press produces no stroke, so the snapshot reports NONE even though
  // the finger is down; the touch is still tracked so the pinch can take over.
  expect(paper.setPointerState).toHaveBeenCalledWith(expect.objectContaining({ device: 3, action: 0 }));
  send('pointerdown', 2, 60);
  send('pointermove', 2, 100);
  send('pointerup', 2); send('pointerup');
  vi.advanceTimersByTime(500);
  expect(paper.beginStroke).not.toHaveBeenCalled();
  expect(paper.transformView).toHaveBeenCalledOnce();
  expect(feedback).not.toHaveBeenCalled();
});

test.each(['target', 'metadata', 'enabled', 'destroy', 'finish', 'blur'] as const)('invalidates CanvasInput delayed feedback on %s', (change) => {
  const send = bindInput();
  send('pointerdown');
  if (change === 'target') paper.layers.active = makeLayer();
  if (change === 'metadata') paper.layers.active.getBrushMaterial().getShaderMetadata.mockReturnValue({ acceptStrokes: false });
  if (change === 'enabled') paper.layers.active.enabled = false;
  if (change === 'destroy') input!.destroy();
  if (change === 'finish') input!.endActiveStroke();
  if (change === 'blur') window.dispatchEvent(new Event('blur'));
  paper.dispatchEvent(new Event('contentchange'));
  vi.advanceTimersByTime(500);
  expect(feedback).not.toHaveBeenCalled();
});

test('clears a visible notice when policy changes, and unsubscribes on destroy', () => {
  const send = bindInput();
  send('pointerdown');
  vi.advanceTimersByTime(BLOCKED_DRAW_DELAY_MS);
  paper.layers.active.enabled = false;
  paper.dispatchEvent(new Event('contentchange'));
  expect(feedback).toHaveBeenLastCalledWith(null);
  input!.destroy(); feedback.mockClear();
  paper.dispatchEvent(new Event('viewchange'));
  vi.advanceTimersByTime(500);
  expect(feedback).not.toHaveBeenCalled();
});
