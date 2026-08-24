// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act } from 'react';
import { afterEach, expect, test, vi } from 'vitest';

import { mountToolbar } from './toolbar';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let toolbar: ReturnType<typeof mountToolbar> | undefined;

const presets = [
  { id: 'black', label: '画笔 1 (黑)', color: '#000000', type: 'brush' as const },
  { id: 'eraser', label: '橡皮擦', color: '#007aff', type: 'eraser' as const },
  { id: 'red', label: '画笔 2 (红)', color: '#ff3b30', type: 'brush' as const },
];

function createToolbar() {
  document.body.innerHTML = '<div id="toolbar-root"></div>';
  const callbacks = {
    onClearLayer: vi.fn(),
    onExport: vi.fn(),
    onRedo: vi.fn(),
    onSelectPreset: vi.fn(),
    onUndo: vi.fn(),
  };
  act(() => {
    toolbar = mountToolbar({
      root: document.querySelector('#toolbar-root')!,
      presets,
      selectedPreset: 'black',
      ...callbacks,
    });
  });
  return callbacks;
}

afterEach(() => {
  if (toolbar) act(() => toolbar?.destroy());
  toolbar = undefined;
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

test('renders the selected preset as a pressed drawing tool', () => {
  createToolbar();

  const black = document.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')!;
  const red = document.querySelector<HTMLButtonElement>('button[aria-pressed="false"]:last-child')!;

  expect(document.querySelector('[role="toolbar"]')).not.toBeNull();
  expect(black.textContent).toBe('画笔 1 (黑)');
  expect(red.textContent).toBe('画笔 2 (红)');
});

test('requests a preset change and reflects the controller-selected preset', () => {
  const callbacks = createToolbar();
  const red = Array.from(document.querySelectorAll('button')).find((button) => button.textContent === '画笔 2 (红)')!;

  act(() => red.click());
  expect(callbacks.onSelectPreset).toHaveBeenCalledWith('red');

  act(() => toolbar?.render('red'));
  expect(red.getAttribute('aria-pressed')).toBe('true');
});

test('clears only when the controller reports the eraser is already selected', () => {
  const callbacks = createToolbar();
  const eraser = Array.from(document.querySelectorAll('button')).find((button) => button.textContent === '橡皮擦')!;

  act(() => eraser.click());
  expect(callbacks.onSelectPreset).toHaveBeenCalledWith('eraser');
  expect(callbacks.onClearLayer).not.toHaveBeenCalled();

  act(() => toolbar?.render('eraser'));
  act(() => eraser.click());
  expect(callbacks.onClearLayer).toHaveBeenCalledOnce();
});

test('forwards export, undo, and redo commands', () => {
  const callbacks = createToolbar();

  act(() => document.querySelector<HTMLButtonElement>('button:not([aria-pressed])[aria-label="撤销"]')!.click());
  act(() => document.querySelector<HTMLButtonElement>('button:not([aria-pressed])[aria-label="重做"]')!.click());
  act(() => Array.from(document.querySelectorAll('button')).find((button) => button.textContent === '导出')!.click());

  expect(callbacks.onUndo).toHaveBeenCalledOnce();
  expect(callbacks.onRedo).toHaveBeenCalledOnce();
  expect(callbacks.onExport).toHaveBeenCalledOnce();
});
