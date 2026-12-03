// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ToolType } from 'n1paper';

import { CanvasInput, detectPrimaryPanModifier, type PrimaryPanModifier, type PrimaryPanPlatformInfo } from './canvas-input';
import { HOLD_TO_ERASE_DELAY_MS } from './interaction-machine';

let canvas: HTMLCanvasElement;
let paper: any;
let input: CanvasInput;
let captured: Set<number>;
let activeTool: ToolType;
let eraserWidth: number;
let strokeOutput: any[];

function radius(pressure: number, speed: number, baseWidth = 0.01): number {
  return baseWidth * (pressure === -1 ? 0.4 : 0.4 + 0.6 * pressure)
    * Math.max(0.3, 1 - Math.min(speed, 7) * 0.1);
}

function event(type: string, properties: Record<string, unknown> = {}): Event {
  const value = new Event(type, { cancelable: true });
  Object.defineProperties(value, Object.fromEntries(Object.entries({
    pointerId: 1,
    pointerType: 'touch',
    button: 0,
    buttons: 0,
    clientX: 0,
    clientY: 0,
    offsetX: 20,
    offsetY: 30,
    pressure: 0.4,
    altitudeAngle: 0.5,
    azimuthAngle: 0.6,
    timeStamp: 100,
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
  strokeOutput = [];
  const events = new EventTarget();
  const metadata = { acceptStrokes: true };
  const material = { getShaderMetadata: () => metadata };
  paper = {
    layers: { active: { enabled: true, getBrushMaterial: () => material } },
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
    dispatchEvent: events.dispatchEvent.bind(events),
    viewLinked: true,
    activeBrush: { baseWidth: 0.01 },
    beginStroke: vi.fn((point: any) => { strokeOutput = [point]; }),
    updateActiveStrokeRange: vi.fn((start: number, points: any[]) => {
      strokeOutput.splice(start, points.length, ...points);
    }),
    addStrokePoint: vi.fn((point: any) => strokeOutput.push(point)),
    endStroke: vi.fn(),
    cancelStroke: vi.fn(),
    pan: vi.fn(),
    zoomAt: vi.fn(),
    transformView: vi.fn(),
    getView: vi.fn(() => ({ left: 0, top: 0, zoom: 2 })),
    setPointerState: vi.fn(),
    clearPointerState: vi.fn(),
  };
  activeTool = 'draw';
  eraserWidth = 0.003;
  canvas.width = 200;
  canvas.height = 100;
  input = new CanvasInput({ canvas, paper, getActiveTool: () => activeTool, getEraserWidth: () => eraserWidth });
});

afterEach(() => input.destroy());

test('cancels native canvas touch gestures while keeping pointer drawing active', () => {
  canvas.dispatchEvent(event('pointerdown'));
  const touchStart = new TouchEvent('touchstart', { bubbles: true, cancelable: true });
  canvas.dispatchEvent(touchStart);
  canvas.dispatchEvent(event('pointermove', { offsetX: 40, timeStamp: 110 }));
  canvas.dispatchEvent(event('pointerup'));

  expect(touchStart.defaultPrevented).toBe(true);
  expect(paper.beginStroke).toHaveBeenCalledOnce();
  expect(paper.addStrokePoint).toHaveBeenCalledOnce();
  expect(paper.endStroke).toHaveBeenCalledOnce();

  const outsideTouch = new TouchEvent('touchstart', { bubbles: true, cancelable: true });
  document.body.dispatchEvent(outsideTouch);
  expect(outsideTouch.defaultPrevented).toBe(false);

  input.destroy();
  const detachedTouch = new TouchEvent('touchstart', { cancelable: true });
  canvas.dispatchEvent(detachedTouch);
  expect(detachedTouch.defaultPrevented).toBe(false);
});

test.each(['mouse', 'touch', 'pen'].flatMap((pointerType) => ['pointerup', 'pointercancel'].map((endType) => ({ pointerType, endType }))))('ignores a consumed $pointerType operation through $endType and accepts the next pointer', ({ pointerType, endType }) => {
  const consumePress = (press: Event) => {
    press.preventDefault();
    press.stopImmediatePropagation();
  };
  canvas.addEventListener('pointerdown', consumePress, { capture: true, once: true });
  canvas.dispatchEvent(event('pointerdown', { pointerType }));
  canvas.dispatchEvent(event('pointermove', { pointerType, offsetX: 40 }));
  canvas.dispatchEvent(event(endType, { pointerType, offsetX: 60 }));

  expect(paper.beginStroke).not.toHaveBeenCalled();
  expect(paper.addStrokePoint).not.toHaveBeenCalled();
  expect(paper.endStroke).not.toHaveBeenCalled();
  expect(paper.cancelStroke).not.toHaveBeenCalled();
  expect(paper.pan).not.toHaveBeenCalled();
  expect(paper.transformView).not.toHaveBeenCalled();
  expect(canvas.setPointerCapture).not.toHaveBeenCalled();

  canvas.dispatchEvent(event('pointerdown', { pointerType }));
  canvas.dispatchEvent(event('pointerup'));
  expect(paper.beginStroke).toHaveBeenCalledOnce();
  expect(paper.endStroke).toHaveBeenCalledOnce();
});

test('draws one-pointer strokes with final radii and no input metadata sent to SDK', () => {
  canvas.dispatchEvent(event('pointerdown', { pointerType: 'pen', timeStamp: 100 }));
  canvas.dispatchEvent(event('pointermove', { pointerType: 'pen', offsetX: 40, offsetY: 10, timeStamp: 110 }));
  canvas.dispatchEvent(event('pointerup', { pointerType: 'pen', offsetX: 40, offsetY: 10, timeStamp: 120 }));

  expect(paper.beginStroke).toHaveBeenCalledWith({ x: 0.1, y: -0.15, radius: radius(0.4, 0) }, 'draw');
  expect(paper.addStrokePoint).toHaveBeenCalledOnce();
  expect(paper.addStrokePoint).toHaveBeenNthCalledWith(1, {
    x: 0.2, y: -0.05,
    radius: radius(0.4, Math.hypot(0.2 - 0.1, -0.05 - -0.15) / (110 - 100) * 1000),
  });
  expect(paper.endStroke).toHaveBeenCalledOnce();
  expect(canvas.releasePointerCapture).toHaveBeenCalledWith(1);
});

test('uses missing pressure as the baseline width and leaves the latest position raw', () => {
  canvas.dispatchEvent(event('pointerdown', { pressure: null, timeStamp: 100 }));
  canvas.dispatchEvent(event('pointermove', { pressure: null, offsetX: 22, timeStamp: 200 }));

  expect(paper.beginStroke).toHaveBeenCalledWith({ x: 0.1, y: -0.15, radius: radius(-1, 0) }, 'draw');
  expect(paper.addStrokePoint).toHaveBeenCalledWith({
    x: 0.11, y: -0.15, radius: radius(-1, (0.11 - 0.1) / 0.1),
  });
});

test('a pen scales the baseline width; mouse and touch keep the baseline', () => {
  // Touch reports a platform-specific pressure that is not comparable with a pen's,
  // so the same Brush width must not render differently on a phone and a desktop.
  for (const pointerType of ['mouse', 'touch', 'pen']) {
    paper.beginStroke.mockClear();
    canvas.dispatchEvent(event('pointerdown', { pointerType, pressure: 0.2 }));
    canvas.dispatchEvent(event('pointerup', { pointerType }));
    const expected = pointerType === 'pen' ? radius(0.2, 0) : radius(-1, 0);
    expect(paper.beginStroke).toHaveBeenLastCalledWith({ x: 0.1, y: -0.15, radius: expected }, 'draw');
  }
});

test('consumes coalesced drawing samples in order', () => {
  canvas.dispatchEvent(event('pointerdown', { offsetX: 10, offsetY: 20 }));
  const samples = [
    event('pointermove', { offsetX: 10.2, offsetY: 20.2, pressure: 0.2, timeStamp: 108 }),
    event('pointermove', { offsetX: 10.6, offsetY: 20.6, pressure: 0.4, timeStamp: 116 }),
    event('pointermove', { offsetX: 11, offsetY: 21, pressure: 0.6, timeStamp: 124 }),
  ];
  canvas.dispatchEvent(event('pointermove', {
    offsetX: 80,
    getCoalescedEvents: () => samples,
  }));
  canvas.dispatchEvent(event('pointerup', { offsetX: 90, pressure: 0, timeStamp: 132 }));

  expect(paper.addStrokePoint).toHaveBeenCalledTimes(3);
  expect(paper.updateActiveStrokeRange).toHaveBeenCalledTimes(3);
  const replacement = strokeOutput;
  expect(replacement).toHaveLength(4);
  // Raw appends retain coalesced sample order; historical derived positions may move.
  expect(replacement[1].x).not.toBe(paper.addStrokePoint.mock.calls[0][0].x);
  for (const point of replacement) expect(point.x + point.y).toBeCloseTo(-0.05, 12);
  expect(replacement[3]).toEqual(paper.addStrokePoint.mock.calls[2][0]);
  expect(paper.endStroke).toHaveBeenCalledOnce();
  const expected = [
    { x: 10.2 / 200, y: -20.2 / 200, pressure: 0.2, speed: Math.hypot(0.001, 0.001) / 0.008 },
    { x: 10.6 / 200, y: -20.6 / 200, pressure: 0.4, speed: Math.hypot(0.003, 0.003) / 0.016 },
    { x: 11 / 200, y: -21 / 200, pressure: 0.6, speed: Math.hypot(0.005, 0.005) / 0.024 },
  ];
  expected.forEach(({ x, y, pressure, speed }, i) => {
    const point = paper.addStrokePoint.mock.calls[i][0];
    expect(point).toMatchObject({ x, y });
    expect(Object.keys(point).sort()).toEqual(['radius', 'x', 'y']);
    expect(point.radius).toBeCloseTo(radius(pressure, speed));
  });
});

test.each(['mouse', 'pen', 'touch'])('stabilizes timestamp jitter for %s without changing samples', (pointerType) => {
  for (const coalesced of [false, true]) {
    for (const interval of [0.2, 15]) {
      paper.beginStroke.mockClear();
      paper.addStrokePoint.mockClear();
      const times = [100, 108, 116, 124, 124 + interval, 132 + interval];
      canvas.dispatchEvent(event('pointerdown', { pointerType, timeStamp: times[0] }));
      const samples = times.slice(1).map((timeStamp, i) => event('pointermove', {
        pointerType, timeStamp, offsetX: 20 + (i + 1) * 1.6,
      }));
      if (coalesced) canvas.dispatchEvent(event('pointermove', { getCoalescedEvents: () => samples }));
      else for (const sample of samples) canvas.dispatchEvent(sample);
      canvas.dispatchEvent(event('pointerup', { pointerType, offsetX: 100, timeStamp: 200 }));

      expect(paper.beginStroke).toHaveBeenCalledOnce();
      expect(paper.addStrokePoint).toHaveBeenCalledTimes(samples.length);
      const pressure = pointerType === 'pen' ? 0.4 : -1;
      const speed = interval === 0.2 ? 0.032 / 0.0242 : 0.016 / 0.023;
      samples.forEach((sample, i) => {
        const point = paper.addStrokePoint.mock.calls[i][0];
        expect(point).toMatchObject({ x: (20 + (i + 1) * 1.6) / 200, y: -0.15 });
        expect(Object.keys(point).sort()).toEqual(['radius', 'x', 'y']);
        expect(point.radius).toBeCloseTo(radius(pressure, i < 3 ? 1 : speed));
        expect(Math.abs(point.radius / radius(pressure, 1) - 1)).toBeLessThan(0.05);
        expect(sample.timeStamp).toBe(times[i + 1]);
      });
    }
  }
});

test.each([0, 100])('locks the current window and applies %sms on the next stroke', (nextWindowMs) => {
  input.destroy();
  let windowMs = 20;
  const getSpeedWindowMs = vi.fn(() => windowMs);
  input = new CanvasInput({ canvas, paper, getActiveTool: () => 'draw', getEraserWidth: () => eraserWidth, getSpeedWindowMs });
  const draw = () => {
    canvas.dispatchEvent(event('pointerdown', { pointerType: 'mouse', timeStamp: 100 }));
    [0.008, 0.016, 0.04, 0.064].forEach((x, i) => {
      if (i === 2) windowMs = nextWindowMs;
      canvas.dispatchEvent(event('pointermove', { pointerType: 'mouse', offsetX: 20 + x * 200, timeStamp: 108 + i * 8 }));
    });
    canvas.dispatchEvent(event('pointerup'));
    return paper.addStrokePoint.mock.calls.at(-1)[0];
  };
  const current = draw();
  expect(current.radius).toBeCloseTo(radius(-1, 7 / 3)); // The 20ms window stays locked.
  expect(getSpeedWindowMs).toHaveBeenCalledOnce();
  const next = draw();
  expect(next.radius).toBeCloseTo(radius(-1, nextWindowMs === 0 ? 3 : 2));
  expect(next.radius).not.toBeCloseTo(current.radius, 6);
  expect(next.x).toBe(current.x);
  expect(next.y).toBe(current.y);
  expect(getSpeedWindowMs).toHaveBeenCalledTimes(2);
  expect(paper.addStrokePoint).toHaveBeenCalledTimes(8);
});

test('falls back to the dispatched event when coalesced samples are empty', () => {
  canvas.dispatchEvent(event('pointerdown', { pointerType: 'pen' }));
  canvas.dispatchEvent(event('pointermove', {
    pointerType: 'pen',
    offsetX: 80,
    offsetY: 40,
    pressure: 0.7,
    timeStamp: 101,
    getCoalescedEvents: () => [],
  }));

  expect(paper.addStrokePoint).toHaveBeenCalledOnce();
  expect(paper.addStrokePoint).toHaveBeenCalledWith({
    x: 0.4, y: -0.2,
    radius: radius(0.7, Math.hypot(0.4 - 0.1, -0.2 - -0.15) * 1000),
  });
});

test('uses a finite zero speed for the first sample and non-positive time deltas', () => {
  canvas.dispatchEvent(event('pointerdown', { pointerType: 'pen', timeStamp: 100 }));
  canvas.dispatchEvent(event('pointermove', { pointerType: 'pen', offsetX: 40, timeStamp: 100 }));
  canvas.dispatchEvent(event('pointermove', { pointerType: 'pen', offsetX: 60, timeStamp: 99 }));

  expect(paper.beginStroke).toHaveBeenCalledWith({ x: 0.1, y: -0.15, radius: radius(0.4, 0) }, 'draw');
  expect(paper.addStrokePoint).toHaveBeenNthCalledWith(1, { x: 0.2, y: -0.15, radius: radius(0.4, 0) });
  expect(paper.addStrokePoint).toHaveBeenNthCalledWith(2, { x: 0.3, y: -0.15, radius: radius(0.4, 0) });
});

test.each(['mouse', 'pen', 'touch'])('ends a %s stroke at the last move without adding the pointerup position', (pointerType) => {
  canvas.dispatchEvent(event('pointerdown', { pointerType, offsetX: 20 }));
  canvas.dispatchEvent(event('pointermove', { pointerType, offsetX: 40, timeStamp: 101 }));
  canvas.dispatchEvent(event('pointerup', { pointerType, offsetX: 60, pressure: 0, timeStamp: 102 }));

  expect(paper.addStrokePoint).toHaveBeenCalledOnce();
  expect(paper.addStrokePoint).toHaveBeenCalledWith({
    x: 0.2, y: -0.15, radius: radius(pointerType === 'pen' ? 0.4 : -1, 100),
  });
  expect(paper.endStroke).toHaveBeenCalledOnce();
  expect(paper.addStrokePoint.mock.invocationCallOrder[0]).toBeLessThan(paper.endStroke.mock.invocationCallOrder[0]);
  expect(captured.size).toBe(0);
  canvas.dispatchEvent(event('pointermove', { pointerType, offsetX: 80, timeStamp: 103 }));
  expect(paper.addStrokePoint).toHaveBeenCalledOnce();
});

test.each(['mouse', 'pen', 'touch'])('%s release at the last move does not enlarge the stroke tail', (pointerType) => {
  canvas.dispatchEvent(event('pointerdown', { pointerType }));
  canvas.dispatchEvent(event('pointermove', { pointerType, offsetX: 40, timeStamp: 101 }));
  const tail = paper.addStrokePoint.mock.calls[0][0];
  canvas.dispatchEvent(event('pointerup', { pointerType, offsetX: 40, pressure: 0, timeStamp: 120 }));

  expect(paper.addStrokePoint.mock.calls).toEqual([[tail]]);
  expect(paper.endStroke).toHaveBeenCalledOnce();
});

test.each(['draw', 'erase'] as const)('%s without movement keeps only the down point even when release has a different position', (tool) => {
  activeTool = tool;
  canvas.dispatchEvent(event('pointerdown'));
  canvas.dispatchEvent(event('pointerup', { offsetX: 60, pressure: 0, timeStamp: 120 }));

  expect(paper.beginStroke).toHaveBeenCalledWith({
    x: 0.1, y: -0.15, radius: tool === 'draw' ? radius(-1, 0) : eraserWidth,
  }, tool);
  expect(paper.addStrokePoint).not.toHaveBeenCalled();
  expect(paper.endStroke).toHaveBeenCalledOnce();
  expect(captured.size).toBe(0);
});

test('ends an active stroke and resets pointer input for a forced operation', () => {
  canvas.dispatchEvent(event('pointerdown'));

  input.endActiveStroke();
  canvas.dispatchEvent(event('pointerup'));

  expect(paper.endStroke).toHaveBeenCalledOnce();
  expect(canvas.releasePointerCapture).toHaveBeenCalledWith(1);
});

test('forced stroke end releases capture even when the SDK end fails', () => {
  canvas.dispatchEvent(event('pointerdown'));
  paper.endStroke.mockImplementationOnce(() => { throw new Error('end failed'); });
  expect(() => input.endActiveStroke()).toThrow('end failed');
  expect(captured.size).toBe(0);
  input.endActiveStroke();
  expect(paper.endStroke).toHaveBeenCalledOnce();
});

test.each(['draw', 'erase'] as const)('cancels %s and changes to two-pointer pan and zoom', (tool) => {
  activeTool = tool;
  canvas.dispatchEvent(event('pointerdown', { pointerId: 1, offsetX: 20, offsetY: 20 }));
  canvas.dispatchEvent(event('pointerdown', { pointerId: 2, offsetX: 60, offsetY: 20 }));
  canvas.dispatchEvent(event('pointermove', {
    pointerId: 2,
    offsetX: 80,
    offsetY: 20,
    getCoalescedEvents: () => [
      event('pointermove', { pointerId: 2, offsetX: 70, offsetY: 20 }),
      event('pointermove', { pointerId: 2, offsetX: 75, offsetY: 20 }),
      event('pointermove', { pointerId: 2, offsetX: 80, offsetY: 20 }),
    ],
  }));

  expect(paper.cancelStroke).toHaveBeenCalledOnce();
  expect(paper.transformView).toHaveBeenCalledOnce();
  expect(paper.addStrokePoint).not.toHaveBeenCalled();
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

test.each(['draw', 'erase'] as const)('uses Space plus left mouse dragging with %s selected and updates the cursor', (tool) => {
  activeTool = tool;
  expect(canvas.style.cursor).toBe('crosshair');
  window.dispatchEvent(event('keydown', { code: 'Space' }));
  expect(canvas.style.cursor).toBe('grab');

  canvas.dispatchEvent(event('pointerdown', { pointerType: 'mouse', offsetX: 20, offsetY: 20 }));
  canvas.dispatchEvent(event('pointermove', { pointerType: 'mouse', offsetX: 40, offsetY: 30 }));
  expect(paper.beginStroke).not.toHaveBeenCalled();
  expect(paper.pan.mock.calls[0][0]).toBeCloseTo(0.1);
  expect(paper.pan.mock.calls[0][1]).toBeCloseTo(-0.05);
  expect(canvas.style.cursor).toBe('grabbing');

  canvas.dispatchEvent(event('pointerup'));
  expect(paper.addStrokePoint).not.toHaveBeenCalled();
  window.dispatchEvent(event('keyup', { code: 'Space' }));
  expect(canvas.style.cursor).toBe('crosshair');
});

test('maps mouse buttons to drawing, temporary erasing, and panning', () => {
  canvas.dispatchEvent(event('pointerdown', { pointerType: 'mouse', button: 0 }));
  canvas.dispatchEvent(event('pointermove', { pointerType: 'mouse', button: 0, offsetX: 40 }));
  canvas.dispatchEvent(event('pointerup', { pointerType: 'mouse', button: 0 }));
  expect(paper.beginStroke).toHaveBeenLastCalledWith({ x: 0.1, y: -0.15, radius: radius(-1, 0) }, 'draw');
  expect(paper.addStrokePoint).toHaveBeenCalledOnce();
  expect(paper.endStroke).toHaveBeenCalledOnce();

  eraserWidth = 0.007;
  const rightDown = event('pointerdown', { pointerId: 2, pointerType: 'mouse', button: 2 });
  canvas.dispatchEvent(rightDown);
  canvas.dispatchEvent(event('pointermove', { pointerId: 2, pointerType: 'mouse', button: 2 }));
  canvas.dispatchEvent(event('pointerup', { pointerId: 2, pointerType: 'mouse', button: 2 }));
  expect(rightDown.defaultPrevented).toBe(true);
  expect(paper.beginStroke).toHaveBeenLastCalledWith({ x: 0.1, y: -0.15, radius: 0.007 }, 'erase');
  expect(paper.endStroke).toHaveBeenCalledTimes(2);

  canvas.dispatchEvent(event('pointerdown', { pointerId: 3, pointerType: 'mouse', button: 1, offsetX: 20 }));
  canvas.dispatchEvent(event('pointermove', { pointerId: 3, pointerType: 'mouse', button: 1, offsetX: 40 }));
  canvas.dispatchEvent(event('pointerup', { pointerId: 3, pointerType: 'mouse', button: 1 }));
  expect(paper.pan).toHaveBeenCalled();
});

test('prevents the canvas context menu and ignores unsupported mouse buttons', () => {
  const contextMenu = event('contextmenu');
  canvas.dispatchEvent(contextMenu);
  canvas.dispatchEvent(event('pointerdown', { pointerType: 'mouse', button: 3 }));

  expect(contextMenu.defaultPrevented).toBe(true);
  expect(paper.beginStroke).not.toHaveBeenCalled();
  expect(canvas.setPointerCapture).not.toHaveBeenCalled();
});

test.each(['mouse', 'pen', 'touch'])('%s uses the current tool for each new stroke', (pointerType) => {
  canvas.dispatchEvent(event('pointerdown', { pointerType }));
  canvas.dispatchEvent(event('pointerup', { pointerType }));
  expect(paper.beginStroke).toHaveBeenLastCalledWith({
    x: 0.1, y: -0.15, radius: pointerType === 'pen' ? radius(0.4, 0) : radius(-1, 0),
  }, 'draw');

  activeTool = 'erase';
  paper.activeBrush = null;
  canvas.dispatchEvent(event('pointerdown', { pointerType, pointerId: 2, pressure: 0 }));
  const samples = [
    event('pointermove', { pointerType, pointerId: 2, offsetX: 40, pressure: 0, timeStamp: 101 }),
    event('pointermove', { pointerType, pointerId: 2, offsetX: 60, pressure: 1, timeStamp: 102 }),
  ];
  paper.addStrokePoint.mockClear();
  canvas.dispatchEvent(event('pointermove', { pointerType, pointerId: 2, getCoalescedEvents: () => samples }));
  canvas.dispatchEvent(event('pointerup', { pointerType, pointerId: 2, offsetX: 80, pressure: 1, timeStamp: 103 }));
  expect(paper.beginStroke).toHaveBeenLastCalledWith({ x: 0.1, y: -0.15, radius: 0.003 }, 'erase');
  expect(paper.addStrokePoint.mock.calls).toEqual([
    [{ x: 0.2, y: -0.15, radius: 0.003 }],
    [{ x: 0.3, y: -0.15, radius: 0.003 }],
  ]);

  activeTool = 'draw';
  paper.activeBrush = { baseWidth: 0.05 };
  canvas.dispatchEvent(event('pointerdown', { pointerType, pointerId: 3, pressure: null }));
  expect(paper.beginStroke).toHaveBeenLastCalledWith({
    x: 0.1, y: -0.15, radius: radius(-1, 0, 0.05),
  }, 'draw');
});

test('pen buttons still follow the selected tool, without a mouse right-button override', () => {
  canvas.dispatchEvent(event('pointerdown', { pointerType: 'pen', button: 2 }));
  expect(paper.beginStroke).toHaveBeenLastCalledWith(expect.any(Object), 'draw');
  canvas.dispatchEvent(event('pointercancel', { pointerType: 'pen' }));
  activeTool = 'erase';
  canvas.dispatchEvent(event('pointerdown', { pointerType: 'pen', button: 2 }));
  expect(paper.beginStroke).toHaveBeenLastCalledWith(expect.any(Object), 'erase');
});

test('eraser width is sampled per gesture, locked during a stroke, and independent of Brush', () => {
  activeTool = 'erase';
  const brush = paper.activeBrush;
  canvas.dispatchEvent(event('pointerdown', { pointerType: 'touch', pressure: 0 }));
  eraserWidth = 0.008;
  canvas.dispatchEvent(event('pointermove', { pointerType: 'touch', pressure: 1, offsetX: 40, timeStamp: 101 }));
  canvas.dispatchEvent(event('pointerup', { pointerType: 'touch', pressure: 1, timeStamp: 102 }));
  canvas.dispatchEvent(event('pointerdown', { pointerType: 'touch', pointerId: 2, pressure: 0 }));

  expect(paper.beginStroke.mock.calls).toEqual([
    [{ x: 0.1, y: -0.15, radius: 0.003 }, 'erase'],
    [{ x: 0.1, y: -0.15, radius: 0.008 }, 'erase'],
  ]);
  expect(paper.addStrokePoint).toHaveBeenCalledWith({ x: 0.2, y: -0.15, radius: 0.003 });
  expect(paper.activeBrush).toBe(brush);
});

test('right-button erasing does not change the selected tool', () => {
  canvas.dispatchEvent(event('pointerdown', { pointerType: 'mouse', button: 2 }));
  canvas.dispatchEvent(event('pointerup', { pointerType: 'mouse', button: 2 }));
  expect(activeTool).toBe('draw');
  canvas.dispatchEvent(event('pointerdown', { pointerType: 'mouse', button: 0 }));
  expect(paper.beginStroke.mock.calls.map((call: unknown[]) => call[1])).toEqual(['erase', 'draw']);
});

test('tool changes affect the next stroke, not the active stroke', () => {
  canvas.dispatchEvent(event('pointerdown', { pointerType: 'mouse' }));
  activeTool = 'erase';
  canvas.dispatchEvent(event('pointermove', { pointerType: 'mouse', offsetX: 40, timeStamp: 200 }));
  expect(paper.addStrokePoint).toHaveBeenLastCalledWith({
    x: 0.2, y: -0.15, radius: radius(-1, (0.2 - 0.1) / 0.1),
  });
  canvas.dispatchEvent(event('pointerup', { pointerType: 'mouse', timeStamp: 300 }));
  canvas.dispatchEvent(event('pointerdown', { pointerType: 'mouse' }));
  expect(paper.beginStroke).toHaveBeenLastCalledWith(expect.objectContaining({ radius: 0.003 }), 'erase');
  activeTool = 'draw';
  canvas.dispatchEvent(event('pointermove', { pointerType: 'mouse' }));
  expect(paper.addStrokePoint).toHaveBeenLastCalledWith(expect.objectContaining({ radius: 0.003 }));
  expect(paper.cancelStroke).not.toHaveBeenCalled();
});

test.each(['draw', 'erase'] as const)('cancels %s on pointer cancellation and window blur', (tool) => {
  activeTool = tool;
  canvas.dispatchEvent(event('pointerdown'));
  canvas.dispatchEvent(event('pointercancel', { offsetX: 40 }));
  expect(paper.cancelStroke).toHaveBeenCalledOnce();
  expect(paper.endStroke).not.toHaveBeenCalled();
  expect(paper.addStrokePoint).not.toHaveBeenCalled();

  canvas.dispatchEvent(event('pointerdown', { pointerId: 2 }));
  window.dispatchEvent(new Event('blur'));
  expect(paper.cancelStroke).toHaveBeenCalledTimes(2);
  expect(captured.size).toBe(0);
});

test.each(['draw', 'erase'] as const)('blocks %s and right-button erasing on a disabled Layer without leaving captured pointers', (tool) => {
  activeTool = tool;
  paper.layers.active.enabled = false;
  canvas.dispatchEvent(event('pointerdown'));
  canvas.dispatchEvent(event('pointermove', { offsetX: 40 }));
  canvas.dispatchEvent(event('pointerup', { offsetX: 40 }));
  canvas.dispatchEvent(event('pointerdown', { pointerId: 2, pointerType: 'mouse', button: 2 }));
  canvas.dispatchEvent(event('pointerup', { pointerId: 2, pointerType: 'mouse', button: 2 }));
  expect(paper.beginStroke).not.toHaveBeenCalled();
  expect(paper.addStrokePoint).not.toHaveBeenCalled();
  expect(captured.size).toBe(0);
  paper.layers.active.enabled = true;
  canvas.dispatchEvent(event('pointerdown', { pointerId: 3 }));
  expect(paper.beginStroke).toHaveBeenCalledOnce();
});

test('blocks independent pan, pinch, and wheel on disabled unlinked Layer, but retains pointer tracking', () => {
  paper.viewLinked = false;
  paper.layers.active.enabled = false;
  window.dispatchEvent(event('keydown', { code: 'Space' }));
  canvas.dispatchEvent(event('pointerdown', { pointerType: 'mouse', button: 0 }));
  canvas.dispatchEvent(event('pointermove', { pointerType: 'mouse', offsetX: 40 }));
  canvas.dispatchEvent(event('pointerup', { pointerType: 'mouse' }));
  canvas.dispatchEvent(event('pointerdown', { pointerId: 3, pointerType: 'mouse', button: 1 }));
  canvas.dispatchEvent(event('pointermove', { pointerId: 3, pointerType: 'mouse', button: 1, offsetX: 50 }));
  canvas.dispatchEvent(event('pointerup', { pointerId: 3, pointerType: 'mouse', button: 1 }));
  window.dispatchEvent(event('keyup', { code: 'Space' }));
  canvas.dispatchEvent(event('pointerdown', { pointerId: 4 }));
  canvas.dispatchEvent(event('pointerdown', { pointerId: 5, offsetX: 60 }));
  canvas.dispatchEvent(event('pointermove', { pointerId: 5, offsetX: 90 }));
  canvas.dispatchEvent(event('pointerup', { pointerId: 5 }));
  canvas.dispatchEvent(event('pointermove', { pointerId: 4, offsetX: 50 }));
  canvas.dispatchEvent(event('pointerup', { pointerId: 4 }));
  const wheel = event('wheel', { deltaY: 100 });
  canvas.dispatchEvent(wheel);
  expect(wheel.defaultPrevented).toBe(true);
  expect(paper.beginStroke).not.toHaveBeenCalled();
  expect(paper.pan).not.toHaveBeenCalled();
  expect(paper.transformView).not.toHaveBeenCalled();
  expect(paper.zoomAt).not.toHaveBeenCalled();
  expect(captured.size).toBe(0);
});

test('allows linked view gestures on disabled active Layer, including a two-finger start without a stroke', () => {
  paper.layers.active.enabled = false;
  canvas.dispatchEvent(event('pointerdown', { pointerId: 1 }));
  canvas.dispatchEvent(event('pointerdown', { pointerId: 2, offsetX: 60 }));
  canvas.dispatchEvent(event('pointermove', { pointerId: 2, offsetX: 90 }));
  canvas.dispatchEvent(event('pointerup', { pointerId: 2 }));
  canvas.dispatchEvent(event('pointermove', { pointerId: 1, offsetX: 30 }));
  canvas.dispatchEvent(event('pointerup', { pointerId: 1 }));
  canvas.dispatchEvent(event('pointerdown', { pointerId: 3, pointerType: 'mouse', button: 1 }));
  canvas.dispatchEvent(event('pointermove', { pointerId: 3, pointerType: 'mouse', button: 1, offsetX: 45 }));
  canvas.dispatchEvent(event('pointerup', { pointerId: 3, pointerType: 'mouse', button: 1 }));
  canvas.dispatchEvent(event('wheel', { deltaY: 100 }));
  expect(paper.beginStroke).not.toHaveBeenCalled();
  expect(paper.transformView).toHaveBeenCalled();
  expect(paper.pan).toHaveBeenCalled();
  expect(paper.zoomAt).toHaveBeenCalled();
  expect(captured.size).toBe(0);
});

test('cleans up pointer capture if stroke startup throws', () => {
  paper.beginStroke.mockImplementationOnce(() => { throw new Error('stroke failed'); });
  expect(() => input._onPointerDown(event('pointerdown') as PointerEvent)).toThrow('stroke failed');
  expect(captured.size).toBe(0);
  input.endActiveStroke();
  expect(paper.endStroke).not.toHaveBeenCalled();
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


test.each([0, 20])('locks position smoothing until the next stroke (initial window %sms)', (initialWindowMs) => {
  input.destroy();
  let windowMs = initialWindowMs;
  const getPositionWindowMs = vi.fn(() => windowMs);
  input = new CanvasInput({ canvas, paper, getActiveTool: () => 'draw', getEraserWidth: () => eraserWidth, getPositionWindowMs });
  const draw = (changeWindowMs: number) => {
    paper.updateActiveStrokeRange.mockClear();
    canvas.dispatchEvent(event('pointerdown', { pointerType: 'mouse', offsetY: 0, timeStamp: 100 }));
    windowMs = changeWindowMs;
    for (let i = 1; i <= 4; i++) {
      canvas.dispatchEvent(event('pointermove', {
        pointerType: 'mouse', offsetX: 20 + i, offsetY: i % 2 ? 4 : 0, timeStamp: 100 + i * 5,
      }));
    }
    canvas.dispatchEvent(event('pointerup'));
    const output = strokeOutput;
    expect(output[0].radius).toBeLessThan(0.01); // Thickness smoothing remains enabled.
    expect(output.at(-1)).toEqual(paper.addStrokePoint.mock.calls.at(-1)[0]);
    return output[1].y;
  };
  const nextWindowMs = initialWindowMs === 0 ? 20 : 0;
  const currentY = draw(nextWindowMs);
  expect(getPositionWindowMs).toHaveBeenCalledOnce();
  const nextY = draw(initialWindowMs);
  expect(getPositionWindowMs).toHaveBeenCalledTimes(2);
  expect(initialWindowMs === 0 ? currentY : nextY).toBe(-0.02);
  expect(initialWindowMs === 0 ? nextY : currentY).toBeGreaterThan(-0.02);
  canvas.dispatchEvent(event('pointerdown', { button: 2, pointerType: 'mouse' }));
  expect(getPositionWindowMs).toHaveBeenCalledTimes(2); // Erase bypasses the setting.
});

test('a different pointer can draw while the consumed pointer finishes', () => {
  canvas.addEventListener('pointerdown', (press) => {
    press.preventDefault();
    press.stopImmediatePropagation();
  }, { capture: true, once: true });
  canvas.dispatchEvent(event('pointerdown', { pointerId: 1 }));
  canvas.dispatchEvent(event('pointerdown', { pointerId: 2 }));
  canvas.dispatchEvent(event('pointermove', { pointerId: 1, offsetX: 80 }));
  canvas.dispatchEvent(event('pointercancel', { pointerId: 1 }));
  expect(paper.beginStroke).toHaveBeenCalledOnce();
  expect(paper.addStrokePoint).not.toHaveBeenCalled();
  expect(paper.cancelStroke).not.toHaveBeenCalled();
  canvas.dispatchEvent(event('pointermove', { pointerId: 2, offsetX: 40 }));
  canvas.dispatchEvent(event('pointerup', { pointerId: 2 }));
  expect(paper.addStrokePoint).toHaveBeenCalledOnce();
  expect(paper.endStroke).toHaveBeenCalledOnce();
  expect(captured.size).toBe(0);
});

/** The snapshot minus its tool, for tests about position and action only. */
const publishedPointer = () => {
  const state = paper.setPointerState.mock.calls.at(-1)?.[0];
  if (!state) return state;
  const { x, y, device, action } = state;
  return { x, y, device, action };
};

test('publishes a mouse hover snapshot in canvas pixels with HOVER set', () => {
  // A boundary event alone is not position evidence: the first move does it.
  canvas.dispatchEvent(event('pointerenter', { pointerType: 'mouse', clientX: 50, clientY: 25 }));
  expect(paper.setPointerState).not.toHaveBeenCalled();
  expect(paper.clearPointerState).toHaveBeenCalled();
  paper.clearPointerState.mockClear();

  canvas.dispatchEvent(event('pointermove', { pointerType: 'mouse', clientX: 50, clientY: 25 }));
  expect(publishedPointer()).toEqual({ x: 50, y: 25, device: 1, action: 1 });

  canvas.dispatchEvent(event('pointermove', { pointerType: 'mouse', clientX: 10, clientY: 40 }));
  expect(publishedPointer()).toEqual({ x: 10, y: 40, device: 1, action: 1 });
  expect(paper.clearPointerState).not.toHaveBeenCalled();

  canvas.dispatchEvent(event('pointerleave', { pointerType: 'mouse', clientX: 10, clientY: 40 }));
  expect(paper.clearPointerState).toHaveBeenCalled();
});

test('tracks hover before Drawing early-returns and keeps mouse hover off while a button is held', () => {
  // No pointerdown: Drawing would ignore this move, but the Pointer snapshot must not.
  canvas.dispatchEvent(event('pointermove', { pointerType: 'mouse', clientX: 30, clientY: 30 }));
  expect(publishedPointer()).toEqual({ x: 30, y: 30, device: 1, action: 1 });

  canvas.dispatchEvent(event('pointermove', { pointerType: 'mouse', clientX: 30, clientY: 30, buttons: 4 }));
  expect(publishedPointer()).toEqual({ x: 30, y: 30, device: 1, action: 0 });
});

test('allows a pen side button during hover and clears HOVER for tip or eraser contact', () => {
  canvas.dispatchEvent(event('pointerenter', { pointerType: 'pen', clientX: 40, clientY: 20 }));
  canvas.dispatchEvent(event('pointermove', { pointerType: 'pen', clientX: 40, clientY: 20 }));
  expect(publishedPointer()).toEqual({ x: 40, y: 20, device: 2, action: 1 });

  canvas.dispatchEvent(event('pointermove', { pointerType: 'pen', clientX: 40, clientY: 20, buttons: 2 }));
  expect(publishedPointer()).toEqual({ x: 40, y: 20, device: 2, action: 1 });

  canvas.dispatchEvent(event('pointermove', { pointerType: 'pen', clientX: 40, clientY: 20, buttons: 3 }));
  expect(publishedPointer()).toEqual({ x: 40, y: 20, device: 2, action: 0 });

  canvas.dispatchEvent(event('pointermove', { pointerType: 'pen', clientX: 40, clientY: 20, buttons: 32 }));
  expect(publishedPointer()).toEqual({ x: 40, y: 20, device: 2, action: 0 });
});

test('never invents hover for touch or unknown devices and keeps the current candidate', () => {
  // A touch that has only entered is not a valid snapshot until it contacts.
  canvas.dispatchEvent(event('pointerenter', { pointerType: 'touch', pointerId: 5, clientX: 30, clientY: 30 }));
  expect(paper.clearPointerState).toHaveBeenCalled();

  canvas.dispatchEvent(event('pointerdown', { pointerType: 'touch', pointerId: 5, buttons: 1, clientX: 30, clientY: 30 }));
  expect(publishedPointer()).toEqual({ x: 30, y: 30, device: 3, action: 2 });

  canvas.dispatchEvent(event('pointerenter', { pointerType: '', pointerId: 6, clientX: 60, clientY: 10 }));
  // Unknown maps to UNKNOWN and has no contact yet, so the touch keeps the snapshot.
  expect(publishedPointer()).toEqual({ x: 30, y: 30, device: 3, action: 2 });
});

test('keeps the captured pen as the snapshot while another touch arrives', () => {
  canvas.dispatchEvent(event('pointerdown', { pointerType: 'pen', pointerId: 1, buttons: 1, clientX: 20, clientY: 20 }));
  expect(publishedPointer()).toEqual({ x: 20, y: 20, device: 2, action: 2 });

  canvas.dispatchEvent(event('pointerdown', { pointerType: 'touch', pointerId: 2, buttons: 1, clientX: 120, clientY: 40 }));
  // The stroke was cancelled and the gesture became a view operation, while the
  // captured pen still owns the snapshot.
  expect(publishedPointer()).toEqual({ x: 20, y: 20, device: 2, action: 3 });
});

test('reports captured out-of-canvas positions without hover', () => {
  canvas.dispatchEvent(event('pointerdown', { pointerType: 'mouse', buttons: 1, clientX: 20, clientY: 20 }));
  canvas.dispatchEvent(event('pointermove', { pointerType: 'mouse', buttons: 1, clientX: 260, clientY: 140 }));
  expect(publishedPointer()).toEqual({ x: 260, y: 140, device: 1, action: 2 });
});

test('restores mouse hover after a normal release inside the canvas', () => {
  canvas.dispatchEvent(event('pointerdown', { pointerType: 'mouse', buttons: 1, clientX: 20, clientY: 20 }));
  canvas.dispatchEvent(event('pointerup', { pointerType: 'mouse', buttons: 0, clientX: 22, clientY: 24 }));
  expect(publishedPointer()).toEqual({ x: 22, y: 24, device: 1, action: 1 });
});

test('passes released pen buttons through and keeps HOVER for a held side button', () => {
  canvas.dispatchEvent(event('pointerdown', { pointerType: 'pen', buttons: 1, clientX: 20, clientY: 20 }));
  canvas.dispatchEvent(event('pointerup', { pointerType: 'pen', buttons: 2, clientX: 20, clientY: 20 }));
  expect(publishedPointer()).toEqual({ x: 20, y: 20, device: 2, action: 1 });
});

test('drops a mouse release outside the canvas instead of retaining a hover', () => {
  canvas.dispatchEvent(event('pointerdown', { pointerType: 'mouse', buttons: 1, clientX: 20, clientY: 20 }));
  canvas.dispatchEvent(event('pointerup', { pointerType: 'mouse', buttons: 0, clientX: 300, clientY: 300 }));
  expect(paper.setPointerState).not.toHaveBeenCalledWith(expect.objectContaining({ action: 1 }));
  expect(paper.clearPointerState).toHaveBeenCalled();
});

test('removes a canceled pointer without reviving hover', () => {
  canvas.dispatchEvent(event('pointerdown', { pointerType: 'pen', buttons: 1, clientX: 20, clientY: 20 }));
  canvas.dispatchEvent(event('pointercancel', { pointerType: 'pen', clientX: 20, clientY: 20 }));
  expect(paper.setPointerState).not.toHaveBeenCalledWith(expect.objectContaining({ action: 1 }));
  expect(paper.clearPointerState).toHaveBeenCalled();
});

test('treats an unexpected lost capture as a canceled interaction and drops the candidate', () => {
  canvas.dispatchEvent(event('pointerdown', { pointerType: 'pen', buttons: 1, clientX: 20, clientY: 20 }));
  canvas.dispatchEvent(event('lostpointercapture', { pointerType: 'pen', clientX: 20, clientY: 20 }));
  expect(paper.cancelStroke).toHaveBeenCalledOnce();
  expect(paper.clearPointerState).toHaveBeenCalled();
});

test('keeps hover after the lost capture that follows a normal release', () => {
  canvas.dispatchEvent(event('pointerdown', { pointerType: 'pen', buttons: 1, clientX: 20, clientY: 20 }));
  canvas.dispatchEvent(event('pointerup', { pointerType: 'pen', buttons: 0, clientX: 20, clientY: 20 }));
  canvas.dispatchEvent(event('lostpointercapture', { pointerType: 'pen', clientX: 20, clientY: 20 }));
  expect(publishedPointer()).toEqual({ x: 20, y: 20, device: 2, action: 1 });
});

test('uses only the latest event for the snapshot while Drawing consumes every coalesced sample', () => {
  canvas.dispatchEvent(event('pointerdown', { pointerType: 'pen', buttons: 1, clientX: 10, clientY: 10 }));
  paper.setPointerState.mockClear();
  const samples = [
    event('pointermove', { pointerType: 'pen', buttons: 1, clientX: 12, clientY: 12 }),
    event('pointermove', { pointerType: 'pen', buttons: 1, clientX: 16, clientY: 16 }),
  ];
  canvas.dispatchEvent(event('pointermove', { pointerType: 'pen', buttons: 1, clientX: 30, clientY: 30, getCoalescedEvents: () => samples }));

  expect(paper.setPointerState).toHaveBeenCalledOnce();
  expect(publishedPointer()).toEqual({ x: 30, y: 30, device: 2, action: 2 });
  expect(paper.addStrokePoint).toHaveBeenCalledTimes(2);
});

test('clears while the canvas has no size and republishes after a resize refresh', () => {
  canvas.dispatchEvent(event('pointermove', { pointerType: 'pen', clientX: 50, clientY: 25 }));
  expect(publishedPointer()).toEqual({ x: 50, y: 25, device: 2, action: 1 });

  canvas.width = 0;
  input.refreshPointer();
  expect(paper.clearPointerState).toHaveBeenCalled();

  canvas.width = 400;
  canvas.height = 200;
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 50 } as DOMRect);
  input.refreshPointer();
  expect(publishedPointer()).toEqual({ x: 200, y: 100, device: 2, action: 1 });
});

test('force-ending a stroke drops a still-pressed candidate instead of reviving hover', () => {
  canvas.dispatchEvent(event('pointerdown', { pointerType: 'mouse', buttons: 1, clientX: 20, clientY: 20 }));
  input.endActiveStroke();
  expect(paper.clearPointerState).toHaveBeenCalled();
  expect(paper.setPointerState).not.toHaveBeenCalledWith(expect.objectContaining({ action: 1 }));

  canvas.dispatchEvent(event('pointermove', { pointerType: 'mouse', buttons: 0, clientX: 24, clientY: 26 }));
  expect(publishedPointer()).toEqual({ x: 24, y: 26, device: 1, action: 1 });
});

test('drops a hover candidate whose position is no longer inside after a resize', () => {
  canvas.dispatchEvent(event('pointerenter', { pointerType: 'mouse', clientX: 180, clientY: 90 }));
  canvas.dispatchEvent(event('pointermove', { pointerType: 'mouse', clientX: 180, clientY: 90 }));
  expect(publishedPointer()).toEqual({ x: 180, y: 90, device: 1, action: 1 });

  // Shrinking the canvas leaves the stationary pointer outside the new rect.
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 50 } as DOMRect);
  canvas.width = 100;
  canvas.height = 50;
  paper.setPointerState.mockClear();
  paper.clearPointerState.mockClear();
  input.refreshPointer();
  expect(paper.clearPointerState).toHaveBeenCalled();
  expect(paper.setPointerState).not.toHaveBeenCalled();
});

test('clears candidates on window blur and ignores a capture-loss event afterwards', () => {
  canvas.dispatchEvent(event('pointerdown', { pointerType: 'pen', buttons: 1, clientX: 20, clientY: 20 }));
  paper.setPointerState.mockClear();
  paper.clearPointerState.mockClear();

  window.dispatchEvent(new Event('blur'));
  expect(paper.clearPointerState).toHaveBeenCalled();

  canvas.dispatchEvent(event('lostpointercapture', { pointerType: 'pen', clientX: 20, clientY: 20 }));
  expect(paper.setPointerState).not.toHaveBeenCalled();
});

test('does not call into a destroyed paper during cleanup', () => {
  paper.destroyed = true;
  paper.setPointerState.mockClear();
  paper.clearPointerState.mockClear();

  expect(() => input._reset()).not.toThrow();
  expect(paper.setPointerState).not.toHaveBeenCalled();
  expect(paper.clearPointerState).not.toHaveBeenCalled();
  paper.destroyed = false;
});

test('stops tracking and unsubscribes after destroy', () => {
  input.destroy();
  canvas.dispatchEvent(event('pointermove', { pointerType: 'pen', clientX: 50, clientY: 50 }));
  expect(paper.setPointerState).not.toHaveBeenCalled();
});

function usePrimaryModifier(primaryModifier: PrimaryPanModifier) {
  input.destroy();
  input = new CanvasInput({
    canvas,
    paper,
    getActiveTool: () => activeTool,
    getEraserWidth: () => eraserWidth,
    primaryModifier,
  });
}

function key(type: 'keydown' | 'keyup', code: string) {
  const value = event(type, { code });
  window.dispatchEvent(value);
  return value;
}

function mouse(type: string, properties: Record<string, unknown> = {}) {
  canvas.dispatchEvent(event(type, { pointerType: 'mouse', button: 0, ...properties }));
}

test('selects Command for Apple platforms and lets a reported platform override the legacy name', () => {
  const nav = (platform: string, reported?: string): PrimaryPanPlatformInfo =>
    ({ platform, userAgentData: reported === undefined ? undefined : { platform: reported } });
  expect(detectPrimaryPanModifier(nav('Win32', 'macOS'))).toBe('meta');
  expect(detectPrimaryPanModifier(nav('Win32', 'iOS'))).toBe('meta');
  expect(detectPrimaryPanModifier(nav('MacIntel', 'Windows'))).toBe('ctrl');
  expect(detectPrimaryPanModifier(nav('iPhone', 'Windows'))).toBe('ctrl');
  expect(detectPrimaryPanModifier(nav('iPad', 'Windows'))).toBe('ctrl');
  expect(detectPrimaryPanModifier(nav('MacIntel'))).toBe('meta');
  expect(detectPrimaryPanModifier(nav('iPhone'))).toBe('meta');
  expect(detectPrimaryPanModifier(nav('iPad'))).toBe('meta');
  expect(detectPrimaryPanModifier(nav('Linux x86_64'))).toBe('ctrl');
});

test.each([
  ['ctrl', 'ControlLeft', 'MetaLeft'],
  ['ctrl', 'ControlRight', 'MetaLeft'],
  ['meta', 'MetaLeft', 'ControlLeft'],
  ['meta', 'MetaRight', 'ControlLeft'],
] as const)('%s %s pans with the left button and %s does not', (primaryModifier, armed, idle) => {
  usePrimaryModifier(primaryModifier);
  expect(canvas.style.cursor).toBe('crosshair');
  const ignored = key('keydown', idle);
  expect(ignored.defaultPrevented).toBe(false);
  expect(canvas.style.cursor).toBe('crosshair');
  mouse('pointerdown');
  mouse('pointerup');
  expect(paper.beginStroke).toHaveBeenCalledOnce();
  expect(paper.pan).not.toHaveBeenCalled();

  paper.beginStroke.mockClear();
  const held = key('keydown', armed);
  expect(held.defaultPrevented).toBe(false);
  expect(canvas.style.cursor).toBe('grab');
  mouse('pointerdown', { offsetX: 20, offsetY: 20 });
  expect(canvas.style.cursor).toBe('grabbing');
  mouse('pointermove', { offsetX: 40, offsetY: 30 });
  expect(paper.beginStroke).not.toHaveBeenCalled();
  expect(paper.pan.mock.calls[0][0]).toBeCloseTo(0.1);
  expect(paper.pan.mock.calls[0][1]).toBeCloseTo(-0.05);
  mouse('pointerup');
  key('keyup', armed);
  expect(canvas.style.cursor).toBe('crosshair');
  expect(activeTool).toBe('draw');
});

test('keeps the primary modifier held when the other side is released, and ignores key repeat', () => {
  usePrimaryModifier('ctrl');
  key('keydown', 'ControlLeft');
  key('keydown', 'ControlLeft');
  key('keydown', 'ControlRight');
  key('keyup', 'ControlLeft');
  expect(canvas.style.cursor).toBe('grab');
  mouse('pointerdown', { offsetX: 20 });
  mouse('pointermove', { offsetX: 40 });
  expect(paper.pan).toHaveBeenCalled();
  expect(paper.beginStroke).not.toHaveBeenCalled();
  mouse('pointerup');
  key('keyup', 'ControlRight');
  expect(canvas.style.cursor).toBe('crosshair');
});

test.each(['input', 'textarea', 'contenteditable'] as const)('Space yields to a focused %s, but the primary modifier still pans', (kind) => {
  usePrimaryModifier('ctrl');
  const field = kind === 'contenteditable' ? document.createElement('div') : document.createElement(kind);
  if (kind === 'contenteditable') field.contentEditable = 'true';
  document.body.append(field);
  try {
    field.focus();
    expect(document.activeElement).toBe(field);
    const space = key('keydown', 'Space');
    expect(space.defaultPrevented).toBe(false);
    expect(canvas.style.cursor).toBe('crosshair');
    mouse('pointerdown');
    expect(paper.beginStroke).toHaveBeenCalledOnce();
    expect(paper.pan).not.toHaveBeenCalled();
    mouse('pointerup');

    paper.beginStroke.mockClear();
    key('keydown', 'ControlLeft');
    expect(canvas.style.cursor).toBe('grab');
    mouse('pointerdown', { offsetX: 20 });
    mouse('pointermove', { offsetX: 40 });
    expect(paper.beginStroke).not.toHaveBeenCalled();
    expect(paper.pan).toHaveBeenCalled();
  } finally {
    field.remove();
  }
});

test('samples the pan modifiers only when the left button goes down', () => {
  usePrimaryModifier('ctrl');
  key('keydown', 'Space');
  key('keydown', 'ControlLeft');
  key('keyup', 'Space');
  expect(canvas.style.cursor).toBe('grab');
  mouse('pointerdown', { offsetX: 20 });
  key('keyup', 'ControlLeft');
  mouse('pointermove', { offsetX: 40 });
  expect(paper.pan).toHaveBeenCalled();
  expect(paper.beginStroke).not.toHaveBeenCalled();
  mouse('pointerup');
  expect(canvas.style.cursor).toBe('crosshair');

  paper.pan.mockClear();
  mouse('pointerdown');
  key('keydown', 'ControlLeft');
  mouse('pointermove', { offsetX: 40 });
  expect(paper.beginStroke).toHaveBeenCalledOnce();
  expect(paper.pan).not.toHaveBeenCalled();
  mouse('pointerup');

  key('keydown', 'Space');
  key('keyup', 'ControlLeft');
  expect(canvas.style.cursor).toBe('grab');
  paper.beginStroke.mockClear();
  mouse('pointerdown', { offsetX: 20 });
  mouse('pointermove', { offsetX: 40 });
  expect(paper.beginStroke).not.toHaveBeenCalled();
  expect(paper.pan).toHaveBeenCalled();
});

test('primary modifier does not override the right button, middle button, touch, or pen', () => {
  usePrimaryModifier('meta');
  key('keydown', 'MetaLeft');
  canvas.dispatchEvent(event('pointerdown', { pointerId: 2, pointerType: 'mouse', button: 2 }));
  canvas.dispatchEvent(event('pointerup', { pointerId: 2, pointerType: 'mouse', button: 2 }));
  expect(paper.beginStroke).toHaveBeenLastCalledWith(expect.any(Object), 'erase');

  canvas.dispatchEvent(event('pointerdown', { pointerId: 3, pointerType: 'mouse', button: 1, offsetX: 20 }));
  canvas.dispatchEvent(event('pointermove', { pointerId: 3, pointerType: 'mouse', button: 1, offsetX: 40 }));
  canvas.dispatchEvent(event('pointerup', { pointerId: 3, pointerType: 'mouse', button: 1 }));
  expect(paper.pan).toHaveBeenCalled();

  paper.beginStroke.mockClear();
  paper.pan.mockClear();
  canvas.dispatchEvent(event('pointerdown', { pointerId: 4, pointerType: 'touch' }));
  canvas.dispatchEvent(event('pointerup', { pointerId: 4, pointerType: 'touch' }));
  canvas.dispatchEvent(event('pointerdown', { pointerId: 5, pointerType: 'pen', button: 2 }));
  canvas.dispatchEvent(event('pointerup', { pointerId: 5, pointerType: 'pen', button: 2 }));
  expect(paper.beginStroke.mock.calls.map((call: unknown[]) => call[1])).toEqual(['draw', 'draw']);
  expect(paper.pan).not.toHaveBeenCalled();
  expect(activeTool).toBe('draw');
});

test('blur clears a held primary modifier so the next left button draws', () => {
  usePrimaryModifier('ctrl');
  key('keydown', 'ControlLeft');
  expect(canvas.style.cursor).toBe('grab');
  window.dispatchEvent(new Event('blur'));
  expect(canvas.style.cursor).toBe('crosshair');
  mouse('pointerdown');
  mouse('pointermove', { offsetX: 40 });
  expect(paper.beginStroke).toHaveBeenCalledOnce();
  expect(paper.pan).not.toHaveBeenCalled();
});

test('a disabled unlinked layer still rejects primary-modifier pan', () => {
  usePrimaryModifier('ctrl');
  paper.viewLinked = false;
  paper.layers.active.enabled = false;
  key('keydown', 'ControlLeft');
  mouse('pointerdown');
  mouse('pointermove', { offsetX: 40 });
  expect(paper.pan).not.toHaveBeenCalled();
  expect(paper.beginStroke).not.toHaveBeenCalled();
});

test('wheel still zooms while the primary modifier is held', () => {
  usePrimaryModifier('ctrl');
  key('keydown', 'ControlLeft');
  const wheel = event('wheel', { offsetX: 50, offsetY: 20, deltaY: 100, ctrlKey: true });
  canvas.dispatchEvent(wheel);
  expect(wheel.defaultPrevented).toBe(true);
  expect(paper.zoomAt).toHaveBeenCalledWith(2 * Math.pow(0.999, 100), 0.25, -0.1);
  expect(paper.pan).not.toHaveBeenCalled();
});

test.each(['AltLeft', 'ShiftLeft'])('%s does not arm temporary pan', (code) => {
  usePrimaryModifier('ctrl');
  const held = key('keydown', code);
  expect(held.defaultPrevented).toBe(false);
  expect(canvas.style.cursor).toBe('crosshair');
  mouse('pointerdown', { altKey: true, shiftKey: true, metaKey: true });
  expect(paper.beginStroke).toHaveBeenCalledOnce();
  expect(paper.pan).not.toHaveBeenCalled();
});

/** Rebuilds the input with the hold-to-erase preference and fake timers for one scenario. */
function holdScenario(enabled: () => boolean, steps: (send: (type: string, properties?: Record<string, unknown>) => void) => void) {
  input.destroy();
  input = new CanvasInput({
    canvas,
    paper,
    getActiveTool: () => activeTool,
    getEraserWidth: () => eraserWidth,
    holdToEraseEnabled: enabled,
  });
  vi.useFakeTimers();
  try {
    steps((type, properties = {}) => canvas.dispatchEvent(event(type, { buttons: 1, ...properties })));
  } finally {
    vi.useRealTimers();
  }
}

test.each(['pen', 'touch', 'mouse'] as const)('a held %s contact converts the stroke into an Erase gesture', (pointerType) => {
  holdScenario(() => true, (send) => {
    send('pointerdown', { pointerType });
    vi.advanceTimersByTime(HOLD_TO_ERASE_DELAY_MS);
    expect(paper.beginStroke).toHaveBeenCalledTimes(2);
    expect(paper.beginStroke).toHaveBeenLastCalledWith({ x: 0.1, y: -0.15, radius: eraserWidth }, 'erase');
  });
});

test('measures the hold tolerance in screen pixels, not canvas units', () => {
  holdScenario(() => true, (send) => {
    send('pointerdown', { pointerType: 'pen' });
    // 4 CSS pixels of drift on a 200px-wide canvas stays inside the tolerance.
    send('pointermove', { pointerType: 'pen', offsetX: 24 });
    vi.advanceTimersByTime(HOLD_TO_ERASE_DELAY_MS);
    expect(paper.beginStroke).toHaveBeenLastCalledWith(expect.anything(), 'erase');
  });

  paper.beginStroke.mockClear();
  holdScenario(() => true, (send) => {
    send('pointerdown', { pointerType: 'pen' });
    // 10 CSS pixels of drift forfeits the conversion for this stroke.
    send('pointermove', { pointerType: 'pen', offsetX: 30 });
    vi.advanceTimersByTime(HOLD_TO_ERASE_DELAY_MS);
    expect(paper.beginStroke).toHaveBeenCalledOnce();
    expect(paper.beginStroke).toHaveBeenLastCalledWith(expect.anything(), 'draw');
  });
});

test('keeps the gesture when the App preference is off', () => {
  holdScenario(() => false, (send) => {
    send('pointerdown', { pointerType: 'pen' });
    vi.advanceTimersByTime(HOLD_TO_ERASE_DELAY_MS * 2);
    expect(paper.cancelStroke).not.toHaveBeenCalled();
    expect(paper.beginStroke).toHaveBeenCalledOnce();
    expect(paper.beginStroke).toHaveBeenLastCalledWith(expect.anything(), 'draw');
  });
});

test('a window blur drops the pending conversion with the rest of the interaction', () => {
  holdScenario(() => true, (_send) => {
    canvas.dispatchEvent(event('pointerdown', { buttons: 1, pointerType: 'pen' }));
    window.dispatchEvent(new Event('blur'));
    vi.advanceTimersByTime(HOLD_TO_ERASE_DELAY_MS * 2);
    expect(paper.cancelStroke).toHaveBeenCalledOnce();
    expect(paper.beginStroke).toHaveBeenCalledOnce();
  });
});

/** Rebuilds the input with the finger-drawing preference for one scenario. */
function fingerScenario(enabled: () => boolean) {
  input.destroy();
  input = new CanvasInput({
    canvas,
    paper,
    getActiveTool: () => activeTool,
    getEraserWidth: () => eraserWidth,
    fingerDrawingEnabled: enabled,
  });
}

test('a single finger pans instead of drawing when finger drawing is off', () => {
  fingerScenario(() => false);
  canvas.dispatchEvent(event('pointerdown', { buttons: 1, offsetX: 20, offsetY: 20 }));
  canvas.dispatchEvent(event('pointermove', { buttons: 1, offsetX: 40, offsetY: 30 }));
  canvas.dispatchEvent(event('pointerup', { buttons: 0, offsetX: 40, offsetY: 30 }));

  expect(paper.beginStroke).not.toHaveBeenCalled();
  expect(paper.addStrokePoint).not.toHaveBeenCalled();
  expect(paper.endStroke).not.toHaveBeenCalled();
  expect(paper.pan.mock.calls[0][0]).toBeCloseTo(0.1);
  expect(paper.pan.mock.calls[0][1]).toBeCloseTo(-0.05);
  expect(captured.size).toBe(0);
});

test('a single finger still draws while finger drawing is on', () => {
  fingerScenario(() => true);
  canvas.dispatchEvent(event('pointerdown', { buttons: 1 }));
  canvas.dispatchEvent(event('pointermove', { buttons: 1, offsetX: 40 }));
  canvas.dispatchEvent(event('pointerup', { buttons: 0, offsetX: 40 }));

  expect(paper.beginStroke).toHaveBeenCalledOnce();
  expect(paper.addStrokePoint).toHaveBeenCalledOnce();
  expect(paper.endStroke).toHaveBeenCalledOnce();
  expect(paper.pan).not.toHaveBeenCalled();
});

test.each(['pen', 'mouse'] as const)('%s keeps drawing when finger drawing is off', (pointerType) => {
  fingerScenario(() => false);
  canvas.dispatchEvent(event('pointerdown', { pointerType, buttons: 1 }));
  canvas.dispatchEvent(event('pointermove', { pointerType, buttons: 1, offsetX: 40 }));
  canvas.dispatchEvent(event('pointerup', { pointerType, buttons: 0, offsetX: 40 }));

  expect(paper.beginStroke).toHaveBeenCalledOnce();
  expect(paper.pan).not.toHaveBeenCalled();
});

test('two fingers keep panning and zooming while finger drawing is off', () => {
  fingerScenario(() => false);
  canvas.dispatchEvent(event('pointerdown', { pointerId: 1, buttons: 1, offsetX: 20, offsetY: 20 }));
  canvas.dispatchEvent(event('pointerdown', { pointerId: 2, buttons: 1, offsetX: 60, offsetY: 20 }));
  canvas.dispatchEvent(event('pointermove', { pointerId: 2, buttons: 1, offsetX: 80, offsetY: 20 }));

  expect(paper.beginStroke).not.toHaveBeenCalled();
  expect(paper.transformView).toHaveBeenCalledOnce();

  canvas.dispatchEvent(event('pointerup', { pointerId: 2, buttons: 0, offsetX: 80, offsetY: 20 }));
  paper.pan.mockClear();
  canvas.dispatchEvent(event('pointermove', { pointerId: 1, buttons: 1, offsetX: 40, offsetY: 20 }));
  expect(paper.pan).toHaveBeenCalled();
  expect(paper.beginStroke).not.toHaveBeenCalled();
});

test('reads the finger-drawing preference again for each press', () => {
  let enabled = true;
  fingerScenario(() => enabled);
  canvas.dispatchEvent(event('pointerdown', { buttons: 1 }));
  canvas.dispatchEvent(event('pointerup', { buttons: 0 }));
  expect(paper.beginStroke).toHaveBeenCalledOnce();
  expect(paper.pan).not.toHaveBeenCalled();

  enabled = false;
  canvas.dispatchEvent(event('pointerdown', { buttons: 1, offsetX: 20, offsetY: 20 }));
  canvas.dispatchEvent(event('pointermove', { buttons: 1, offsetX: 40, offsetY: 20 }));
  canvas.dispatchEvent(event('pointerup', { buttons: 0, offsetX: 40, offsetY: 20 }));
  expect(paper.beginStroke).toHaveBeenCalledOnce();
  expect(paper.pan).toHaveBeenCalled();
});

const publishedTool = () => {
  const state = paper.setPointerState.mock.calls.at(-1)?.[0];
  if (!state) return state;
  const { toolType, toolSize } = state;
  return { toolType, toolSize };
};

test('工具随指针快照发布：没有指针就没有工具可读', () => {
  // Nothing is published until a pointer exists; the tool has no channel of its own.
  expect(publishedTool()).toBeUndefined();

  canvas.dispatchEvent(event('pointermove', { pointerType: 'mouse', offsetX: 30, offsetY: 30 }));
  expect(publishedTool()).toEqual({ toolType: 1, toolSize: 0.01 });

  activeTool = 'erase';
  eraserWidth = 0.004;
  input.republishPointer();
  expect(publishedTool()).toEqual({ toolType: 2, toolSize: 0.004 });
});

test('right-button erase intent outranks the toolbar for the whole press', () => {
  canvas.dispatchEvent(event('pointermove', { pointerType: 'mouse', offsetX: 30, offsetY: 30 }));
  expect(publishedTool()).toEqual({ toolType: 1, toolSize: 0.01 });

  canvas.dispatchEvent(event('pointerdown', { pointerType: 'mouse', button: 2, buttons: 2, offsetX: 30, offsetY: 30 }));
  expect(publishedTool()).toEqual({ toolType: 2, toolSize: 0.003 });

  // A move carries button -1, so the intent must survive without re-deriving it.
  canvas.dispatchEvent(event('pointermove', { pointerType: 'mouse', button: -1, buttons: 2, offsetX: 35, offsetY: 30 }));
  expect(publishedTool()).toEqual({ toolType: 2, toolSize: 0.003 });

  canvas.dispatchEvent(event('pointerup', { pointerType: 'mouse', button: 2, buttons: 0, offsetX: 35, offsetY: 30 }));
  expect(publishedTool()).toEqual({ toolType: 1, toolSize: 0.01 });
});

test('a refused press still reports the tool it intended', () => {
  paper.layers.active.enabled = false;
  canvas.dispatchEvent(event('pointerdown', { pointerType: 'mouse', button: 2, buttons: 2, offsetX: 20, offsetY: 20 }));
  // The refused press is still a tracked contact with no stroke behind it.
  expect(publishedPointer()).toEqual({ x: 0, y: 0, device: 1, action: 0 });
  expect(publishedTool()).toEqual({ toolType: 2, toolSize: 0.003 });
});

test('the tool width is locked for the gesture and ignores mid-stroke changes', () => {
  activeTool = 'erase';
  eraserWidth = 0.003;
  canvas.dispatchEvent(event('pointerdown', { pointerType: 'pen', offsetX: 20, offsetY: 20 }));
  expect(publishedTool()).toEqual({ toolType: 2, toolSize: 0.003 });

  eraserWidth = 0.009;
  input.republishPointer();
  expect(publishedTool()).toEqual({ toolType: 2, toolSize: 0.003 });

  canvas.dispatchEvent(event('pointerup', { pointerType: 'pen', offsetX: 20, offsetY: 20 }));
  input.republishPointer();
  expect(publishedTool()).toEqual({ toolType: 2, toolSize: 0.009 });
});
