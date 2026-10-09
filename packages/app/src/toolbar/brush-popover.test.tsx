// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Popover as PopoverPrimitive } from '@base-ui/react/popover';
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import '../style.css';

import { OverlayStackProvider } from '../components/dialog/OverlayStack';

import type { LayerStripLayer, LayerStripPaper } from './layer-rail';
import { BrushPopover } from './brush-popover';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let reactRoot: Root | undefined;

type FakePaper = LayerStripPaper & { replaceLayers(ids: string[], activeId?: string): void };

function createPaper(count = 2): FakePaper {
  let layers: LayerStripLayer[] = [];
  let active!: LayerStripLayer;
  let viewLinked = true;
  let nextId = count + 1;
  const listeners = new Map<'contentchange' | 'viewchange', Set<() => void>>();
  const emit = (type: 'contentchange' | 'viewchange') => listeners.get(type)?.forEach((listener) => listener());
  const makeLayer = (id: string): LayerStripLayer & { color: number; isEnabled: boolean } => ({
    id,
    color: 0x000000ff,
    isEnabled: true,
    get enabled() { return this.isEnabled; },
    setEnabled(enabled) { this.isEnabled = enabled; emit('contentchange'); },
    getColor() { return this.color; },
    setColor(color) { this.color = color; emit('contentchange'); },
  });
  layers = Array.from({ length: count }, (_, index) => makeLayer(`layer-${index + 1}`));
  active = layers[0];
  const requireCurrent = (layer: LayerStripLayer) => { if (!layers.includes(layer)) throw new RangeError('Invalid layer'); };
  const paper: FakePaper = {
    get viewLinked() { return viewLinked; },
    setViewLinked(linked) { if (viewLinked === linked) return; viewLinked = linked; emit('viewchange'); },
    layers: {
      get items() { return layers.slice(); }, get active() { return active; },
      add() { const layer = makeLayer(`layer-${nextId++}`); layers = [...layers, layer]; emit('contentchange'); return layer; },
      remove(layer) { requireCurrent(layer); if (layers.length <= 1) throw new RangeError('Layer collection must contain at least one layer'); const index = layers.indexOf(layer); const wasActive = active === layer; layers = layers.filter((candidate) => candidate !== layer); if (wasActive) active = layers[Math.min(index, layers.length - 1)]; emit('contentchange'); if (wasActive) emit('viewchange'); },
      move(layer, index) { requireCurrent(layer); const old = layers.indexOf(layer); if (index === old) return false; layers.splice(old, 1); layers.splice(index, 0, layer); emit('contentchange'); return true; },
      async duplicate(layer) { requireCurrent(layer); const copy = makeLayer(`layer-${nextId++}`); copy.isEnabled = layer.enabled; layers.splice(layers.indexOf(layer) + 1, 0, copy); active = copy; emit('contentchange'); emit('viewchange'); return copy; },
      activate(layer) { requireCurrent(layer); if (active === layer) return; active = layer; emit('viewchange'); },
    },
    addEventListener(type, listener) { const typeListeners = listeners.get(type) ?? new Set(); typeListeners.add(listener); listeners.set(type, typeListeners); },
    removeEventListener(type, listener) { listeners.get(type)?.delete(listener); },
    replaceLayers(nextIds, nextActive = nextIds[0]) { layers = nextIds.map((id) => makeLayer(id)); active = layers.find((layer) => layer.id === nextActive) ?? layers[0]; emit('contentchange'); emit('viewchange'); },
  };
  return paper;
}

function ControlledBrush({ paper, canInteract = () => true }: { paper: LayerStripPaper; canInteract?: () => boolean }) {
  const [open, setOpen] = useState(false);
  return <OverlayStackProvider><BrushPopover paper={paper} open={open} onOpenChange={setOpen} canInteract={canInteract}>
    <PopoverPrimitive.Trigger aria-label="画笔">画笔</PopoverPrimitive.Trigger>
  </BrushPopover></OverlayStackProvider>;
}

function createBrushPopover(paper = createPaper()) {
  const root = document.createElement('div');
  document.body.append(root);
  act(() => {
    reactRoot = createRoot(root);
    reactRoot.render(<ControlledBrush paper={paper} />);
  });
  return { paper, strip: root };
}
function brushTrigger(strip: HTMLElement) { return strip.querySelector<HTMLButtonElement>('[aria-label="画笔"]')!; }
function openPopover() { return document.querySelector<HTMLElement>('[data-slot="brush-popover"][data-open]'); }
function colorInput() { return document.querySelector<HTMLInputElement>('input[aria-label="Layer Color"]')!; }

function openColorPopover() {
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="编辑图层颜色"]')!.click());
}

function colorPopover() { return document.querySelector<HTMLElement>('[data-slot="layer-color-popover"][data-open]'); }

function enterColor(value: string) {
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(colorInput(), value);
    colorInput().dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function alphaSlider() { return document.querySelector<HTMLElement>('[role="slider"][aria-label="Alpha"]')!; }

function adjustAlpha(keyCode: number) {
  act(() => {
    alphaSlider().dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, keyCode }));
    alphaSlider().dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, keyCode }));
  });
}

