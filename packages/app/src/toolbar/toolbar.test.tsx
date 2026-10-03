// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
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
    onBeforeLayerMutation: vi.fn(),
    onEditShader: vi.fn(),
    onOpenTemplateLibrary: vi.fn(),
    onRedo: vi.fn(),
    onSelectTool: vi.fn(),
    onUndo: vi.fn(),
  };
}

type ToolbarCallbacks = ReturnType<typeof createToolbarCallbacks>;

function ToolbarHarness({ callbacks, activeTool = 'draw' }: { callbacks: ToolbarCallbacks; activeTool?: ToolType }) {
  const [layerPopoverOpen, setLayerPopoverOpen] = useState(false);
  return <>
    <Toolbar
      activeTool={activeTool}
      {...callbacks}
    />
    <LayerRail
      paper={paper}
      popoverOpen={layerPopoverOpen}
      onPopoverOpenChange={setLayerPopoverOpen}
      onClearLayer={callbacks.onClearLayer}
      onBeforeLayerMutation={callbacks.onBeforeLayerMutation}
      onEditShader={callbacks.onEditShader}
      onOpenTemplateLibrary={callbacks.onOpenTemplateLibrary}
    />
  </>;
}

function createToolbar(activeTool: ToolType = 'draw') {
  document.body.innerHTML = '<div id="toolbar-root"></div>';
  const callbacks = createToolbarCallbacks();
  act(() => {
    reactRoot = createRoot(document.querySelector('#toolbar-root')!);
    reactRoot.render(<ToolbarHarness callbacks={callbacks} activeTool={activeTool} />);
  });
  return callbacks;
}

afterEach(async () => {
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
  await page.viewport(414, 896);
});

test('renders Draw as the initially pressed tool and renders Draw Context with width', () => {
  createToolbar();

  const switchGroup = document.querySelector('[role="group"][aria-label="绘图模式切换"]')!;
  expect(switchGroup).not.toBeNull();
  const toolButtons = Array.from(switchGroup.querySelectorAll<HTMLButtonElement>('button[aria-pressed]'));
  const draw = toolButtons.find((button) => button.getAttribute('aria-label') === '画笔')!;
  const erase = toolButtons.find((button) => button.getAttribute('aria-label') === '橡皮擦')!;

  expect(draw.getAttribute('aria-pressed')).toBe('true');
  expect(erase.getAttribute('aria-pressed')).toBe('false');

  const contextSlot = document.querySelector('[data-slot="context-slot"]')!;
  expect(contextSlot).not.toBeNull();
  const widthInput = contextSlot.querySelector<HTMLInputElement>('input[aria-label="Width"]')!;
  expect(widthInput).not.toBeNull();
  expect(widthInput.type).toBe('range');
  expect(widthInput.min).toBe('0');
  expect(widthInput.max).toBe('4');
  expect(widthInput.step).toBe('1');
  expect(widthInput.value).toBe('2');
  expect(widthInput.getAttribute('aria-valuetext')).toBe('5');
  expect(contextSlot.textContent).not.toContain('粗细');
  expect(contextSlot.querySelector('input[aria-label="Color"]')).toBeNull();
  expect(contextSlot.querySelector('button')).toBeNull();
});

test('uses the default width of 3 and maps all five slider steps to brush widths', () => {
  createToolbar();
  act(() => paper.setBrush(new Brush()));
  const width = document.querySelector<HTMLInputElement>('input[aria-label="Width"]')!;
  expect(width.value).toBe('1');
  expect(width.getAttribute('aria-valuetext')).toBe('3');

  for (const [index, brushWidth] of [1, 3, 5, 10, 30].entries()) {
    act(() => setNativeInputValue(width, String(index)));
    expect(paper.activeBrush.baseWidth).toBe(brushWidth / 1000);
    expect(width.getAttribute('aria-valuetext')).toBe(String(brushWidth));
  }
});

