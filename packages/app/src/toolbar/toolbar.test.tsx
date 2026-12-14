// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { Brush, type ToolType } from 'n1paper';
import '../style.css';

import { Toolbar } from './toolbar';
import { initLocale } from '@/i18n/i18n';

import { endTouch, settleFeedback, startTouch, expectInputHover, feedbackColors, hasMouseHover, tap } from '@/test-support/input-feedback.helpers';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let reactRoot: Root | undefined;

function createFakeLayer(id: string) {
  let parameterValues: Readonly<Record<string, number>> = Object.freeze({ n1_param_size: 1 });
  const parameterDefinitions = Object.freeze([{ name: 'n1_param_size', line: 1, type: 'f32' as const, defaultValue: 1, control: 'number' as const, min: 0, max: 5 }]);
  const material = {
    getShaderMetadata: () => ({ acceptStrokes: true }),
    getParameterDefinitions: () => parameterDefinitions,
    getParameterValues: () => parameterValues,
    setParameter(_name: string, value: string | number | boolean) { if (typeof value === 'number') parameterValues = Object.freeze({ n1_param_size: value }); emitPaperEvent('contentchange'); },
  };
  return {
    id,
    enabled: true,
    canUndo: false,
    canRedo: false,
    setEnabled(enabled: boolean) { this.enabled = enabled; emitPaperEvent('contentchange'); },
    clear: vi.fn(() => false),
    getBrushMaterial() { return material; },
  };
}
const fakeLayers = [createFakeLayer('layer-1'), createFakeLayer('layer-2')];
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
    add: () => createFakeLayer('layer-3'),
    duplicate: async (layer: typeof fakeLayers[number]) => layer,
    remove: () => {},
    move: () => false,
    activate: (layer: typeof fakeLayers[number]) => {
      activeLayer = layer;
      emitPaperEvent('viewchange');
    },
  },
  get canUndo() { return activeLayer.canUndo; },
  get canRedo() { return activeLayer.canRedo; },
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

function getWidthControl() {
  return document.querySelector<HTMLButtonElement>('button[role="slider"][aria-label="粗细"]')!;
}

function expectHitTarget(element: HTMLElement) {
  const rect = element.getBoundingClientRect();
  expect(rect.width).toBeGreaterThan(0);
  expect(rect.height).toBeGreaterThan(0);
  const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
  expect(hit && (hit === element || element.contains(hit))).toBe(true);
}

function widthValue(control = getWidthControl()) {
  return Number(control.getAttribute('aria-valuenow'));
}

function pointerEvent(type: string, options: PointerEventInit = {}) {
  return new PointerEvent(type, { bubbles: true, pointerId: 1, pointerType: 'mouse', button: 0, isPrimary: true, ...options });
}

function startPointer(control: HTMLButtonElement, x: number, pointerId = 1, pointerType: string = 'mouse') {
  const captured = new Set<number>();
  control.setPointerCapture = vi.fn((id: number) => { captured.add(id); });
  control.hasPointerCapture = vi.fn((id: number) => captured.has(id));
  control.releasePointerCapture = vi.fn((id: number) => { captured.delete(id); });
  control.dispatchEvent(pointerEvent('pointerdown', { pointerId, pointerType, button: 0, clientX: x }));
  return captured;
}

function movePointer(control: HTMLButtonElement, x: number, pointerId = 1, pointerType: string = 'mouse') {
  control.dispatchEvent(pointerEvent('pointermove', { pointerId, pointerType, button: 0, clientX: x }));
}

function endPointer(control: HTMLButtonElement, type: 'pointerup' | 'pointercancel' | 'lostpointercapture' = 'pointerup', pointerId = 1) {
  control.dispatchEvent(pointerEvent(type, { pointerId }));
}

function key(control: HTMLButtonElement, keyName: string) {
  control.dispatchEvent(new KeyboardEvent('keydown', { key: keyName, bubbles: true }));
}

function wheel(control: HTMLButtonElement, deltaY: number, deltaMode = 0, timeStamp?: number) {
  const event = new WheelEvent('wheel', { deltaY, deltaMode, bubbles: true, cancelable: true });
  if (timeStamp !== undefined) Object.defineProperty(event, 'timeStamp', { value: timeStamp });
  control.dispatchEvent(event);
  return event;
}

function doubleClick(element: HTMLElement) {
  act(() => element.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true })));
}

function pressKey(element: HTMLElement, keyName: string) {
  const event = new KeyboardEvent('keydown', { key: keyName, bubbles: true, cancelable: true });
  act(() => element.dispatchEvent(event));
  return event;
}

function widthEditor() {
  return document.querySelector<HTMLInputElement>('input[type="text"][aria-label="粗细"]');
}

function openWidthEditor() {
  doubleClick(getWidthControl());
  return widthEditor()!;
}

