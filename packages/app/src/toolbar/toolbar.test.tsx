// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { Brush, hexToU32RGBA, type ToolType } from 'n1paper';

import { Toolbar } from './toolbar';
import { LayerRail } from './layer-rail';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let reactRoot: Root | undefined;

function createFakeLayer(id: string, color: number) {
  return {
    id,
    color,
    enabled: true,
    setEnabled(enabled: boolean) { this.enabled = enabled; emitPaperEvent('contentchange'); },
    getColor() { return this.color; },
    setColor(nextColor: number) { this.color = nextColor; emitPaperEvent('contentchange'); },
  };
}
const fakeLayers = [createFakeLayer('layer-1', hexToU32RGBA('#000000')), createFakeLayer('layer-2', hexToU32RGBA('#00ff00'))];
const brushByLayer = new Map([
  ['layer-1', new Brush({ baseWidth: 0.005 })],
  ['layer-2', new Brush({ baseWidth: 0.008 })],
]);
const paperListeners = new Map<'contentchange' | 'viewchange', Set<() => void>>();
const emitPaperEvent = (type: 'contentchange' | 'viewchange') => paperListeners.get(type)?.forEach((listener) => listener());
let activeLayer = fakeLayers[0];
let viewLinked = true;
const paper = {
  get viewLinked() { return viewLinked; },
  setViewLinked(linked: boolean) { if (viewLinked === linked) return; viewLinked = linked; emitPaperEvent('viewchange'); },
  layers: {
    get items() { return fakeLayers; },
    get active() { return activeLayer; },
    add: () => createFakeLayer('layer-3', hexToU32RGBA('#000000')),
    duplicate: async (layer: typeof fakeLayers[number]) => layer,
    remove: () => {},
    move: () => false,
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

function createToolbarCallbacks() {
  return {
    paper,
    onBrushWidthChange: (width: number) => {
      paper.setBrush(new Brush({ baseWidth: width / 1000 }));
    },
    onClearLayer: vi.fn(),
    onEditShader: vi.fn(),
    onOpenTemplateLibrary: vi.fn(),
    onRedo: vi.fn(),
    onSelectTool: vi.fn(),
    onUndo: vi.fn(),
  };
}

type ToolbarCallbacks = ReturnType<typeof createToolbarCallbacks>;

function ToolbarHarness({ callbacks, activeTool = 'draw' }: { callbacks: ToolbarCallbacks; activeTool?: ToolType }) {
  const [brushPopoverOpen, setBrushPopoverOpen] = useState(false);
  const [layerPopoverOpen, setLayerPopoverOpen] = useState(false);
  return <>
    <Toolbar
      activeTool={activeTool}
      brushPopoverOpen={brushPopoverOpen}
      onBrushPopoverOpenChange={(open) => { setBrushPopoverOpen(open); if (open) setLayerPopoverOpen(false); }}
      {...callbacks}
    />
    <LayerRail
      paper={paper}
      popoverOpen={layerPopoverOpen}
      onPopoverOpenChange={(open) => { setLayerPopoverOpen(open); if (open) setBrushPopoverOpen(false); }}
      onEditShader={callbacks.onEditShader}
      onOpenTemplateLibrary={callbacks.onOpenTemplateLibrary}
    />
  </>;
}

function createToolbar() {
  document.body.innerHTML = '<div id="toolbar-root"></div>';
  const callbacks = createToolbarCallbacks();
  act(() => {
    reactRoot = createRoot(document.querySelector('#toolbar-root')!);
    reactRoot.render(<ToolbarHarness callbacks={callbacks} />);
  });
  return callbacks;
}

afterEach(() => {
  if (reactRoot) act(() => reactRoot?.unmount());
  reactRoot = undefined;
  activeLayer = fakeLayers[0];
  viewLinked = true;
  fakeLayers[0].color = hexToU32RGBA('#000000');
  fakeLayers[1].color = hexToU32RGBA('#00ff00');
  brushByLayer.set('layer-1', new Brush({ baseWidth: 0.005 }));
  brushByLayer.set('layer-2', new Brush({ baseWidth: 0.008 }));
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

test('renders Draw as the initially pressed tool with unchanged labels and colors', () => {
  createToolbar();

  const toolButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="toolbar"] > div:first-child button[aria-pressed]'));
  const draw = toolButtons.find((button) => button.textContent?.trim() === '画笔 1 (黑)')!;
  const erase = toolButtons.find((button) => button.textContent?.trim() === '橡皮擦')!;
  const toolbar = document.querySelector('[role="toolbar"]')!;
  expect(toolbar).not.toBeNull();
  expect(toolbar.querySelector('[role="group"][aria-label="图层列表"]')).toBeNull();
  expect(document.querySelector('[role="group"][aria-label="图层列表"]')).not.toBeNull();
  expect(draw.getAttribute('aria-pressed')).toBe('true');
  expect(erase.getAttribute('aria-pressed')).toBe('false');
  expect(draw.style.getPropertyValue('--brush-color')).toBe('#000000');
  expect(erase.style.getPropertyValue('--brush-color')).toBe('#007aff');
  expect(toolButtons.map((button) => button.textContent?.trim())).toEqual(['画笔 1 (黑)', '橡皮擦']);
});

test('selects inactive Draw without opening the Brush Popover', () => {
  const callbacks = createToolbar();
  act(() => reactRoot?.render(<ToolbarHarness callbacks={callbacks} activeTool="erase" />));
  act(() => Array.from(document.querySelectorAll('button')).find((button) => button.textContent?.trim() === '画笔 1 (黑)')!.click());
  expect(callbacks.onSelectTool).toHaveBeenCalledExactlyOnceWith('draw');
  expect(callbacks.onClearLayer).not.toHaveBeenCalled();
  expect(document.querySelector('[data-slot="brush-popover"]')).toBeNull();
});

test('opens and toggles the Brush Popover only on a repeated active Draw click', () => {
  const callbacks = createToolbar();
  const draw = Array.from(document.querySelectorAll('button')).find((button) => button.textContent?.trim() === '画笔 1 (黑)')!;

  act(() => draw.click());
  expect(document.querySelector('[data-slot="brush-popover"][data-open]')).not.toBeNull();
  act(() => draw.click());
  expect(document.querySelector('[data-slot="brush-popover"][data-open]')).toBeNull();
  expect(callbacks.onSelectTool).not.toHaveBeenCalled();
  expect(callbacks.onClearLayer).not.toHaveBeenCalled();
});

test('offers only Width in the Brush Popover', () => {
  const callbacks = createToolbar();
  const draw = Array.from(document.querySelectorAll('button')).find((button) => button.textContent?.trim() === '画笔 1 (黑)')!;

  act(() => draw.click());
  const brushPopover = document.querySelector('[data-slot="brush-popover"]')!;
  expect(brushPopover.querySelector('input[aria-label="Width"]')).not.toBeNull();
  expect(brushPopover.querySelectorAll('button')).toHaveLength(0);
  expect(callbacks.onOpenTemplateLibrary).not.toHaveBeenCalled();
  expect(callbacks.onEditShader).not.toHaveBeenCalled();
});

test('opens the shared Shader template library from the Layer Popover and closes it', () => {
  const callbacks = createToolbar();
  const activeLayer = document.querySelector<HTMLButtonElement>('button[aria-label="图层 1"]')!;

  act(() => activeLayer.click());
  const templateButton = Array.from(document.querySelectorAll('button')).find((button) => button.textContent?.trim() === '模板库')!;
  expect(templateButton).toBeDefined();
  expect(templateButton.closest('[data-slot="layer-popover"]')).not.toBeNull();
  const editButton = document.querySelector<HTMLButtonElement>('button[aria-label="Edit WGSL"]')!;
  expect(editButton.parentElement).toBe(templateButton.parentElement);
  expect(document.body.textContent).not.toContain('Save as Template');
  expect(document.body.textContent).not.toContain('Create Template');

  act(() => templateButton.click());
  expect(callbacks.onOpenTemplateLibrary).toHaveBeenCalledOnce();
  expect(document.querySelector('[data-slot="layer-popover"][data-open]')).toBeNull();
  expect(document.querySelector('[data-slot="brush-popover"][data-open]')).toBeNull();
});

test('opens the active Layer Shader Editor from its icon-only control and closes the popover', () => {
  const callbacks = createToolbar();
  const activeLayer = document.querySelector<HTMLButtonElement>('button[aria-label="图层 1"]')!;

  act(() => activeLayer.click());
  const editButton = document.querySelector<HTMLButtonElement>('button[aria-label="Edit WGSL"]')!;
  const templateButton = Array.from(document.querySelectorAll('button')).find((button) => button.textContent?.trim() === '模板库')!;
  expect(editButton.textContent?.trim()).toBe('');
  expect(editButton.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  expect(editButton.closest('[data-slot="layer-popover"]')).not.toBeNull();
  expect(editButton.parentElement).toBe(templateButton.parentElement);

  act(() => editButton.click());
  expect(callbacks.onEditShader).toHaveBeenCalledOnce();
  expect(document.querySelector('[data-slot="layer-popover"][data-open]')).toBeNull();
  expect(document.querySelector('[data-slot="brush-popover"][data-open]')).toBeNull();
});

test('edits only the current Layer baseWidth instead of Mock values', () => {
  createToolbar();
  const draw = Array.from(document.querySelectorAll('button')).find((button) => button.textContent?.trim() === '画笔 1 (黑)')!;

  act(() => draw.click());
  const width = document.querySelector<HTMLInputElement>('input[aria-label="Width"]')!;
  expect(width.value).toBe('5');
  expect(document.querySelector('input[aria-label="Color"]')).toBeNull();
  expect(document.querySelector('input[aria-label="Mock Width"]')).toBeNull();

  act(() => {
    setNativeInputValue(width, '12');
  });
  expect(paper.activeBrush.baseWidth).toBe(0.012);
  expect(brushByLayer.get('layer-2')?.baseWidth).toBe(0.008);
  expect(fakeLayers[0].color).toBe(hexToU32RGBA('#000000'));
  expect(fakeLayers[1].color).toBe(hexToU32RGBA('#00ff00'));
});

test('reflects the active Layer brush after switching layers without selecting another tool', () => {
  const callbacks = createToolbar();
  const draw = Array.from(document.querySelectorAll('button')).find((button) => button.textContent?.trim() === '画笔 1 (黑)')!;
  act(() => draw.click());
  expect(document.querySelector<HTMLInputElement>('input[aria-label="Width"]')?.value).toBe('5');
  act(() => paper.layers.activate(fakeLayers[1]));
  expect(document.querySelector<HTMLInputElement>('input[aria-label="Width"]')?.value).toBe('8');
  expect(document.querySelector('input[aria-label="Color"]')).toBeNull();
  expect(draw.getAttribute('aria-pressed')).toBe('true');
  expect(callbacks.onSelectTool).not.toHaveBeenCalled();
});

test('keeps the Brush and Layer popovers mutually exclusive', () => {
  createToolbar();
  const draw = Array.from(document.querySelectorAll('button')).find((button) => button.textContent?.trim() === '画笔 1 (黑)')!;
  const activeLayer = document.querySelector<HTMLButtonElement>('button[aria-label="图层 1"]')!;

  act(() => activeLayer.click());
  expect(document.querySelector('[data-slot="layer-popover"][data-open]')).not.toBeNull();
  expect(document.querySelector('[data-slot="brush-popover"][data-open]')).toBeNull();

  act(() => draw.click());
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
  expect(callbacks.onSelectTool).toHaveBeenCalledExactlyOnceWith('erase');
  expect(callbacks.onClearLayer).not.toHaveBeenCalled();
  expect(document.querySelector('[data-slot="brush-popover"][data-open]')).toBeNull();

  act(() => reactRoot?.render(<ToolbarHarness callbacks={callbacks} activeTool="erase" />));
  act(() => Array.from(document.querySelectorAll('button')).find((button) => button.textContent === '橡皮擦')!.click());
  expect(callbacks.onClearLayer).toHaveBeenCalledOnce();
  expect(callbacks.onSelectTool).toHaveBeenCalledExactlyOnceWith('erase');
});

test('erase has no width editor and remains selected after a Layer switch', () => {
  const callbacks = createToolbar();
  act(() => reactRoot?.render(<ToolbarHarness callbacks={callbacks} activeTool="erase" />));
  act(() => paper.layers.activate(fakeLayers[1]));
  const eraser = Array.from(document.querySelectorAll('button')).find((button) => button.textContent === '橡皮擦')!;
  expect(eraser.getAttribute('aria-pressed')).toBe('true');
  expect(document.querySelector('input[aria-label="Width"]')).toBeNull();
  expect(document.querySelector('[data-slot="brush-popover"]')).toBeNull();
  expect(paper.activeBrush.baseWidth).toBe(0.008);
  expect(callbacks.onSelectTool).not.toHaveBeenCalled();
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