test('selects inactive Draw without side effects', () => {
  const callbacks = createToolbar('erase');
  const draw = document.querySelector<HTMLButtonElement>('button[aria-label="画笔"]')!;
  act(() => draw.click());
  expect(callbacks.onSelectTool).toHaveBeenCalledExactlyOnceWith('draw');
  expect(callbacks.onClearLayer).not.toHaveBeenCalled();
});

test('repeated active tool click is a no-op without triggering commands', () => {
  const callbacks = createToolbar('draw');
  const draw = document.querySelector<HTMLButtonElement>('button[aria-label="画笔"]')!;
  act(() => draw.click());
  expect(callbacks.onSelectTool).not.toHaveBeenCalled();
  expect(callbacks.onClearLayer).not.toHaveBeenCalled();

  act(() => reactRoot?.render(<ToolbarHarness callbacks={callbacks} activeTool="erase" />));
  const erase = document.querySelector<HTMLButtonElement>('button[aria-label="橡皮擦"]')!;
  act(() => erase.click());
  expect(callbacks.onSelectTool).not.toHaveBeenCalled();
  expect(callbacks.onClearLayer).not.toHaveBeenCalled();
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
});

test('edits active Layer baseWidth directly in Draw Context', () => {
  createToolbar();
  const width = document.querySelector<HTMLInputElement>('input[aria-label="Width"]')!;
  expect(width.value).toBe('2');
  expect(document.querySelector('input[aria-label="Color"]')).toBeNull();

  act(() => {
    setNativeInputValue(width, '3');
  });
  expect(paper.activeBrush.baseWidth).toBe(0.01);
  expect(brushByLayer.get('layer-2')?.baseWidth).toBe(0.008);
  const tooltip = width.parentElement!.querySelector<HTMLElement>('[aria-hidden="true"]')!;
  expect(tooltip.textContent).toBe('10');
  expect(getComputedStyle(tooltip).visibility).toBe('hidden');
  act(() => width.focus());
  expect(getComputedStyle(tooltip).visibility).toBe('visible');
  act(() => width.blur());
  expect(getComputedStyle(tooltip).visibility).toBe('hidden');
});

test('reflects active Layer width in Draw Context after switching layers', () => {
  const callbacks = createToolbar();
  const width = document.querySelector<HTMLInputElement>('input[aria-label="Width"]')!;
  expect(width.value).toBe('2');
  expect(document.querySelector('input[aria-label="Color"]')).toBeNull();

  act(() => paper.layers.activate(fakeLayers[1]));
  expect(width.value).toBe('3');
  expect(width.getAttribute('aria-valuetext')).toBe('8');
  expect(paper.activeBrush.baseWidth).toBe(0.008);
  expect(document.querySelector('input[aria-label="Color"]')).toBeNull();
  expect(callbacks.onSelectTool).not.toHaveBeenCalled();
});

test.each(['draw', 'erase'] as const)('offers Clear Layer only in the Layer Popover in %s mode', (activeTool) => {
  const callbacks = createToolbar(activeTool);
  const toolbar = document.querySelector('[role="toolbar"]')!;
  expect(Array.from(toolbar.querySelectorAll('button')).some((button) => button.textContent?.trim() === '清空图层')).toBe(false);

  act(() => document.querySelector<HTMLButtonElement>('button[aria-label="图层 1"]')!.click());
  const popover = document.querySelector('[data-slot="layer-popover"][data-open]')!;
  const clearButton = Array.from(popover.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent?.trim() === '清空图层')!;
  expect(clearButton).not.toBeNull();

  act(() => clearButton.click());
  expect(callbacks.onBeforeLayerMutation).toHaveBeenCalledOnce();
  expect(callbacks.onClearLayer).toHaveBeenCalledOnce();
  expect(callbacks.onBeforeLayerMutation.mock.invocationCallOrder[0]).toBeLessThan(callbacks.onClearLayer.mock.invocationCallOrder[0]);
  expect(callbacks.onSelectTool).not.toHaveBeenCalled();
});