function typeText(input: HTMLInputElement, value: string) {
  act(() => {
    input.focus();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function blurEditor(input: HTMLInputElement) {
  act(() => {
    input.blur();
    input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  });
}

function createToolbarCallbacks() {
  return {
    paper,
    onBrushWidthChange: (width: number) => {
      paper.setBrush(new Brush({ baseWidth: width / 1000 }));
    },
    onEraserWidthChange: vi.fn(),
    onRedo: vi.fn(),
    onSelectTool: vi.fn(),
    onUndo: vi.fn(),
  };
}

type ToolbarCallbacks = Omit<ReturnType<typeof createToolbarCallbacks>, 'onSelectTool'> & {
  onSelectTool(tool: ToolType): void;
};

function ToolbarHarness({ callbacks, activeTool = 'draw', canInteract = () => true }: { callbacks: ToolbarCallbacks; activeTool?: ToolType; canInteract?: () => boolean }) {
  const [eraserWidth, setEraserWidth] = useState(3);
  const eraserWidthRef = useRef(3);
  return <>
    <Toolbar
      {...callbacks}
      canInteract={canInteract}
      activeTool={activeTool}
      eraserWidth={eraserWidth}
      getEraserWidth={() => eraserWidthRef.current}
      onEraserWidthChange={(width) => {
        eraserWidthRef.current = width;
        setEraserWidth(width);
        callbacks.onEraserWidthChange(width);
      }}
    />
  </>;
}

function createToolbar(activeTool: ToolType = 'draw') {
  document.body.innerHTML = `
    <div class="app-shell sidebar-collapsed">
      <aside class="sidebar"></aside>
      <main class="main">
        <header class="topbar"></header>
        <div class="canvas-area"><div id="toolbar-root"></div></div>
      </main>
    </div>
  `;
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
  for (const layer of fakeLayers) { layer.canUndo = false; layer.canRedo = false; }
  brushByLayer.set('layer-1', new Brush({ baseWidth: 0.005 }));
  brushByLayer.set('layer-2', new Brush({ baseWidth: 0.008 }));
  vi.restoreAllMocks();
  document.body.replaceChildren();
  await page.viewport(414, 896);
});

test('renders Draw as the initially selected tool and renders Draw Context with width', () => {
  createToolbar();

  const switchGroup = document.querySelector('[role="radiogroup"][aria-label="绘图模式切换"]')!;
  expect(switchGroup).not.toBeNull();
  const toolButtons = Array.from(switchGroup.querySelectorAll<HTMLButtonElement>('button[role="radio"]'));
  const draw = toolButtons.find((button) => button.getAttribute('aria-label') === '画笔')!;
  const erase = toolButtons.find((button) => button.getAttribute('aria-label') === '橡皮擦')!;

  expect(draw.getAttribute('aria-checked')).toBe('true');
  expect(erase.getAttribute('aria-checked')).toBe('false');

  const contextSlot = document.querySelector('[data-slot="context-slot"]')!;
  expect(contextSlot).not.toBeNull();
  const width = contextSlot.querySelector<HTMLButtonElement>('button[role="slider"][aria-label="粗细"]')!;
  expect(width).not.toBeNull();
  expect(width.getAttribute('aria-valuemin')).toBe('1');
  expect(width.getAttribute('aria-valuemax')).toBe('100');
  expect(width.getAttribute('aria-valuenow')).toBe('5');
  expect(width.title).toBe('左右拖动调整粗细，双击编辑');
  expect(width.querySelector('svg.lucide-move-horizontal[aria-hidden="true"]')).not.toBeNull();
  expect(width.textContent).toContain('5');
  expect(contextSlot.querySelector('input[aria-label="Color"]')).toBeNull();
});

test('uses the default width slot of 8', () => {
  createToolbar();
  act(() => paper.setBrush(new Brush()));
  expect(widthValue()).toBe(8);
});

test('scales width proportionally with pointer drag and preserves fractional increments', () => {
  createToolbar();
  const control = getWidthControl();
  act(() => {
    startPointer(control, 0);
    movePointer(control, 80);
    endPointer(control);
  });
  expect(widthValue()).toBeCloseTo(10);

  act(() => paper.setBrush(new Brush({ baseWidth: 0.001 })));
  const lowWidth = getWidthControl();
  act(() => {
    startPointer(lowWidth, 0);
    for (let x = 8; x <= 80; x += 8) movePointer(lowWidth, x);
    endPointer(lowWidth);
  });
  expect(widthValue()).toBeCloseTo(2);
});

test('pointer drag segments are independent, and boundaries discard overshoot for immediate reversal', () => {
  createToolbar();
  const callbacks = createToolbarCallbacks();
  act(() => reactRoot?.render(<ToolbarHarness callbacks={callbacks} />));
  const control = getWidthControl();

  act(() => {
    startPointer(control, 0);
    movePointer(control, 40);
    movePointer(control, 80);
    endPointer(control);
  });
  expect(widthValue()).toBeCloseTo(10);
  act(() => {
    paper.setBrush(new Brush({ baseWidth: 0.005 }));
    startPointer(control, 0);
    movePointer(control, 80);
    endPointer(control);
  });
  expect(widthValue()).toBe(10);

  act(() => {
    paper.setBrush(new Brush({ baseWidth: 0.1 }));
    startPointer(getWidthControl(), 0);
    movePointer(getWidthControl(), 80);
    movePointer(getWidthControl(), 72);
    endPointer(getWidthControl());
  });
  expect(widthValue()).toBe(Math.round(100 * 2 ** (-8 / 80)));
});

test.each(['pointerup', 'pointercancel', 'lostpointercapture'] as const)('%s ends interaction without extra writes', (endType) => {
  createToolbar();
  const callbacks = createToolbarCallbacks();
  const change = vi.spyOn(callbacks, 'onBrushWidthChange');
  act(() => reactRoot?.render(<ToolbarHarness callbacks={callbacks} />));
  const control = getWidthControl();
  act(() => {
    startPointer(control, 0, 7, 'pen');
    movePointer(control, 20, 7, 'pen');
    endPointer(control, endType, 7);
    movePointer(control, 40, 7, 'pen');
  });
  expect(change).toHaveBeenCalledTimes(1);
  expect(widthValue()).toBe(Math.round(5 * 2 ** (20 / 80)));
});

test('keyboard adjusts integer width, supports boundaries, and unchanged boundaries do not write', () => {
  createToolbar();
  const callbacks = createToolbarCallbacks();
  const change = vi.spyOn(callbacks, 'onBrushWidthChange');
  act(() => reactRoot?.render(<ToolbarHarness callbacks={callbacks} />));
  const width = getWidthControl();

  act(() => key(width, 'ArrowUp'));
  expect(widthValue()).toBe(6);
  act(() => key(width, 'ArrowLeft'));
  expect(widthValue()).toBe(5);
  act(() => key(width, 'ArrowDown'));
  expect(widthValue()).toBe(4);
  act(() => key(width, 'Home'));
  expect(widthValue()).toBe(1);
  act(() => key(width, 'ArrowLeft'));
  expect(widthValue()).toBe(1);
  act(() => key(width, 'End'));
  expect(widthValue()).toBe(100);
  act(() => key(width, 'ArrowRight'));
  expect(widthValue()).toBe(100);
  expect(change).toHaveBeenCalledTimes(5);
});

test('wheel accumulates threshold, supports pixel, line, and page deltas, and cancels only handled events', () => {
  createToolbar();
  const callbacks = createToolbarCallbacks();
  const change = vi.spyOn(callbacks, 'onBrushWidthChange');
  act(() => reactRoot?.render(<ToolbarHarness callbacks={callbacks} />));
  const control = getWidthControl();
  const belowThreshold = wheel(control, 39);
  expect(belowThreshold.defaultPrevented).toBe(true);
  act(() => wheel(control, 1));
  expect(widthValue()).toBe(4);
  let handled!: WheelEvent;
  act(() => { handled = wheel(control, -40); });
  expect(handled.defaultPrevented).toBe(true);
  expect(widthValue()).toBe(5);

  act(() => {
    wheel(control, 3, 1);
    wheel(control, 1, 1); // 4 lines × 16px = 64px
  });
  expect(widthValue()).toBe(4);
  Object.defineProperty(control, 'clientHeight', { configurable: true, value: 80 });
  act(() => wheel(control, -1, 2));
  expect(widthValue()).toBe(6);
  expect(change).toHaveBeenCalledTimes(4);
});

test('wheel accumulation resets after idle, and keyboard or wheel ends pointer drag', () => {
  createToolbar();
  const control = getWidthControl();
  act(() => {
    wheel(control, 30, 0, 1000);
    wheel(control, 10, 0, 1201);
  });
  expect(widthValue()).toBe(5);
  act(() => {
    startPointer(control, 0);
    movePointer(control, 20);
    key(control, 'ArrowRight');
    movePointer(control, 40);
  });
  expect(widthValue()).toBe(7);
  act(() => {
    startPointer(control, 0);
    movePointer(control, 20);
    wheel(control, -40);
    movePointer(control, 40);
  });
  expect(widthValue()).toBe(9);
});

test('layer changes, external width changes, and mode changes end pointer drag', () => {
  createToolbar();
  const callbacks = createToolbarCallbacks();
  const change = vi.spyOn(callbacks, 'onBrushWidthChange');
  act(() => reactRoot?.render(<ToolbarHarness callbacks={callbacks} />));
  let control = getWidthControl();
  act(() => {
    startPointer(control, 0);
    movePointer(control, 20);
    paper.layers.activate(fakeLayers[1]);
    movePointer(control, 40);
  });
  expect(widthValue()).toBe(8);
  expect(change).toHaveBeenCalledExactlyOnceWith(6);
  expect(brushByLayer.get('layer-1')?.baseWidth).toBe(0.006);
  change.mockClear();

  control = getWidthControl();
  act(() => {
    startPointer(control, 0);
    movePointer(control, 20);
    paper.setBrush(new Brush({ baseWidth: 0.02 }));
    movePointer(control, 40);
  });
  expect(widthValue()).toBe(20);
  expect(change).toHaveBeenCalledExactlyOnceWith(10);

  act(() => {
    startPointer(control, 0);
    movePointer(control, 20);
    reactRoot?.render(<ToolbarHarness callbacks={callbacks} activeTool="erase" />);
  });
  expect(widthValue()).toBe(3);
});

test('accepts primary mouse, touch, and pen pointers but ignores non-primary and secondary presses', () => {
  createToolbar();
  const control = getWidthControl();
  for (const [pointerId, pointerType] of [[1, 'mouse'], [2, 'touch'], [3, 'pen']] as const) {
    act(() => {
      startPointer(control, 0, pointerId, pointerType);
      movePointer(control, 80, pointerId, pointerType);
      endPointer(control, 'pointerup', pointerId);
    });
  }
  expect(widthValue()).toBe(40);

  act(() => {
    control.dispatchEvent(pointerEvent('pointerdown', { button: 0, isPrimary: false, pointerId: 4 }));
    movePointer(control, 80, 4);
    control.dispatchEvent(pointerEvent('pointerdown', { button: 2, pointerId: 5 }));
    movePointer(control, 80, 5);
  });
  expect(widthValue()).toBe(40);
});

test('keyboard modifiers and ctrl/meta wheel gestures pass through', () => {
  createToolbar();
  const control = getWidthControl();
  const modifiedKey = new KeyboardEvent('keydown', { key: 'ArrowRight', ctrlKey: true, bubbles: true, cancelable: true });
  const modifiedWheel = new WheelEvent('wheel', { deltaY: 40, ctrlKey: true, bubbles: true, cancelable: true });
  const metaWheel = new WheelEvent('wheel', { deltaY: 40, metaKey: true, bubbles: true, cancelable: true });
  act(() => {
    control.dispatchEvent(modifiedKey);
    control.dispatchEvent(modifiedWheel);
    control.dispatchEvent(metaWheel);
  });
  expect(modifiedKey.defaultPrevented).toBe(false);
  expect(modifiedWheel.defaultPrevented).toBe(false);
  expect(metaWheel.defaultPrevented).toBe(false);
  expect(widthValue()).toBe(5);
});

test('unmount ends drag and removes interaction listeners', () => {
  createToolbar();
  const callbacks = createToolbarCallbacks();
  const change = vi.spyOn(callbacks, 'onBrushWidthChange');
  act(() => reactRoot?.render(<ToolbarHarness callbacks={callbacks} />));
  const control = getWidthControl();
  act(() => {
    startPointer(control, 0);
    reactRoot?.unmount();
    reactRoot = undefined;
  });
  act(() => movePointer(control, 80));
  expect(change).not.toHaveBeenCalled();
  expect(paper.activeBrush.baseWidth).toBe(0.005);
});

test('rejected width callback does not bypass the callback or change displayed width', () => {
  createToolbar();
  const callbacks = { ...createToolbarCallbacks(), onBrushWidthChange: vi.fn() };
  act(() => reactRoot?.render(<ToolbarHarness callbacks={callbacks} />));
  const control = getWidthControl();
  act(() => {
    startPointer(control, 0);
    movePointer(control, 80);
    movePointer(control, 120);
    endPointer(control);
  });
  expect(callbacks.onBrushWidthChange).toHaveBeenCalledOnce();
  expect(callbacks.onBrushWidthChange).toHaveBeenCalledWith(10);
  expect(widthValue()).toBe(5);
  expect(paper.activeBrush.baseWidth).toBe(0.005);
});

test('double-clicking the Width control opens an exact integer editor that commits on Enter', () => {
  const callbacks = createToolbar();
  const change = vi.spyOn(callbacks, 'onBrushWidthChange');
  act(() => reactRoot?.render(<ToolbarHarness callbacks={callbacks} />));
  const control = getWidthControl();
  const editor = openWidthEditor();
  // The editor replaces the whole control and keeps the accessible name.
  expect(widthEditor()).toBe(editor);
  expect(document.querySelector('button[role="slider"][aria-label="粗细"]')).toBeNull();
  expect(editor.getAttribute('aria-label')).toBe('粗细');
  expect(editor.value).toBe('5');

  typeText(editor, '37');
  pressKey(editor, 'Enter');
  expect(change).toHaveBeenCalledExactlyOnceWith(37);
  expect(widthValue()).toBe(37);
  expect(paper.activeBrush.baseWidth).toBeCloseTo(0.037);
  expect(widthEditor()).toBeNull();
  // The remounted slider is a real control again, not a leftover editor.
  expect(getWidthControl()).not.toBe(control);
  expect(getWidthControl().querySelector('svg.lucide-move-horizontal[aria-hidden="true"]')).not.toBeNull();
});

test('Width editing rejects fractions and out-of-range text on Enter and blur without rounding or clamping', () => {
  const callbacks = createToolbar();
  const change = vi.spyOn(callbacks, 'onBrushWidthChange');
  act(() => reactRoot?.render(<ToolbarHarness callbacks={callbacks} />));
  const editor = openWidthEditor();
  for (const rejected of ['2.5', '0', '100.5', '101', '150', '-3', 'abc', '']) {
    typeText(editor, rejected);
    pressKey(editor, 'Enter');
    expect(change).not.toHaveBeenCalled();
    // An invalid submission keeps the draft open for correction.
    expect(widthEditor()).toBe(editor);
  }

  // Losing focus with an invalid draft discards it and restores the business value.
  blurEditor(editor);
  expect(change).not.toHaveBeenCalled();
  expect(widthEditor()).toBeNull();
  expect(widthValue()).toBe(5);

  // A valid draft still commits through the same blur path.
  const reopened = openWidthEditor();
  typeText(reopened, '100');
  blurEditor(reopened);
  expect(change).toHaveBeenCalledExactlyOnceWith(100);
  expect(widthValue()).toBe(100);
});

test('Escape cancels Width editing and an open editor ignores wheel gestures', () => {
  const callbacks = createToolbar();
  const change = vi.spyOn(callbacks, 'onBrushWidthChange');
  act(() => reactRoot?.render(<ToolbarHarness callbacks={callbacks} />));
  const editor = openWidthEditor();
  typeText(editor, '42');

  const wheelEvent = new WheelEvent('wheel', { deltaY: -40, bubbles: true, cancelable: true });
  act(() => editor.dispatchEvent(wheelEvent));
  expect(wheelEvent.defaultPrevented).toBe(false);
  expect(change).not.toHaveBeenCalled();
  expect(widthEditor()).toBe(editor);

  const escape = pressKey(editor, 'Escape');
  expect(escape.defaultPrevented).toBe(true);
  expect(widthEditor()).toBeNull();
  expect(change).not.toHaveBeenCalled();
  expect(widthValue()).toBe(5);
});

test('selects inactive Draw without side effects', () => {
  const callbacks = createToolbar('erase');
  const draw = document.querySelector<HTMLButtonElement>('button[aria-label="画笔"]')!;
  act(() => draw.click());
  expect(callbacks.onSelectTool).toHaveBeenCalledExactlyOnceWith('draw');
});

test('edits active Layer baseWidth directly in Draw Context', () => {
  createToolbar();
  const width = getWidthControl();
  expect(widthValue(width)).toBe(5);
  expect(document.querySelector('input[aria-label="Color"]')).toBeNull();

  act(() => key(width, 'ArrowRight'));
  expect(paper.activeBrush.baseWidth).toBe(0.006);
  expect(brushByLayer.get('layer-2')?.baseWidth).toBe(0.008);
  expect(widthValue(width)).toBe(6);
  expect(width.textContent).toContain('6');
});

test('reflects active Layer width in Draw Context after switching layers', () => {
  const callbacks = createToolbar();
  const width = getWidthControl();
  expect(widthValue(width)).toBe(5);
  expect(document.querySelector('input[aria-label="Color"]')).toBeNull();

  act(() => paper.layers.activate(fakeLayers[1]));
  expect(widthValue()).toBe(8);
  expect(getWidthControl().getAttribute('aria-valuenow')).toBe('8');
  expect(paper.activeBrush.baseWidth).toBe(0.008);
  expect(document.querySelector('input[aria-label="Color"]')).toBeNull();
  expect(callbacks.onSelectTool).not.toHaveBeenCalled();
});

test('erase remains selected after a Layer switch and keeps Erase Context', () => {
  const callbacks = createToolbar('erase');
  act(() => paper.layers.activate(fakeLayers[1]));
  const eraser = document.querySelector<HTMLButtonElement>('button[aria-label="橡皮擦"]')!;
  expect(eraser.getAttribute('aria-checked')).toBe('true');
  expect(widthValue()).toBe(3);
  expect(document.querySelector('input[aria-label="Color"]')).toBeNull();
  expect(paper.activeBrush.baseWidth).toBe(0.008);
  expect(callbacks.onSelectTool).not.toHaveBeenCalled();
});

test('eraser drag continues across multiple accepted width changes', () => {
  const callbacks = createToolbar('erase');
  const change = vi.spyOn(callbacks, 'onEraserWidthChange');
  const control = getWidthControl();
  act(() => startPointer(control, 0));

  for (const [x, expectedWidth] of [[80, 6], [160, 12]]) {
    act(() => movePointer(control, x));
    expect(widthValue()).toBe(expectedWidth);
  }
  act(() => endPointer(control));

  expect(change.mock.calls.map(([width]) => width)).toEqual([6, 12]);
  expect(paper.activeBrush.baseWidth).toBe(0.005);
});

test('eraser width is independent from Brush width and is retained when switching modes', () => {
  const callbacks = createToolbar('erase');
  const change = vi.spyOn(callbacks, 'onEraserWidthChange');
  expect(widthValue()).toBe(3);
  expect(paper.activeBrush.baseWidth).toBe(0.005);

  act(() => key(getWidthControl(), 'ArrowRight'));
  expect(widthValue()).toBe(4);
  expect(change).toHaveBeenCalledExactlyOnceWith(4);
  expect(paper.activeBrush.baseWidth).toBe(0.005);

  act(() => reactRoot?.render(<ToolbarHarness callbacks={callbacks} activeTool="draw" />));
  expect(widthValue()).toBe(5);
  expect(paper.activeBrush.baseWidth).toBe(0.005);

  act(() => reactRoot?.render(<ToolbarHarness callbacks={callbacks} activeTool="erase" />));
  expect(widthValue()).toBe(4);
  expect(paper.activeBrush.baseWidth).toBe(0.005);
});

test('history controls follow committed history and active Layer notifications', () => {
  const callbacks = createToolbar();
  const undo = document.querySelector<HTMLButtonElement>('button[aria-label="撤销"]')!;
  const redo = document.querySelector<HTMLButtonElement>('button[aria-label="重做"]')!;
  const expectHistory = (canUndo: boolean, canRedo: boolean) => {
    expect(undo.disabled).toBe(!canUndo);
    expect(redo.disabled).toBe(!canRedo);
  };
  const updateHistory = (canUndo: boolean, canRedo: boolean) => act(() => {
    activeLayer.canUndo = canUndo;
    activeLayer.canRedo = canRedo;
    emitPaperEvent('contentchange');
  });

  expectHistory(false, false);
  act(() => { undo.click(); redo.click(); });
  expect(callbacks.onUndo).not.toHaveBeenCalled();
  expect(callbacks.onRedo).not.toHaveBeenCalled();

  updateHistory(true, false); // Committed Stroke.
  expectHistory(true, false);
  updateHistory(true, true); // Undo with older history remaining.
  expectHistory(true, true);
  updateHistory(false, true); // Undo reaches the beginning.
  expectHistory(false, true);
  updateHistory(true, false); // Redo reaches the end, or a new Stroke replaces Redo.
  expectHistory(true, false);

  act(() => paper.layers.activate(fakeLayers[1]));
  expectHistory(false, false);
  act(() => paper.layers.activate(fakeLayers[0]));
  expectHistory(true, false);
  updateHistory(false, false); // Clear or replacement with empty history.
  expectHistory(false, false);
  updateHistory(false, true); // Loaded history can contain only Redo.
  expectHistory(false, true);
});

test('forwards undo and redo commands without rendering export', () => {
  activeLayer.canUndo = true;
  activeLayer.canRedo = true;
  const callbacks = createToolbar();

  act(() => document.querySelector<HTMLButtonElement>('button:not([aria-pressed])[aria-label="撤销"]')!.click());
  act(() => document.querySelector<HTMLButtonElement>('button:not([aria-pressed])[aria-label="重做"]')!.click());

  expect(callbacks.onUndo).toHaveBeenCalledOnce();
  expect(callbacks.onRedo).toHaveBeenCalledOnce();
  expect(Array.from(document.querySelectorAll('button')).find((button) => button.textContent === '导出')).toBeUndefined();
});

test('centers the entire toolbar and preserves its geometry across modes on narrow and wide screens', async () => {
  const callbacks = createToolbar();

  for (const viewportWidth of [360, 375, 500, 501, 768]) {
    await page.viewport(viewportWidth, 896);
    const toolbar = document.querySelector<HTMLElement>('[role="toolbar"]')!;
    let drawGeometry: number[] | undefined;

    for (const mode of ['draw', 'erase'] as const) {
      act(() => reactRoot?.render(<ToolbarHarness callbacks={callbacks} activeTool={mode} />));
      const rect = toolbar.getBoundingClientRect();
      expect(rect.left + rect.width / 2).toBeCloseTo(viewportWidth / 2);
      expect(rect.left).toBeGreaterThanOrEqual(16);
      expect(rect.right).toBeLessThanOrEqual(viewportWidth - 16);
      const undo = toolbar.querySelector<HTMLButtonElement>('[aria-label="撤销"]')!;
      const redo = toolbar.querySelector<HTMLButtonElement>('[aria-label="重做"]')!;
      const draw = toolbar.querySelector<HTMLButtonElement>('button[aria-label="画笔"]')!;
      const erase = toolbar.querySelector<HTMLButtonElement>('button[aria-label="橡皮擦"]')!;
      const width = getWidthControl();
      const undoRect = undo.getBoundingClientRect();
      const redoRect = redo.getBoundingClientRect();
      expect(redoRect.left - undoRect.right).toBeCloseTo(viewportWidth <= 500 ? 4 : 8);
      expect(width.getBoundingClientRect().width).toBe(64);
      expect(width.querySelector('svg.lucide-move-horizontal[aria-hidden="true"]')).not.toBeNull();

      const controls = [undo, redo, draw, erase, width];
      for (const control of controls) {
        const controlRect = control.getBoundingClientRect();
        expect(controlRect.left).toBeGreaterThanOrEqual(0);
        expect(controlRect.right).toBeLessThanOrEqual(viewportWidth);
        expect(controlRect.top).toBeGreaterThanOrEqual(0);
        expect(controlRect.bottom).toBeLessThanOrEqual(window.innerHeight);
        expect(controlRect.left).toBeGreaterThanOrEqual(rect.left);
        expect(controlRect.right).toBeLessThanOrEqual(rect.right);
      }
      if (viewportWidth === 360) controls.forEach(expectHitTarget);
      if (viewportWidth <= 500) {
        expect(rect.height).toBe(56);
        expect([undo, redo].map((control) => control.getBoundingClientRect().width)).toEqual([40, 40]);
        expect([undo, redo, draw, erase, width].map((control) => control.getBoundingClientRect().height)).toEqual([40, 40, 40, 40, 40]);
        expect([draw, erase].map((control) => control.getBoundingClientRect().width)).toEqual([52, 52]);
      }

      const geometry = [rect.left, rect.top, rect.width, rect.height];
      for (const selector of ['[aria-label="撤销"]', '[aria-label="重做"]', '[aria-label="绘图模式切换"]', 'button[aria-label="画笔"]', 'button[aria-label="橡皮擦"]', 'button[role="slider"][aria-label="粗细"]']) {
        const controlRect = toolbar.querySelector(selector)!.getBoundingClientRect();
        geometry.push(controlRect.left, controlRect.top, controlRect.width, controlRect.height);
      }
      if (mode === 'draw') drawGeometry = geometry;
      else expect(geometry).toEqual(drawGeometry);
    }
  }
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

test.each(['draw', 'erase'] as const)('repeated %s clicks have no side effects and inactive tools respect the interaction lock', (mode) => {
  const callbacks = createToolbar(mode);
  const activeLabel = mode === 'draw' ? '画笔' : '橡皮擦';
  const otherLabel = mode === 'draw' ? '橡皮擦' : '画笔';
  const active = document.querySelector<HTMLButtonElement>(`[aria-label="${activeLabel}"]`)!;
  const other = document.querySelector<HTMLButtonElement>(`[aria-label="${otherLabel}"]`)!;
  act(() => { active.click(); active.click(); });
  expect(callbacks.onSelectTool).not.toHaveBeenCalled();
  expect(active.getAttribute('aria-checked')).toBe('true');
  expect(active.hasAttribute('aria-expanded')).toBe(false);
  expect(active.hasAttribute('aria-haspopup')).toBe(false);
  expect(active.querySelectorAll('svg')).toHaveLength(1);
  expect(document.querySelector('[role="toolbar"]')!.textContent).not.toContain('清空');
  act(() => reactRoot!.render(<ToolbarHarness callbacks={callbacks} activeTool={mode} canInteract={() => false} />));
  act(() => { active.click(); other.click(); });
  expect(callbacks.onSelectTool).not.toHaveBeenCalled();
  act(() => reactRoot!.render(<ToolbarHarness callbacks={callbacks} activeTool={mode} />));
  act(() => other.click());
  expect(callbacks.onSelectTool).toHaveBeenCalledExactlyOnceWith(mode === 'draw' ? 'erase' : 'draw');
});

test('tool selection shares radio navigation, one Tab entry and rejection of locked keyboard changes', async () => {
  fakeLayers[0].canRedo = true;
  const callbacks = createToolbar();
  let allowed = true;
  function StatefulTools() {
    const [tool, setTool] = useState<ToolType>('draw');
    return <ToolbarHarness
      callbacks={{ ...callbacks, onSelectTool: (next) => { callbacks.onSelectTool(next); setTool(next); } }}
      activeTool={tool}
      canInteract={() => allowed}
    />;
  }
  act(() => reactRoot!.render(<StatefulTools />));
  const draw = document.querySelector<HTMLButtonElement>('[aria-label="画笔"]')!;
  const eraser = document.querySelector<HTMLButtonElement>('[aria-label="橡皮擦"]')!;
  const group = draw.closest('[role="radiogroup"]')!;
  expect(group.getAttribute('aria-orientation')).toBe('horizontal');
  document.querySelector<HTMLButtonElement>('[aria-label="重做"]')!.focus();
  await act(async () => { await userEvent.keyboard('{Tab}'); });
  expect(document.activeElement).toBe(draw);
  for (const [key, selected, other] of [
    ['ArrowRight', eraser, draw], ['ArrowRight', draw, eraser], ['End', eraser, draw], ['Home', draw, eraser],
  ] as const) {
    await act(async () => { await userEvent.keyboard(`{${key}}`); });
    expect(document.activeElement).toBe(selected);
    expect(selected.getAttribute('aria-checked')).toBe('true');
    expect(selected.tabIndex).toBe(0);
    expect(other.tabIndex).toBe(-1);
    const slider = group.querySelector<HTMLElement>('[data-slot="selection-indicator"]')!;
    for (const animation of slider.getAnimations()) animation.finish();
    expect(slider.getBoundingClientRect().left).toBeCloseTo(selected.getBoundingClientRect().left, 1);
    expect(slider.getBoundingClientRect().width).toBeCloseTo(selected.getBoundingClientRect().width, 1);
  }
  expect(callbacks.onSelectTool.mock.calls.flat()).toEqual(['erase', 'draw', 'erase', 'draw']);
  callbacks.onSelectTool.mockClear();
  allowed = false;
  await act(async () => { await userEvent.keyboard('{ArrowRight}{End}'); });
  expect(callbacks.onSelectTool).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(draw);
  expect(draw.getAttribute('aria-checked')).toBe('true');
  await act(async () => { await userEvent.keyboard('{Tab}'); });
  expect(document.activeElement).toBe(getWidthControl());
});

test('输入能力：Toolbar 统一 Hover，触摸切换仍通过 click 且保留已选工具', async () => {
  fakeLayers[0].canUndo = true;
  fakeLayers[0].canRedo = true;
  const callbacks = createToolbar();
  const undo = document.querySelector<HTMLButtonElement>('[aria-label="撤销"]')!;
  const draw = document.querySelector<HTMLButtonElement>('[aria-label="画笔"]')!;
  const eraser = document.querySelector<HTMLButtonElement>('[aria-label="橡皮擦"]')!;
  await expectInputHover(undo);
  await expectInputHover(draw, false);
  const before = await expectInputHover(eraser);
  await tap(eraser);
  expect(callbacks.onSelectTool).toHaveBeenCalledExactlyOnceWith('erase');
  // The harness leaves selection controlled by its owner; clicking cannot latch a local state.
  expect(draw.getAttribute('aria-checked')).toBe('true');
  expect(eraser.getAttribute('aria-checked')).toBe('false');
  if (!hasMouseHover()) expect(feedbackColors(eraser)).toEqual(before);
});

test('按压反馈：Toolbar 保留已选工具，普通动作仅在松手后提交', async () => {
  fakeLayers[0].canUndo = true;
  const callbacks = createToolbar();
  const draw = document.querySelector<HTMLButtonElement>('[aria-label="画笔"]')!;
  const eraser = document.querySelector<HTMLButtonElement>('[aria-label="橡皮擦"]')!;
  const undo = document.querySelector<HTMLButtonElement>('[aria-label="撤销"]')!;
  for (const target of [draw, eraser, undo]) {
    await settleFeedback(target);
    const before = feedbackColors(target);
    await startTouch(target);
    try {
      expect(feedbackColors(target)).not.toEqual(before);
      expect(draw.getAttribute('aria-checked')).toBe('true');
      expect(eraser.getAttribute('aria-checked')).toBe('false');
      expect(callbacks.onSelectTool).not.toHaveBeenCalled();
      expect(callbacks.onUndo).not.toHaveBeenCalled();
    } finally { await endTouch(true); }
    await settleFeedback(target);
    if (!hasMouseHover()) expect(feedbackColors(target)).toEqual(before);
  }
  await startTouch(undo);
  try { expect(callbacks.onUndo).not.toHaveBeenCalled(); }
  finally { await endTouch(); }
  expect(callbacks.onUndo).toHaveBeenCalledOnce();
});

test('英文界面下工具栏、工具切换与粗细控件按英文取词', async () => {
  try {
    // The language is a startup parameter: fixing it here is the path a reload takes.
    initLocale(null, ['en-US']);
    // The narrowest supported Canvas width: English is the longer language here.
    await page.viewport(360, 800);
    createToolbar();

    expect(document.querySelector('[role="toolbar"]')!.getAttribute('aria-label')).toBe('Drawing toolbar');
    const switchGroup = document.querySelector<HTMLElement>('[role="radiogroup"]')!;
    expect(switchGroup.getAttribute('aria-label')).toBe('Drawing mode');
    // The two tools keep the names a reader hears and reads; the value behind them
    // is what the App selects on, so focus return does not depend on the wording.
    const draw = switchGroup.querySelector<HTMLButtonElement>('[data-selection-item][data-value="draw"]')!;
    expect(draw.getAttribute('aria-label')).toBe('Brush');
    expect(draw.title).toBe('Brush');
    const erase = switchGroup.querySelector<HTMLButtonElement>('[data-selection-item][data-value="erase"]')!;
    expect(erase.getAttribute('aria-label')).toBe('Eraser');
    expect(erase.title).toBe('Eraser');

    expect(document.querySelector('[role="toolbar"] [aria-label="Undo"]')).not.toBeNull();
    expect(document.querySelector('[role="toolbar"] [aria-label="Redo"]')).not.toBeNull();
    const width = document.querySelector<HTMLButtonElement>('button[role="slider"]')!;
    expect(width.getAttribute('aria-label')).toBe('Width');
    expect(width.title).toBe('Drag left or right to adjust width; double-click to edit');
    // The value and its unit stay as they are: only the words around them are translated.
    expect(document.querySelector('[role="toolbar"]')!.textContent).not.toMatch(/[一-龥]/);
    // Measured, not assumed: the toolbar is one fixed row, so any longer wording
    // would show up as overflow before it shows up as clipping.
    const bar = document.querySelector<HTMLElement>('[role="toolbar"]')!;
    expect(bar.scrollWidth).toBeLessThanOrEqual(bar.clientWidth);
  } finally {
    initLocale(null, ['zh-CN']);
  }
});
