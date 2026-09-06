// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';

import { Toolbar } from './toolbar';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let reactRoot: Root | undefined;

const presets = [
  { id: 'black', label: '画笔 1 (黑)', color: '#000000', type: 'brush' as const },
  { id: 'eraser', label: '橡皮擦', color: '#007aff', type: 'eraser' as const },
];

const fakeLayers = [{ id: 'layer-1' }, { id: 'layer-2' }];
const paper = {
  layers: {
    items: fakeLayers,
    active: fakeLayers[0],
    add: () => ({ id: 'layer-3' }),
    remove: () => {},
    activate: () => {},
  },
  addEventListener: () => {},
  removeEventListener: () => {},
};

function createToolbar() {
  document.body.innerHTML = '<div id="toolbar-root"></div>';
  const callbacks = {
    paper,
    onClearLayer: vi.fn(),
    onRedo: vi.fn(),
    onSelectPreset: vi.fn(),
    onUndo: vi.fn(),
  };
  act(() => {
    reactRoot = createRoot(document.querySelector('#toolbar-root')!);
    reactRoot.render(<Toolbar
      presets={presets}
      selectedPreset="black"
      {...callbacks}
    />);
  });
  return callbacks;
}

afterEach(() => {
  if (reactRoot) act(() => reactRoot?.unmount());
  reactRoot = undefined;
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

test('renders the selected preset as a pressed drawing tool', () => {
  createToolbar();

  const toolButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="toolbar"] > div:first-child button[aria-pressed]'));
  const black = toolButtons.find((button) => button.textContent?.trim() === '画笔 1 (黑)')!;
  expect(document.querySelector('[role="toolbar"]')).not.toBeNull();
  expect(document.querySelector('[role="group"][aria-label="图层列表"]')).not.toBeNull();
  expect(black.getAttribute('aria-pressed')).toBe('true');
  expect(toolButtons.map((button) => button.textContent)).toEqual(['画笔 1 (黑)', '橡皮擦']);
});

test('selects black normally when it is inactive', () => {
  const callbacks = createToolbar();
  act(() => reactRoot?.render(<Toolbar presets={presets} selectedPreset="eraser" {...callbacks} />));
  act(() => Array.from(document.querySelectorAll('button')).find((button) => button.textContent?.trim() === '画笔 1 (黑)')!.click());
  expect(callbacks.onSelectPreset).toHaveBeenCalledWith('black');
});

test('opens and toggles the Brush Popover only on a repeated active black click', () => {
  const callbacks = createToolbar();
  const black = Array.from(document.querySelectorAll('button')).find((button) => button.textContent?.trim() === '画笔 1 (黑)')!;

  act(() => black.click());
  expect(callbacks.onSelectPreset).not.toHaveBeenCalled();
  expect(document.querySelector('[data-slot="brush-popover"][data-open]')).not.toBeNull();
  act(() => black.click());
  expect(document.querySelector('[data-slot="brush-popover"][data-open]')).toBeNull();
});

test('keeps the Brush and Layer popovers mutually exclusive', () => {
  createToolbar();
  const black = Array.from(document.querySelectorAll('button')).find((button) => button.textContent?.trim() === '画笔 1 (黑)')!;
  const activeLayer = document.querySelector<HTMLButtonElement>('button[aria-label="图层 1"]')!;

  act(() => activeLayer.click());
  expect(document.querySelector('[data-slot="layer-popover"][data-open]')).not.toBeNull();
  expect(document.querySelector('[data-slot="brush-popover"][data-open]')).toBeNull();

  act(() => black.click());
  expect(document.querySelector('[data-slot="brush-popover"][data-open]')).not.toBeNull();
  expect(document.querySelector('[data-slot="layer-popover"][data-open]')).toBeNull();

  act(() => activeLayer.click());
  expect(document.querySelector('[data-slot="layer-popover"][data-open]')).not.toBeNull();
  expect(document.querySelector('[data-slot="brush-popover"][data-open]')).toBeNull();
});

test('clears only when the controller reports the eraser is already selected', () => {
  const callbacks = createToolbar();
  const eraser = Array.from(document.querySelectorAll('button')).find((button) => button.textContent === '橡皮擦')!;

  act(() => eraser.click());
  expect(callbacks.onSelectPreset).toHaveBeenCalledWith('eraser');
  expect(callbacks.onClearLayer).not.toHaveBeenCalled();

  act(() => reactRoot?.render(<Toolbar presets={presets} selectedPreset="eraser" {...callbacks} />));
  act(() => eraser.click());
  expect(callbacks.onClearLayer).toHaveBeenCalledOnce();
});

test('forwards undo and redo commands without rendering export', () => {
  const callbacks = createToolbar();

  act(() => document.querySelector<HTMLButtonElement>('button:not([aria-pressed])[aria-label="撤销"]')!.click());
  act(() => document.querySelector<HTMLButtonElement>('button:not([aria-pressed])[aria-label="重做"]')!.click());

  expect(callbacks.onUndo).toHaveBeenCalledOnce();
  expect(callbacks.onRedo).toHaveBeenCalledOnce();
  expect(Array.from(document.querySelectorAll('button')).find((button) => button.textContent === '导出')).toBeUndefined();
});

test('renders undo and redo as icon-only accessible controls', () => {
  createToolbar();

  const undo = document.querySelector<HTMLButtonElement>('button[aria-label="撤销"]')!;
  const redo = document.querySelector<HTMLButtonElement>('button[aria-label="重做"]')!;

  expect(undo.textContent?.trim()).toBe('');
  expect(undo.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  expect(redo.textContent?.trim()).toBe('');
  expect(redo.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
});
