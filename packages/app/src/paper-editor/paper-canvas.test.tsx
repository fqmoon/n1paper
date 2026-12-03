// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { page } from 'vitest/browser';
import { act, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import type { ToolType } from 'n1paper';

import { PaperCanvas, type PaperCanvasController } from './paper-canvas';
import type { DrawingBlockedListener } from '../input/drawing-feedback';
import '../style.css';

const mocks = vi.hoisted(() => ({
  inputs: [] as {
    getActiveTool(): ToolType;
    getEraserWidth(): number;
    getSpeedWindowMs(): number;
    getPositionWindowMs(): number;
    onDrawingBlocked: DrawingBlockedListener;
    endActiveStroke: ReturnType<typeof vi.fn>;
    refreshPointer: ReturnType<typeof vi.fn>;
    republishPointer: ReturnType<typeof vi.fn>;
    destroy: ReturnType<typeof vi.fn>;
  }[],
}));

vi.mock('../input/canvas-input', () => ({
  CanvasInput: class {
    endActiveStroke = vi.fn();
    refreshPointer = vi.fn();
    republishPointer = vi.fn();
    destroy = vi.fn();
    constructor({ getActiveTool, getEraserWidth, getSpeedWindowMs, getPositionWindowMs, onDrawingBlocked }: { getActiveTool(): ToolType; getEraserWidth(): number; getSpeedWindowMs(): number; getPositionWindowMs(): number; onDrawingBlocked: DrawingBlockedListener }) {
      mocks.inputs.push({ getActiveTool, getEraserWidth, getSpeedWindowMs, getPositionWindowMs, onDrawingBlocked, endActiveStroke: this.endActiveStroke, refreshPointer: this.refreshPointer, republishPointer: this.republishPointer, destroy: this.destroy });
    }
  },
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  mocks.inputs.length = 0;
});

test('resizes the render target on layout and scale changes without changing the CSS size', () => {
  let notifyResize: (() => void) | undefined;
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { notifyResize = callback; }
    observe() {}
    disconnect() {}
  });
  let cssWidth = 200;
  let cssHeight = 100;
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => cssWidth);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => cssHeight);

  const paper = { resize: vi.fn() } as never;
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  const render = (resolutionScale: number) => (
    <PaperCanvas paper={paper} resolutionScale={resolutionScale} onCanvasReady={() => {}} activeTool="draw" eraserWidth={3} holdToEraseEnabled={false} fingerDrawingEnabled />
  );

  act(() => root!.render(render(1)));
  expect((paper as { resize: ReturnType<typeof vi.fn> }).resize).toHaveBeenLastCalledWith(200, 100);
  expect(mocks.inputs[0].refreshPointer).toHaveBeenCalled();

  act(() => root!.render(render(1.4)));
  expect((paper as { resize: ReturnType<typeof vi.fn> }).resize).toHaveBeenLastCalledWith(280, 140);
  expect(mocks.inputs[0].refreshPointer).toHaveBeenCalledTimes(2);

  cssWidth = 101;
  cssHeight = 51;
  act(() => notifyResize?.());
  expect((paper as { resize: ReturnType<typeof vi.fn> }).resize).toHaveBeenLastCalledWith(141, 71);
  expect(mocks.inputs[0].refreshPointer).toHaveBeenCalledTimes(3);
  expect(container.querySelector('canvas')?.style.width).toBe('');
});

