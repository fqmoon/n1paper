// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';

import { PaperCanvas } from './paper-canvas';

vi.mock('../input/canvas-input', () => ({
  CanvasInput: class {
    endActiveStroke() {}
    destroy() {}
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
    <PaperCanvas paper={paper} resolutionScale={resolutionScale} onCanvasReady={() => {}} getEraserBrush={() => ({ baseWidth: 1 })} />
  );

  act(() => root!.render(render(1)));
  expect((paper as { resize: ReturnType<typeof vi.fn> }).resize).toHaveBeenLastCalledWith(200, 100);

  act(() => root!.render(render(1.4)));
  expect((paper as { resize: ReturnType<typeof vi.fn> }).resize).toHaveBeenLastCalledWith(280, 140);

  cssWidth = 101;
  cssHeight = 51;
  act(() => notifyResize?.());
  expect((paper as { resize: ReturnType<typeof vi.fn> }).resize).toHaveBeenLastCalledWith(141, 71);
  expect(container.querySelector('canvas')?.style.width).toBe('');
});
