// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { CanvasInput } from './canvas-input';

let canvas: HTMLCanvasElement;
let paper: any;
let input: CanvasInput;
let captured: Set<number>;

function event(type: string, properties: Record<string, unknown> = {}): Event {
  const value = new Event(type, { cancelable: true });
  Object.defineProperties(value, Object.fromEntries(Object.entries({
    pointerId: 1,
    pointerType: 'touch',
    offsetX: 20,
    offsetY: 30,
    pressure: 0.4,
    altitudeAngle: 0.5,
    azimuthAngle: 0.6,
    deltaY: 0,
    ...properties,
  }).map(([key, property]) => [key, { value: property }])));
  return value;
}

beforeEach(() => {
  canvas = document.createElement('canvas');
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 100 } as DOMRect);
  captured = new Set();
  canvas.setPointerCapture = vi.fn((id: number) => captured.add(id));
  canvas.hasPointerCapture = vi.fn((id: number) => captured.has(id));
  canvas.releasePointerCapture = vi.fn((id: number) => captured.delete(id));
  paper = {
    beginStroke: vi.fn(),
    addStrokePoint: vi.fn(),
    endStroke: vi.fn(),
    cancelStroke: vi.fn(),
    pan: vi.fn(),
    zoomAt: vi.fn(),
    transformView: vi.fn(),
    getView: vi.fn(() => ({ left: 0, top: 0, zoom: 2 })),
  };
  input = new CanvasInput({ canvas, paper });
});

afterEach(() => input.destroy());

test('draws one-pointer strokes and preserves normalized samples', () => {
  canvas.dispatchEvent(event('pointerdown'));
  canvas.dispatchEvent(event('pointermove', { offsetX: 40, offsetY: 10 }));
  canvas.dispatchEvent(event('pointerup', { offsetX: 40, offsetY: 10 }));

  expect(paper.beginStroke).toHaveBeenCalledWith(expect.objectContaining({ x: 0.1, y: -0.15, pressure: 0.4 }));
  expect(paper.addStrokePoint).toHaveBeenCalledWith(expect.objectContaining({ x: 0.2, y: -0.05 }));
  expect(paper.endStroke).toHaveBeenCalledOnce();
  expect(canvas.releasePointerCapture).toHaveBeenCalledWith(1);
});

test('cancels drawing and changes to two-pointer pan and zoom', () => {
  canvas.dispatchEvent(event('pointerdown', { pointerId: 1, offsetX: 20, offsetY: 20 }));
  canvas.dispatchEvent(event('pointerdown', { pointerId: 2, offsetX: 60, offsetY: 20 }));
  canvas.dispatchEvent(event('pointermove', { pointerId: 2, offsetX: 80, offsetY: 20 }));

  expect(paper.cancelStroke).toHaveBeenCalledOnce();
  const transform = paper.transformView.mock.calls[0][0];
  expect(transform.zoom).toBeCloseTo(3);
  expect([transform.anchorX, transform.anchorY]).toEqual([0.2, -0.1]);
  expect(transform.targetX).toBeCloseTo(0.25);
  expect(transform.targetY).toBe(-0.1);
  expect(paper.zoomAt).not.toHaveBeenCalled();
  expect(paper.pan).not.toHaveBeenCalled();

  canvas.dispatchEvent(event('pointerup', { pointerId: 2, offsetX: 80, offsetY: 20 }));
  canvas.dispatchEvent(event('pointermove', { pointerId: 1, offsetX: 30, offsetY: 20 }));
  const [panX, panY] = paper.pan.mock.calls.at(-1);
  expect(panX).toBeCloseTo(0.05);
  expect(panY).toBe(0);
});

test('uses Space plus one pointer for dragging and updates the cursor', () => {
  window.dispatchEvent(event('keydown', { code: 'Space' }));
  expect(canvas.style.cursor).toBe('grab');

  canvas.dispatchEvent(event('pointerdown', { offsetX: 20, offsetY: 20 }));
  canvas.dispatchEvent(event('pointermove', { offsetX: 40, offsetY: 30 }));
  expect(paper.beginStroke).not.toHaveBeenCalled();
  expect(paper.pan.mock.calls[0][0]).toBeCloseTo(0.1);
  expect(paper.pan.mock.calls[0][1]).toBeCloseTo(-0.05);
  expect(canvas.style.cursor).toBe('grabbing');

  canvas.dispatchEvent(event('pointerup'));
  window.dispatchEvent(event('keyup', { code: 'Space' }));
  expect(canvas.style.cursor).toBe('default');
});

test('cancels drawing on pointer cancellation and window blur', () => {
  canvas.dispatchEvent(event('pointerdown'));
  canvas.dispatchEvent(event('pointercancel'));
  expect(paper.cancelStroke).toHaveBeenCalledOnce();

  canvas.dispatchEvent(event('pointerdown', { pointerId: 2 }));
  window.dispatchEvent(new Event('blur'));
  expect(paper.cancelStroke).toHaveBeenCalledTimes(2);
  expect(captured.size).toBe(0);
});

test('zooms wheel input at the pointer unless drawing is active', () => {
  const wheel = event('wheel', { offsetX: 50, offsetY: 20, deltaY: 100 });
  canvas.dispatchEvent(wheel);
  expect(wheel.defaultPrevented).toBe(true);
  expect(paper.zoomAt).toHaveBeenCalledWith(2 * Math.pow(0.999, 100), 0.25, -0.1);

  canvas.dispatchEvent(event('pointerdown'));
  canvas.dispatchEvent(event('wheel', { deltaY: 100 }));
  expect(paper.zoomAt).toHaveBeenCalledOnce();
});