test('fits the canvas to its real 360px parent layout', async () => {
  const originalViewport = { width: window.innerWidth, height: window.innerHeight };
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    disconnect() {}
  });
  const paper = { resize: vi.fn() } as never;
  container = document.createElement('div');
  container.style.cssText = 'position: relative; width: 100vw; height: 100dvh;';
  document.body.append(container);
  root = createRoot(container);

  try {
    await page.viewport(360, 640);
    act(() => root!.render(
      <div className="canvas-area">
        <PaperCanvas paper={paper} resolutionScale={1.25} onCanvasReady={() => {}} activeTool="draw" eraserWidth={3} holdToEraseEnabled={false} fingerDrawingEnabled />
      </div>,
    ));

    const area = container.querySelector<HTMLElement>('.canvas-area')!;
    const canvas = area.querySelector<HTMLCanvasElement>('canvas')!;
    const areaRect = area.getBoundingClientRect();
    const canvasRect = canvas.getBoundingClientRect();
    expect(areaRect.width).toBe(360);
    expect(canvasRect.width).toBe(areaRect.width);
    expect(canvasRect.height).toBe(areaRect.height);
    expect(canvasRect.left).toBe(areaRect.left);
    expect(canvasRect.right).toBeLessThanOrEqual(360);
    expect(canvas.clientWidth).toBe(360);
  } finally {
    if (root) act(() => root?.unmount());
    container.remove();
    root = undefined;
    container = undefined;
    await page.viewport(originalViewport.width, originalViewport.height);
  }
});

test('reads the latest tool without rebuilding input, and preserves it across input remounts', () => {
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    disconnect() {}
  });
  const paper = { resize: vi.fn() } as never;
  const controller = createRef<PaperCanvasController>();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  const blockedFeedback = vi.fn();
  let onDrawingBlocked: DrawingBlockedListener = vi.fn();
  const render = (activeTool: ToolType, available = true, eraserWidth = 3, speedWindowMs = 20, positionWindowMs = 20) => (
    <PaperCanvas
      onDrawingBlocked={onDrawingBlocked}
      ref={controller}
      paper={available ? paper : undefined}
      resolutionScale={1}
      onCanvasReady={() => {}}
      activeTool={activeTool}
      eraserWidth={eraserWidth}
      holdToEraseEnabled={false}
      fingerDrawingEnabled
      speedWindowMs={speedWindowMs}
      positionWindowMs={positionWindowMs}
    />
  );

  act(() => root!.render(render('draw')));
  const initialInput = mocks.inputs[0];
  // Mount re-sends the snapshot once; tool intent has no channel of its own.
  expect(initialInput.republishPointer).toHaveBeenCalledTimes(1);
  expect(initialInput.getActiveTool()).toBe('draw');
  expect(initialInput.getEraserWidth()).toBe(0.003);
  expect(initialInput.getSpeedWindowMs()).toBe(20);
  expect(initialInput.getPositionWindowMs()).toBe(20);
  onDrawingBlocked = blockedFeedback;
  act(() => root!.render(render('erase', true, 12, 30, 0)));
  initialInput.onDrawingBlocked({ reason: 'layer-disabled' });
  expect(blockedFeedback).toHaveBeenCalledExactlyOnceWith({ reason: 'layer-disabled' });
  expect(initialInput.getActiveTool()).toBe('erase');
  expect(initialInput.getEraserWidth()).toBe(0.012);
  expect(initialInput.getSpeedWindowMs()).toBe(30);
  expect(initialInput.getPositionWindowMs()).toBe(0);
  expect(mocks.inputs).toHaveLength(1);
  expect(initialInput.destroy).not.toHaveBeenCalled();
  expect(initialInput.endActiveStroke).not.toHaveBeenCalled();
  // Switching tool or width re-sends the snapshot the host already holds.
  expect(initialInput.republishPointer).toHaveBeenCalledTimes(2);

  act(() => root!.render(render('erase', false)));
  expect(initialInput.destroy).toHaveBeenCalledOnce();
  act(() => root!.render(render('erase')));
  expect(mocks.inputs).toHaveLength(2);
  expect(mocks.inputs[1].getActiveTool()).toBe('erase');
  expect(mocks.inputs[1].getSpeedWindowMs()).toBe(20);
  expect(mocks.inputs[1].getPositionWindowMs()).toBe(20);
  act(() => controller.current!.endActiveStroke());
  expect(mocks.inputs[1].endActiveStroke).toHaveBeenCalledOnce();

  act(() => root!.render(render('draw')));
  expect(mocks.inputs[1].getActiveTool()).toBe('draw');
  expect(mocks.inputs).toHaveLength(2);
});
