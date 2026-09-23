// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { Brush, hexToU32RGBA } from 'n1paper';

import { Toolbar } from './toolbar';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let reactRoot: Root | undefined;

const presets = [
  { id: 'black', label: '画笔 1 (黑)', color: '#000000', type: 'brush' as const },
  { id: 'eraser', label: '橡皮擦', color: '#007aff', type: 'eraser' as const },
];

function createFakeLayer(id: string, color: number) {
  return {
    id,
    color,
    getColor() { return this.color; },
    setColor(nextColor: number) { this.color = nextColor; emitPaperEvent('contentchange'); },
  };
}
const fakeLayers = [createFakeLayer('layer-1', hexToU32RGBA('#000000')), createFakeLayer('layer-2', hexToU32RGBA('#00ff00'))];
const brushByLayer = new Map([
  ['layer-1', new Brush({ baseWidth: 0.005, color: hexToU32RGBA('#000000') })],
  ['layer-2', new Brush({ baseWidth: 0.008, color: hexToU32RGBA('#00ff00') })],
]);
const paperListeners = new Map<'contentchange' | 'viewchange', Set<() => void>>();
const emitPaperEvent = (type: 'contentchange' | 'viewchange') => paperListeners.get(type)?.forEach((listener) => listener());
let activeLayer = fakeLayers[0];
const paper = {
  layers: {
    get items() { return fakeLayers; },
    get active() { return activeLayer; },
    add: () => createFakeLayer('layer-3', hexToU32RGBA('#000000')),
    remove: () => {},
    activate: (layer: typeof fakeLayers[number]) => {
      activeLayer = layer;
      emitPaperEvent('viewchange');
    },
  },
  get activeBrush() { return brushByLayer.get(activeLayer.id)!; },
  setBrush: (brush: Brush) => {
    brushByLayer.set(activeLayer.id, brush);
    emitPaperEvent('contentchange');
  },
  addEventListener: (type: 'contentchange' | 'viewchange', listener: () => void) => {
    const listeners = paperListeners.get(type) ?? new Set();
    listeners.add(listener);
    paperListeners.set(type, listeners);
  },
  removeEventListener: (type: 'contentchange' | 'viewchange', listener: () => void) => {
    paperListeners.get(type)?.delete(listener);
  },
};

function setNativeInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  if (!setter) throw new Error('HTMLInputElement value setter is unavailable');
  setter.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function createToolbar() {
  document.body.innerHTML = '<div id="toolbar-root"></div>';
  const callbacks = {
    paper,
    onBrushWidthChange: (width: number) => {
      const brush = paper.activeBrush;
      paper.setBrush(new Brush({ baseWidth: width / 1000, color: brush.color }));
    },
    onBrushColorChange: (color: string) => {
      const brush = paper.activeBrush;
      paper.setBrush(new Brush({ baseWidth: brush.baseWidth, color: hexToU32RGBA(color) }));
    },
    onClearLayer: vi.fn(),
    onEditShader: vi.fn(),
    onOpenTemplateLibrary: vi.fn(),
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
  activeLayer = fakeLayers[0];
  fakeLayers[0].color = hexToU32RGBA('#000000');
  fakeLayers[1].color = hexToU32RGBA('#00ff00');
  brushByLayer.set('layer-1', new Brush({ baseWidth: 0.005, color: hexToU32RGBA('#000000') }));
  brushByLayer.set('layer-2', new Brush({ baseWidth: 0.008, color: hexToU32RGBA('#00ff00') }));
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

test('opens the shared Shader template library without offering template creation', () => {
  const callbacks = createToolbar();
  const black = Array.from(document.querySelectorAll('button')).find((button) => button.textContent?.trim() === '画笔 1 (黑)')!;

  act(() => black.click());
  const templateButton = Array.from(document.querySelectorAll('button')).find((button) => button.textContent?.trim() === '模板库')!;
  expect(templateButton).toBeDefined();
  expect(document.body.textContent).not.toContain('Save as Template');
  expect(document.body.textContent).not.toContain('Create Template');

  act(() => templateButton.click());
  expect(callbacks.onOpenTemplateLibrary).toHaveBeenCalledOnce();
  expect(document.querySelector('[data-slot="brush-popover"][data-open]')).toBeNull();
});

test('renders Edit WGSL as an icon-only control beside the template library', () => {
  const callbacks = createToolbar();
  const black = Array.from(document.querySelectorAll('button')).find((button) => button.textContent?.trim() === '画笔 1 (黑)')!;

  act(() => black.click());
  const editButton = document.querySelector<HTMLButtonElement>('button[aria-label="Edit WGSL"]')!;
  expect(editButton.textContent?.trim()).toBe('');
  expect(editButton.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  expect(editButton.parentElement?.querySelector('button')?.textContent?.trim()).toBe('模板库');

  act(() => editButton.click());
  expect(callbacks.onEditShader).toHaveBeenCalledOnce();
  expect(document.querySelector('[data-slot="brush-popover"][data-open]')).toBeNull();
});

test('edits the current Brush parameters instead of Mock values', () => {
  const callbacks = createToolbar();
  const black = Array.from(document.querySelectorAll('button')).find((button) => button.textContent?.trim() === '画笔 1 (黑)')!;

  act(() => black.click());
  const width = document.querySelector<HTMLInputElement>('input[aria-label="Width"]')!;
  const color = document.querySelector<HTMLInputElement>('input[aria-label="Color"]')!;
  expect(width.value).toBe('5');
  expect(color.value).toBe('#000000');
  expect(document.querySelector('input[aria-label="Mock Width"]')).toBeNull();

  act(() => {
    setNativeInputValue(width, '12');
    setNativeInputValue(color, '#ff0000');
  });
  expect(paper.activeBrush.baseWidth).toBe(0.012);
  expect(paper.activeBrush.color).toBe(hexToU32RGBA('#ff0000'));
});

test('reflects the active Layer brush after switching layers', () => {
  createToolbar();
  const black = Array.from(document.querySelectorAll('button')).find((button) => button.textContent?.trim() === '画笔 1 (黑)')!;
  act(() => black.click());
  expect(document.querySelector<HTMLInputElement>('input[aria-label="Width"]')?.value).toBe('5');
  act(() => paper.layers.activate(fakeLayers[1]));
  expect(document.querySelector<HTMLInputElement>('input[aria-label="Width"]')?.value).toBe('8');
  expect(document.querySelector<HTMLInputElement>('input[aria-label="Color"]')?.value).toBe('#00ff00');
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