afterEach(async () => {
  if (reactRoot) act(() => reactRoot?.unmount());
  reactRoot = undefined;
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.replaceChildren();
  await page.viewport(414, 896);
});

test('removes the nested color panel when the Brush Popover is closed by its owner', () => {
  const { paper } = createBrushPopover();
  const onPopoverOpenChange = vi.fn();
  act(() => reactRoot!.render(<BrushPopover paper={paper} open={true} onOpenChange={onPopoverOpenChange} canInteract={() => true}><PopoverPrimitive.Trigger>画笔</PopoverPrimitive.Trigger></BrushPopover>));
  openColorPopover();
  expect(openPopover()).not.toBeNull();
  expect(colorPopover()).not.toBeNull();

  act(() => reactRoot!.render(<BrushPopover paper={paper} open={false} onOpenChange={onPopoverOpenChange} canInteract={() => true}><PopoverPrimitive.Trigger>画笔</PopoverPrimitive.Trigger></BrushPopover>));
  expect(openPopover()).toBeNull();
  expect(colorPopover()).toBeNull();
});

test('closing the brush panel preserves its height during exit and resets the color panel on immediate reopen', async () => {
  const { strip } = createBrushPopover();
  const trigger = brushTrigger(strip);
  act(() => trigger.click());
  const popup = openPopover()!;
  await vi.waitFor(() => expect(popup.getBoundingClientRect().width).toBeGreaterThan(0));
  openColorPopover();
  expect(colorPopover()).not.toBeNull();
  const height = popup.offsetHeight;

  act(() => trigger.click());
  expect(openPopover()).toBeNull();
  expect(popup.isConnected).toBe(true);
  expect(popup.querySelector('[aria-label="编辑图层颜色"]')).not.toBeNull();
  expect(popup.offsetHeight).toBe(height);
  expect(document.querySelector('[data-slot="layer-color-popover"]')).toBeNull();

  act(() => trigger.click());
  expect(openPopover()).toBe(popup);
  expect(colorPopover()).toBeNull();
  openColorPopover();
  expect(colorPopover()).not.toBeNull();
  expect(openPopover()!.offsetHeight).toBe(height);
});

test('color entry opens a separate panel and closing it preserves the brush panel', async () => {
  const paper = createPaper();
  paper.layers.active.setColor(0x12345680);
  const { strip } = createBrushPopover(paper);
  act(() => brushTrigger(strip).click());
  expect(colorPopover()).toBeNull();
  expect(colorInput()).toBeNull();
  const entry = document.querySelector<HTMLButtonElement>('[aria-label="编辑图层颜色"]')!;
  expect(entry.textContent).toBe('颜色');
  const expectedSwatch = document.createElement('span');
  expectedSwatch.style.backgroundColor = '#12345680';
  expect(entry.querySelector<HTMLElement>('[aria-hidden] > span')?.style.backgroundColor).toBe(expectedSwatch.style.backgroundColor);
  expect(entry.querySelector<HTMLElement>('[aria-hidden]')?.style.borderColor).toBe('rgb(18, 52, 86)');
  openColorPopover();
  expect(colorPopover()).not.toBeNull();
  expect(openPopover()?.contains(colorInput())).toBe(false);
  enterColor('#abcdef40');
  expect(openPopover()).not.toBeNull();
  expect(colorPopover()).not.toBeNull();
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="关闭颜色面板"]')!.click());
  expect(colorPopover()).toBeNull();
  expect(openPopover()).not.toBeNull();
  await vi.waitFor(() => expect(document.activeElement).toBe(entry));
  openColorPopover();
  expect(colorInput().value).toBe('#abcdef40');
  act(() => colorInput().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  expect(colorPopover()).toBeNull();
  expect(openPopover()).not.toBeNull();
  openColorPopover();
  act(() => brushTrigger(strip).click());
  expect(openPopover()).toBeNull();
  expect(colorPopover()).toBeNull();
});

test.each([
  ['#12abef80', 0x12abef80],
  ['#12345600', 0x12345600],
  ['#abc', 0xaabbccff],
  ['#abcd', 0xaabbccdd],
])('color input normalizes %s and preserves RGBA', (hex, expected) => {
  const { paper, strip } = createBrushPopover();
  act(() => brushTrigger(strip).click());
  openColorPopover();
  enterColor(hex);
  expect(paper.layers.active.getColor()).toBe(expected);
  expect(colorInput().value).toBe(`#${expected.toString(16).padStart(8, '0')}`);
});

test('color controls follow external SDK changes, active layers, and Paper loads', () => {
  const { paper, strip } = createBrushPopover();
  act(() => brushTrigger(strip).click());
  openColorPopover();
  act(() => paper.layers.active.setColor(0x12345678));
  expect(colorInput().value).toBe('#12345678');
  act(() => paper.layers.items[1].setColor(0xabcdef80));
  act(() => paper.layers.activate(paper.layers.items[1]));
  expect(colorPopover()).toBeNull();
  openColorPopover();
  expect(colorInput().value).toBe('#abcdef80');
  act(() => paper.replaceLayers(['loaded']));
  expect(colorPopover()).toBeNull();
  openColorPopover();
  expect(colorInput().value).toBe('#000000ff');
});