test('erase remains selected after a Layer switch and keeps Erase Context', () => {
  const callbacks = createToolbar('erase');
  act(() => paper.layers.activate(fakeLayers[1]));
  const eraser = document.querySelector<HTMLButtonElement>('button[aria-label="橡皮擦"]')!;
  expect(eraser.getAttribute('aria-pressed')).toBe('true');
  expect(document.querySelector('input[aria-label="Width"]')).toBeNull();
  expect(document.querySelector('input[aria-label="Color"]')).toBeNull();
  expect(document.querySelector('[data-slot="context-slot"]')).toBeNull();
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

test('centers the mode switch and removes the right context in Erase mode on narrow and wide screens', async () => {
  const callbacks = createToolbar();

  for (const viewportWidth of [320, 375, 500, 501, 768]) {
    await page.viewport(viewportWidth, 896);
    const toolbar = document.querySelector<HTMLElement>('[role="toolbar"]')!;
    let drawWidth = 0;
    let drawSwitchLeft = 0;

    for (const mode of ['draw', 'erase'] as const) {
      act(() => reactRoot?.render(<ToolbarHarness callbacks={callbacks} activeTool={mode} />));
      const rect = toolbar.getBoundingClientRect();
      const undoRect = toolbar.querySelector('[aria-label="撤销"]')!.getBoundingClientRect();
      const redoRect = toolbar.querySelector('[aria-label="重做"]')!.getBoundingClientRect();
      expect(redoRect.left - undoRect.right).toBeCloseTo(viewportWidth <= 500 ? 4 : 8);
      const switchRect = toolbar.querySelector('[aria-label="绘图模式切换"]')!.getBoundingClientRect();
      expect(switchRect.left + switchRect.width / 2).toBeCloseTo(viewportWidth / 2);
      expect(rect.left).toBeGreaterThanOrEqual(16);
      expect(rect.right).toBeLessThanOrEqual(viewportWidth - 16);
      const context = toolbar.querySelector('[data-slot="context-slot"]');
      if (mode === 'draw') {
        drawWidth = rect.width;
        drawSwitchLeft = switchRect.left;
        expect(context).not.toBeNull();
        expect(toolbar.children.length).toBe(5);
      } else {
        expect(rect.width).toBeLessThan(drawWidth);
        expect(switchRect.left).toBe(drawSwitchLeft);
        expect(context).toBeNull();
        expect(toolbar.children.length).toBe(3);
      }

      for (const control of toolbar.querySelectorAll('button, input')) {
        const controlRect = control.getBoundingClientRect();
        expect(controlRect.left).toBeGreaterThanOrEqual(rect.left);
        expect(controlRect.right).toBeLessThanOrEqual(rect.right);
        expect(controlRect.top).toBeGreaterThanOrEqual(rect.top);
        expect(controlRect.bottom).toBeLessThanOrEqual(rect.bottom);
      }
    }
  }
});

test('keeps the selected mode white and the Layer clear command red', () => {
  const callbacks = createToolbar();
  const selected = document.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')!;
  expect(getComputedStyle(selected).backgroundColor).toBe('rgb(255, 255, 255)');

  act(() => reactRoot?.render(<ToolbarHarness callbacks={callbacks} activeTool="erase" />));
  act(() => document.querySelector<HTMLButtonElement>('button[aria-label="图层 1"]')!.click());
  const clear = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-slot="layer-popover"] button')).find((button) => button.textContent?.trim() === '清空图层')!;
  expect(getComputedStyle(clear).color).toBe('rgb(180, 35, 24)');
});

test('renders drawing tools as icon-only accessible controls', () => {
  createToolbar();

  for (const [label, icon] of [['画笔', 'pencil-sparkles'], ['橡皮擦', 'eraser']]) {
    const button = document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
    expect(button.textContent?.trim()).toBe('');
    expect(button.title).toBe(label);
    expect(button.querySelector(`svg.lucide-${icon}[aria-hidden="true"]`)).not.toBeNull();
  }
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
