// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ToolType } from 'n1paper';

import { CanvasInput } from './canvas-input';
import { POINTER_EVENT_ENTER, POINTER_EVENT_MOVE, POINTER_EVENT_UP, type CanvasDiagnosticsSink } from '../diagnostics/recorder';

let canvas: HTMLCanvasElement;
let input: CanvasInput | null = null;
let recordPointerEvent: ReturnType<typeof vi.fn<CanvasDiagnosticsSink['recordPointerEvent']>>;
let recordPointerPublish: ReturnType<typeof vi.fn<CanvasDiagnosticsSink['recordPointerPublish']>>;
let recordPointerBoundary: ReturnType<typeof vi.fn<NonNullable<CanvasDiagnosticsSink['recordPointerBoundary']>>>;

function pointerEvent(type: string, properties: Record<string, unknown> = {}): Event {
  const value = new Event(type, { cancelable: true });
  Object.defineProperties(value, Object.fromEntries(Object.entries({
    pointerId: 12,
    pointerType: 'pen',
    button: 0,
    buttons: 0,
    clientX: 50,
    clientY: 40,
    offsetX: 50,
    offsetY: 40,
    pressure: 0.5,
    timeStamp: 100,
    ...properties,
  }).map(([key, property]) => [key, { value: property }])));
  return value;
}

function createPaper() {
  const events = new EventTarget();
  const metadata = { acceptStrokes: true };
  const material = { getShaderMetadata: () => metadata };
  return {
    layers: { active: { enabled: true, getBrushMaterial: () => material } },
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
    dispatchEvent: events.dispatchEvent.bind(events),
    viewLinked: true,
    activeBrush: { baseWidth: 0.01 },
    beginStroke: vi.fn(),
    updateActiveStrokeRange: vi.fn(),
    addStrokePoint: vi.fn(),
    endStroke: vi.fn(),
    cancelStroke: vi.fn(),
    pan: vi.fn(),
    zoomAt: vi.fn(),
    transformView: vi.fn(),
    getView: vi.fn(() => ({ left: 0, top: 0, zoom: 2 })),
    setPointerState: vi.fn(),
    clearPointerState: vi.fn(),
  };
}

beforeEach(() => {
  canvas = document.createElement('canvas');
  canvas.width = 400;
  canvas.height = 200;
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 100 } as DOMRect);
  canvas.setPointerCapture = vi.fn();
  canvas.hasPointerCapture = vi.fn(() => false);
  canvas.releasePointerCapture = vi.fn();
  document.body.append(canvas);
  recordPointerEvent = vi.fn<CanvasDiagnosticsSink['recordPointerEvent']>();
  recordPointerPublish = vi.fn<CanvasDiagnosticsSink['recordPointerPublish']>();
  recordPointerBoundary = vi.fn<NonNullable<CanvasDiagnosticsSink['recordPointerBoundary']>>();
  const sink: CanvasDiagnosticsSink = { recordPointerEvent, recordPointerPublish, recordPointerBoundary };
  input = new CanvasInput({
    canvas,
    paper: createPaper() as never,
    getActiveTool: () => 'draw' as ToolType,
    getEraserWidth: () => 0.003,
    diagnostics: sink,
  });
});

afterEach(() => {
  input?.destroy();
  input = null;
  canvas.remove();
});

test('records the raw hover event with its device and canvas membership', () => {
  canvas.dispatchEvent(pointerEvent('pointerenter', { clientX: 30, clientY: 20 }));
  canvas.dispatchEvent(pointerEvent('pointermove', { clientX: 60, clientY: 45 }));

  expect(recordPointerEvent).toHaveBeenNthCalledWith(1, POINTER_EVENT_ENTER, 12, 2, 0, 30, 20, true);
  expect(recordPointerEvent).toHaveBeenNthCalledWith(2, POINTER_EVENT_MOVE, 12, 2, 0, 60, 45, true);
});

test('records the publication with candidate ids and render pixels', () => {
  canvas.dispatchEvent(pointerEvent('pointerenter', { clientX: 30, clientY: 20 }));
  canvas.dispatchEvent(pointerEvent('pointermove', { clientX: 30, clientY: 20 }));

  const last = recordPointerPublish.mock.calls.at(-1);
  expect(last?.slice(0, 8)).toEqual([12, 2, 1, 30, 20, 60, 40, 1]);
  expect(Array.from(last?.[8] ?? [])).toEqual([12, -1, -1]);
});

test('records boundary detail with the target and the element under the coordinates', () => {
  canvas.dispatchEvent(pointerEvent('pointerenter', { clientX: 30, clientY: 20 }));

  const [kind, detail] = recordPointerBoundary.mock.calls.at(-1) ?? [];
  expect(kind).toBe('enter');
  expect(detail).toContain('pen id=12');
  expect(detail).toContain('@30.0,20.0');
  expect(detail).toContain('inside=yes');
  expect(detail).toContain('pressure=');
  expect(detail).toContain('tilt=');
  expect(detail).toContain('trusted=');
  expect(detail).toContain('target=canvas');
  expect(detail).toContain('related=null');
  expect(detail).toContain('hit=');
  expect(detail).not.toMatch(/[\u4e00-\u9fff]/);
});

test('records a cleared publication when the pointer leaves', () => {
  canvas.dispatchEvent(pointerEvent('pointerenter', { clientX: 30, clientY: 20 }));
  canvas.dispatchEvent(pointerEvent('pointerleave', { clientX: 30, clientY: 20 }));

  const last = recordPointerPublish.mock.calls.at(-1);
  expect(last?.[0]).toBe(-1);
  expect(last?.[5]).toBe(-1);
  expect(last?.[7]).toBe(0);
});

test('records a contact release as an up event', () => {
  canvas.dispatchEvent(pointerEvent('pointerdown', { buttons: 1 }));
  canvas.dispatchEvent(pointerEvent('pointerup', { buttons: 0 }));

  expect(recordPointerEvent).toHaveBeenCalledWith(POINTER_EVENT_UP, 12, 2, 0, 50, 40, true);
});

test('does no diagnostics work when no sink is injected', () => {
  input?.destroy();
  input = new CanvasInput({
    canvas,
    paper: createPaper() as never,
    getActiveTool: () => 'draw' as ToolType,
    getEraserWidth: () => 0.003,
  });

  expect(() => canvas.dispatchEvent(pointerEvent('pointermove'))).not.toThrow();
  expect(recordPointerEvent).not.toHaveBeenCalled();
});