test('alpha keyboard edits preserve RGB at zero opacity and survive reopening', () => {
  const paper = createPaper();
  paper.layers.active.setColor(0x12345600);
  const { strip } = createBrushPopover(paper);
  act(() => brushTrigger(strip).click());
  openColorPopover();
  expect(colorInput().value).toBe('#12345600');
  adjustAlpha(39);
  expect(paper.layers.active.getColor()).toBe(0x1234560d);
  act(() => brushTrigger(strip).click());
  act(() => brushTrigger(strip).click());
  expect(colorPopover()).toBeNull();
  openColorPopover();
  expect(colorInput().value).toBe('#1234560d');
});

test.each(['mouse', 'touch'])('alpha slider updates the SDK while dragging with %s', (inputType) => {
  const { paper, strip } = createBrushPopover();
  act(() => brushTrigger(strip).click());
  openColorPopover();
  const slider = alphaSlider();
  const rect = slider.getBoundingClientRect();
  const point = (fraction: number) => ({ clientX: rect.left + rect.width * fraction, clientY: rect.top + rect.height / 2 });
  const sendTouch = (type: string, fraction: number) => {
    const position = point(fraction);
    // Synthetic Touch coordinates are independent; react-colorful reads pageX/pageY.
    const contact = new Touch({ identifier: 10, target: slider, ...position, pageX: position.clientX + window.scrollX, pageY: position.clientY + window.scrollY });
    const ended = type === 'touchend';
    (type === 'touchstart' ? slider : window).dispatchEvent(new TouchEvent(type, {
      bubbles: true, cancelable: true, touches: ended ? [] : [contact], changedTouches: [contact],
    }));
  };
  act(() => {
    if (inputType === 'mouse') slider.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, buttons: 1, ...point(0.5) }));
    else sendTouch('touchstart', 0.5);
  });
  expect(paper.layers.active.getColor()).toBe(0x00000080);
  act(() => {
    if (inputType === 'mouse') window.dispatchEvent(new MouseEvent('mousemove', { buttons: 1, ...point(0.25) }));
    else sendTouch('touchmove', 0.25);
  });
  expect(paper.layers.active.getColor()).toBe(0x00000040);
  act(() => {
    if (inputType === 'mouse') window.dispatchEvent(new MouseEvent('mouseup'));
    else sendTouch('touchend', 0.25);
  });
});


test('changing the active Layer ends the old picker drag without writing its color to the new Layer', () => {
  const { paper, strip } = createBrushPopover();
  const oldLayer = paper.layers.active;
  paper.layers.items[1].setColor(0xabcdef80);
  act(() => brushTrigger(strip).click());
  openColorPopover();
  const slider = alphaSlider();
  const rect = slider.getBoundingClientRect();
  act(() => slider.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, buttons: 1, clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 })));
  const oldColor = oldLayer.getColor();
  act(() => paper.layers.activate(paper.layers.items[1]));
  expect(colorPopover()).toBeNull();
  act(() => window.dispatchEvent(new MouseEvent('mousemove', { buttons: 1, clientX: rect.left, clientY: rect.top })));
  act(() => window.dispatchEvent(new MouseEvent('mouseup')));
  expect(paper.layers.active.getColor()).toBe(0xabcdef80);
  expect(oldLayer.getColor()).toBe(oldColor);
  openColorPopover();
  enterColor('#123456');
  expect(paper.layers.active.getColor()).toBe(0x123456ff);
  expect(oldLayer.getColor()).toBe(oldColor);
});

test('color edits finish the active stroke before writing and report SDK failures', () => {
  const { paper, strip } = createBrushPopover();
  const beforeMutation = vi.fn();
  act(() => reactRoot!.render(<BrushPopover paper={paper} open onOpenChange={vi.fn()} canInteract={() => true} onBeforeMaterialMutation={beforeMutation}>
    <PopoverPrimitive.Trigger aria-label="画笔">画笔</PopoverPrimitive.Trigger>
  </BrushPopover>));
  openColorPopover();
  const setColor = vi.spyOn(paper.layers.active, 'setColor').mockImplementation(() => {
    expect(beforeMutation).toHaveBeenCalledOnce();
    throw new Error('Layer is no longer available');
  });
  enterColor('#123456');
  expect(setColor).toHaveBeenCalledWith(0x123456ff);
  expect(openPopover()?.querySelector('[role="alert"]')?.textContent).toBe('Layer is no longer available');
  act(() => paper.layers.activate(paper.layers.items[1]));
  expect(openPopover()?.querySelector('[role="alert"]')).toBeNull();
  expect(brushTrigger(strip)).not.toBeNull();
});
