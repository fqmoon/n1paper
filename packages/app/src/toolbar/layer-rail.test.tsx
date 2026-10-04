// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import '../style.css';

import { LayerRail, type LayerStripLayer, type LayerStripPaper } from './layer-rail';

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

function ControlledLayerRail({ paper, beforeMutation, onClearLayer }: { paper: LayerStripPaper; beforeMutation?: () => void; onClearLayer?: () => void }) {
  const [popoverOpen, setPopoverOpen] = useState(false);
  return <LayerRail paper={paper} popoverOpen={popoverOpen} onPopoverOpenChange={setPopoverOpen} onBeforeLayerMutation={beforeMutation} onClearLayer={onClearLayer} />;
}

function createLayerRail(paper = createPaper(), beforeMutation?: () => void, options: { parent?: HTMLElement; onClearLayer?: () => void } = {}) {
  const root = document.createElement('div');
  (options.parent ?? document.body).append(root);
  act(() => {
    reactRoot = createRoot(root);
    reactRoot.render(<ControlledLayerRail paper={paper} beforeMutation={beforeMutation} onClearLayer={options.onClearLayer} />);
  });
  return { paper, root, strip: root.querySelector<HTMLElement>('[role="group"][aria-label="图层列表"]')! };
}

function layerButtons(strip: HTMLElement) {
  return Array.from(strip.querySelectorAll<HTMLButtonElement>('button[aria-label^="图层 "]'))
    .sort((a, b) => Number(a.textContent) - Number(b.textContent));
}
function openPopover() { return document.querySelector<HTMLElement>('[data-slot="layer-popover"][data-open]'); }

function colorInput() { return document.querySelector<HTMLInputElement>('input[aria-label="Layer Color"]')!; }

function openColorPopover() {
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="编辑图层颜色"]')!.click());
}

function colorPopover() { return document.querySelector<HTMLElement>('[data-slot="layer-color-popover"][data-open]'); }

function expectWithinViewport(element: HTMLElement) {
  const rect = element.getBoundingClientRect();
  expect(rect.width).toBeGreaterThan(0);
  expect(rect.height).toBeGreaterThan(0);
  expect(rect.left).toBeGreaterThanOrEqual(0);
  expect(rect.right).toBeLessThanOrEqual(window.innerWidth);
  expect(rect.top).toBeGreaterThanOrEqual(0);
  expect(rect.bottom).toBeLessThanOrEqual(window.innerHeight);
}

function expectHitTarget(element: HTMLElement) {
  expectWithinViewport(element);
  const rect = element.getBoundingClientRect();
  const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
  expect(hit && (hit === element || element.contains(hit))).toBe(true);
}

test('removes the nested color panel when the Layer Popover is closed by its owner', () => {
  const { paper } = createLayerRail();
  const onPopoverOpenChange = vi.fn();
  act(() => reactRoot!.render(<LayerRail paper={paper} popoverOpen={true} onPopoverOpenChange={onPopoverOpenChange} />));
  openColorPopover();
  expect(openPopover()).not.toBeNull();
  expect(colorPopover()).not.toBeNull();

  act(() => reactRoot!.render(<LayerRail paper={paper} popoverOpen={false} onPopoverOpenChange={onPopoverOpenChange} />));
  expect(openPopover()).toBeNull();
  expect(colorPopover()).toBeNull();
});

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

function pointer(type: string, y: number, pointerType = 'mouse', x = 50) {
  return new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType, button: 0, clientX: x, clientY: y });
}

function touch(type: string, button: HTMLButtonElement, y: number, x = 50) {
  const point = new Touch({ identifier: 7, target: button, clientX: x, clientY: y });
  const ended = type === 'touchend' || type === 'touchcancel';
  return new TouchEvent(type, {
    bubbles: true, cancelable: true,
    touches: ended ? [] : [point],
    targetTouches: ended ? [] : [point],
    changedTouches: [point],
  });
}

function mockRows(strip: HTMLElement) {
  const scroller = strip.querySelector<HTMLElement>('[class*="layerScrollArea"]')!;
  vi.spyOn(scroller, 'getBoundingClientRect').mockReturnValue({ left: 0, right: 100, top: 0, bottom: 300 } as DOMRect);
  const rows = Array.from(scroller.querySelectorAll<HTMLElement>('[data-layer-id]'));
  rows.forEach((row, index) => vi.spyOn(row, 'getBoundingClientRect').mockReturnValue({ left: 0, right: 100, top: index * 50, bottom: (index + 1) * 50, width: 100, height: 50 } as DOMRect));
  return rows;
}

afterEach(async () => {
  if (reactRoot) act(() => reactRoot?.unmount());
  reactRoot = undefined;
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.replaceChildren();
  await page.viewport(414, 896);
});

test('renders a single layer and disables deletion', () => {
  const { strip } = createLayerRail(createPaper(1));
  expect(layerButtons(strip).map((button) => button.textContent)).toEqual(['1']);
  expect(layerButtons(strip)[0].getAttribute('aria-pressed')).toBe('true');
  act(() => layerButtons(strip)[0].click());
  expect(document.querySelector<HTMLButtonElement>('[aria-label="Delete Layer 1"]')?.disabled).toBe(true);
});

test('layer popover opens to the left without covering the layer index', async () => {
  const { strip } = createLayerRail(createPaper(1));
  const index = layerButtons(strip)[0];
  act(() => index.click());
  await vi.waitFor(() => {
    const popup = openPopover()!;
    const gap = index.getBoundingClientRect().left - popup.getBoundingClientRect().right;
    expect(gap).toBeGreaterThan(0);
    expect(gap).toBeLessThanOrEqual(20);
  });
});

test('renders layers 1 to N from top to bottom and opens the menu only on a second click', () => {
  const paper = createPaper(3);
  const { strip } = createLayerRail(paper);
  expect(Array.from(strip.querySelectorAll<HTMLElement>('[data-layer-id] button[aria-label^="图层 "]')).map((button) => button.textContent)).toEqual(['1', '2', '3']);
  expect(strip.querySelector('[class*="layerScrollArea"]')).not.toBeNull();
  act(() => layerButtons(strip)[2].click());
  expect(paper.layers.active.id).toBe('layer-3');
  expect(layerButtons(strip).map((button) => button.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'true']);
  expect(openPopover()).toBeNull();
  act(() => layerButtons(strip)[2].click());
  expect(openPopover()?.textContent).toContain('图层 3');
});

test('switching layers preserves button nodes and the original anchor throughout the exit animation', async () => {
  const { strip, paper } = createLayerRail(createPaper(3));
  const buttons = layerButtons(strip);
  act(() => buttons[0].click());
  await vi.waitFor(() => expect(openPopover()!.getBoundingClientRect().width).toBeGreaterThan(0));
  const popup = openPopover()!;
  const positioner = popup.parentElement!;
  await vi.waitFor(() => expect(positioner.getBoundingClientRect().left).toBeGreaterThan(20));
  const originalX = positioner.getBoundingClientRect().left;
  act(() => buttons[1].click());
  expect(paper.layers.active.id).toBe('layer-2');
  layerButtons(strip).forEach((button, index) => expect(button).toBe(buttons[index]));
  expect(openPopover()).toBeNull();
  expect(popup.isConnected).toBe(true);

  let samples = 0;
  await new Promise<void>((resolve, reject) => {
    const deadline = performance.now() + 1000;
    const sample = () => {
      try {
        if (!popup.isConnected) {
          expect(samples).toBeGreaterThan(0);
          resolve();
          return;
        }
        expect(buttons[0].isConnected).toBe(true);
        expect(positioner.getBoundingClientRect().left).toBeCloseTo(originalX, 0);
        expect(performance.now()).toBeLessThan(deadline);
        samples += 1;
        requestAnimationFrame(sample);
      } catch (error) { reject(error); }
    };
    requestAnimationFrame(sample);
  });
  act(() => buttons[1].click());
  expect(openPopover()?.textContent).toContain('图层 2');
});

test('deleting a layer immediately unmounts both popovers before the removed anchor can be positioned', () => {
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  const { strip, paper } = createLayerRail(createPaper(2));
  act(() => layerButtons(strip)[0].click());
  openColorPopover();
  expect(colorPopover()).not.toBeNull();
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="Delete Layer 1"]')!.click());
  expect(paper.layers.active.id).toBe('layer-2');
  expect(document.querySelector('[data-slot="layer-popover"]')).toBeNull();
  expect(document.querySelector('[data-slot="layer-color-popover"]')).toBeNull();
});

test('a failed layer deletion preserves the open panel and reports the error', () => {
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  const { strip, paper } = createLayerRail(createPaper(2));
  vi.spyOn(paper.layers, 'remove').mockImplementation(() => { throw new Error('Remove failed'); });
  act(() => layerButtons(strip)[0].click());
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="Delete Layer 1"]')!.click());
  expect(paper.layers.items).toHaveLength(2);
  expect(openPopover()).not.toBeNull();
  expect(openPopover()?.querySelector('[role="alert"]')?.textContent).toBe('Remove failed');
});

test('updates from SDK changes and PAPER loads without a local layer copy', () => {
  const paper = createPaper(1);
  const { strip } = createLayerRail(paper);
  act(() => paper.replaceLayers(['bottom', 'middle', 'top'], 'top'));
  expect(Array.from(strip.querySelectorAll<HTMLElement>('[data-layer-id] button[aria-label^="图层 "]')).map((button) => button.textContent)).toEqual(['1', '2', '3']);
  expect(layerButtons(strip).map((button) => button.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'true']);
  expect(layerButtons(strip)[2].querySelector('svg')).toBeNull();
  expect(layerButtons(strip)[2].querySelector('[class*="layerIndex"]')?.textContent).toBe('3');
});

test('active layer toggles its popover and its controls update the active SDK layer', async () => {
  const paper = createPaper();
  const { strip } = createLayerRail(paper);
  act(() => layerButtons(strip)[0].click());
  expect(openPopover()?.textContent).toContain('图层 1');
  openColorPopover();
  expect(colorInput().value).toBe('#000000ff');
  expect(colorInput().type).toBe('text');
  enterColor('#12abef');
  expect(paper.layers.active.getColor()).toBe(0x12abefff);
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="Disable Layer"]')!.click());
  expect(paper.layers.active.enabled).toBe(false);
  expect(layerButtons(strip)[0].getAttribute('aria-label')).toContain('已禁用');
  await act(async () => { document.querySelector<HTMLButtonElement>('[aria-label="Duplicate Layer"]')!.click(); });
  expect(paper.layers.items).toHaveLength(3);
  expect(paper.layers.active.id).toBe('layer-3');
  expect(openPopover()).toBeNull();
  act(() => layerButtons(strip)[2].click());
  expect(openPopover()).toBeNull();
  act(() => layerButtons(strip)[2].click());
  expect(openPopover()?.textContent).toContain('图层 3');
});

test('color entry opens a separate panel and closing it preserves the layer panel', async () => {
  const paper = createPaper();
  paper.layers.active.setColor(0x12345680);
  const { strip } = createLayerRail(paper);
  act(() => layerButtons(strip)[0].click());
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
  act(() => layerButtons(strip)[0].click());
  expect(openPopover()).toBeNull();
  expect(colorPopover()).toBeNull();
});

test.each([
  ['#12abef80', 0x12abef80],
  ['#12345600', 0x12345600],
  ['#abc', 0xaabbccff],
  ['#abcd', 0xaabbccdd],
])('color input normalizes %s and preserves RGBA', (hex, expected) => {
  const { paper, strip } = createLayerRail();
  act(() => layerButtons(strip)[0].click());
  openColorPopover();
  enterColor(hex);
  expect(paper.layers.active.getColor()).toBe(expected);
  expect(colorInput().value).toBe(`#${expected.toString(16).padStart(8, '0')}`);
});

test('color controls follow external SDK changes, active layers, and Paper loads', () => {
  const { paper, strip } = createLayerRail();
  act(() => layerButtons(strip)[0].click());
  openColorPopover();
  act(() => paper.layers.active.setColor(0x12345678));
  expect(colorInput().value).toBe('#12345678');
  act(() => paper.layers.items[1].setColor(0xabcdef80));
  act(() => layerButtons(strip)[1].click());
  act(() => layerButtons(strip)[1].click());
  expect(colorPopover()).toBeNull();
  openColorPopover();
  expect(colorInput().value).toBe('#abcdef80');
  act(() => paper.replaceLayers(['loaded']));
  expect(colorPopover()).toBeNull();
  openColorPopover();
  expect(colorInput().value).toBe('#000000ff');
});

test('alpha keyboard edits preserve RGB at zero opacity and survive reopening', () => {
  const beforeMutation = vi.fn();
  const paper = createPaper();
  paper.layers.active.setColor(0x12345600);
  const { strip } = createLayerRail(paper, beforeMutation);
  act(() => layerButtons(strip)[0].click());
  openColorPopover();
  expect(colorInput().value).toBe('#12345600');
  adjustAlpha(39);
  expect(paper.layers.active.getColor()).toBe(0x1234560d);
  expect(beforeMutation).toHaveBeenCalledOnce();
  act(() => layerButtons(strip)[0].click());
  act(() => layerButtons(strip)[0].click());
  expect(colorPopover()).toBeNull();
  openColorPopover();
  expect(colorInput().value).toBe('#1234560d');
});

test.each(['mouse', 'touch'])('alpha slider updates the SDK while dragging with %s', (inputType) => {
  const { paper, strip } = createLayerRail();
  act(() => layerButtons(strip)[0].click());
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

test('switching layers closes the current menu; clicking the new active index opens it', () => {
  const paper = createPaper(3);
  const { strip } = createLayerRail(paper);
  act(() => layerButtons(strip)[0].click());
  expect(openPopover()?.textContent).toContain('图层 1');
  act(() => layerButtons(strip)[1].click());
  expect(paper.layers.active.id).toBe('layer-2');
  expect(openPopover()).toBeNull();
  act(() => layerButtons(strip)[1].click());
  expect(openPopover()?.textContent).toContain('图层 2');
  expect(layerButtons(strip)[1].getAttribute('aria-expanded')).toBe('true');
});

test('duplicate waits for completion, blocks conflicting actions, and reports a failed copy', async () => {
  const paper = createPaper();
  const { strip } = createLayerRail(paper);
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => { finish = resolve; });
  const actualDuplicate = paper.layers.duplicate.bind(paper.layers);
  const duplicate = vi.spyOn(paper.layers, 'duplicate').mockImplementationOnce(async (layer) => {
    await pending;
    return actualDuplicate(layer);
  });
  act(() => layerButtons(strip)[0].click());
  openColorPopover();
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="Duplicate Layer"]')!.click());
  expect(duplicate).toHaveBeenCalledOnce();
  expect(document.querySelector<HTMLButtonElement>('[aria-label="Delete Layer 1"]')?.disabled).toBe(true);
  expect(strip.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')?.disabled).toBe(true);
  expect(paper.layers.items).toHaveLength(2);
  expect(document.querySelector<HTMLButtonElement>('[aria-label="编辑图层颜色"]')?.disabled).toBe(true);
  expect(colorInput().disabled).toBe(true);
  expect(alphaSlider().closest('[role="group"]')?.hasAttribute('inert')).toBe(true);
  enterColor('#12345680');
  adjustAlpha(37);
  expect(paper.layers.active.getColor()).toBe(0x000000ff);
  await act(async () => { finish(); await pending; });
  expect(paper.layers.active.id).toBe('layer-3');
  expect(openPopover()).toBeNull();

  duplicate.mockImplementationOnce(async () => { throw new Error('copy failed'); });
  act(() => layerButtons(strip)[2].click());
  expect(openPopover()).toBeNull();
  act(() => layerButtons(strip)[2].click());
  await act(async () => { document.querySelector<HTMLButtonElement>('[aria-label="Duplicate Layer"]')!.click(); });
  expect(document.querySelector('[role="alert"]')?.textContent).toContain('copy failed');
  expect(paper.layers.items).toHaveLength(3);
});

test('prepares an idle stroke before mutations and preserves the SDK state on preparation failure', () => {
  const paper = createPaper(2);
  const before = vi.fn();
  const { strip } = createLayerRail(paper, before);
  const move = vi.spyOn(paper.layers, 'move');
  act(() => layerButtons(strip)[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })));
  expect(before).toHaveBeenCalledOnce();
  expect(before.mock.invocationCallOrder[0]).toBeLessThan(move.mock.invocationCallOrder[0]);
  act(() => layerButtons(strip)[1].click());
  before.mockImplementationOnce(() => { throw new Error('stroke end failed'); });
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="Disable Layer"]')!.click());
  expect(document.querySelector('[role="alert"]')?.textContent).toContain('stroke end failed');
  expect(paper.layers.active.enabled).toBe(true);
});

test('keeps Link outside the vertical scroll area and reflects SDK link changes', () => {
  const paper = createPaper();
  const { strip } = createLayerRail(paper);
  const link = strip.querySelector<HTMLButtonElement>('button[aria-label="Link"]')!;
  const scroller = strip.querySelector<HTMLElement>('[class*="layerScrollArea"]')!;
  expect(getComputedStyle(scroller).overflowY).toBe('auto');
  expect(getComputedStyle(scroller).overflowX).toBe('hidden');
  expect(getComputedStyle(layerButtons(strip)[0]).touchAction).toBe('pan-y');
  expect(scroller.contains(link)).toBe(false);
  expect(getComputedStyle(link).flexShrink).toBe('0');
  act(() => link.click());
  expect(paper.viewLinked).toBe(false);
  expect(strip.querySelector('button[aria-label="Unlink"]')).not.toBeNull();
  act(() => paper.setViewLinked(true));
  expect(strip.querySelector('button[aria-label="Link"]')).not.toBeNull();
});

test('vertical rail geometry fits one layer and scrolls a tall stack while Link stays fixed and Add scrolls', () => {
  const one = createLayerRail(createPaper(1));
  const oneRailRect = one.strip.getBoundingClientRect();
  const oneScroller = one.strip.querySelector<HTMLElement>('[class*="layerScrollArea"]')!;
  const oneAdd = one.strip.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!;
  expect(oneRailRect.height).toBeGreaterThan(oneScroller.clientHeight);
  expect(oneRailRect.top + oneRailRect.height / 2).toBeCloseTo(window.innerHeight / 2, 0);
  expect(oneScroller.scrollHeight).toBeGreaterThanOrEqual(oneScroller.clientHeight);
  expect(oneAdd.getBoundingClientRect().bottom).toBeLessThanOrEqual(oneScroller.getBoundingClientRect().bottom);

  act(() => reactRoot?.unmount());
  reactRoot = undefined;
  document.body.replaceChildren();
  const many = createLayerRail(createPaper(80));
  const railRect = many.strip.getBoundingClientRect();
  const scroller = many.strip.querySelector<HTMLElement>('[class*="layerScrollArea"]')!;
  const link = many.strip.querySelector<HTMLButtonElement>('button[aria-label="Link"]')!;
  const add = many.strip.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!;
  expect(railRect.height).toBeLessThan(window.innerHeight);
  expect(railRect.top + railRect.height / 2).toBeCloseTo(window.innerHeight / 2, 0);
  expect(scroller.clientHeight).toBeLessThan(scroller.scrollHeight);
  expect(link.getBoundingClientRect().top).toBeLessThan(scroller.getBoundingClientRect().top);
  expect(link.getBoundingClientRect().bottom).toBeLessThanOrEqual(scroller.getBoundingClientRect().top);
  expect(add.getBoundingClientRect().bottom).toBeGreaterThan(scroller.getBoundingClientRect().bottom);
  const linkTop = link.getBoundingClientRect().top;
  scroller.scrollTop = scroller.scrollHeight;
  expect(link.getBoundingClientRect().top).toBe(linkTop);
  expect(add.getBoundingClientRect().bottom).toBeLessThanOrEqual(scroller.getBoundingClientRect().bottom);
});

test('rail stays against the Canvas right edge without occupying a sidebar column', () => {
  const { strip, root } = createLayerRail(createPaper(40));
  root.style.cssText = 'position: relative; width: 240px; height: 320px;';
  const canvas = root.getBoundingClientRect();
  const rail = strip.getBoundingClientRect();
  const link = strip.querySelector<HTMLButtonElement>('button[aria-label="Link"]')!;
  const scroller = strip.querySelector<HTMLElement>('[class*="layerScrollArea"]')!;
  expect(rail.right).toBeCloseTo(canvas.right - 16, 0);
  expect(rail.width).toBeLessThan(60);
  expect(rail.top + rail.height / 2).toBeCloseTo(canvas.top + canvas.height / 2, 0);
  expect(link.getBoundingClientRect().bottom).toBeLessThan(scroller.getBoundingClientRect().top);
  expect(scroller.clientHeight).toBeLessThan(scroller.scrollHeight);
});

test('LayerRail, LayerPopover, and ColorPopover fit and remain hittable on a 360px Canvas', async () => {
  await page.viewport(360, 800);
  document.body.innerHTML = `
    <div class="app-shell sidebar-collapsed">
      <aside class="sidebar"></aside>
      <main class="main"><div class="canvas-area"><div id="layer-rail-root"></div></div></main>
    </div>
  `;
  const canvas = document.querySelector<HTMLElement>('.canvas-area')!;
  const { strip } = createLayerRail(createPaper(2), undefined, { parent: canvas, onClearLayer: vi.fn() });
  const canvasRect = canvas.getBoundingClientRect();
  const rail = strip.getBoundingClientRect();
  expectWithinViewport(strip);
  expect(rail.right).toBeCloseTo(canvasRect.right - 16, 0);
  expect(rail.left).toBeGreaterThanOrEqual(canvasRect.left);

  const link = strip.querySelector<HTMLButtonElement>('button[aria-label="Link"]')!;
  const index = layerButtons(strip)[0];
  const add = strip.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!;
  [link, index, add].forEach(expectHitTarget);
  act(() => index.click());
  const layerPanel = openPopover()!;
  expect(layerPanel).not.toBeNull();
  expectWithinViewport(layerPanel);
  const template = Array.from(layerPanel.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent?.trim() === '模板库')!;
  const layerControls = [
    layerPanel.querySelector<HTMLButtonElement>('[aria-label="编辑图层颜色"]')!,
    template,
    layerPanel.querySelector<HTMLButtonElement>('[aria-label="Edit WGSL"]')!,
    layerPanel.querySelector<HTMLButtonElement>('[aria-label="Disable Layer"]')!,
    layerPanel.querySelector<HTMLButtonElement>('[aria-label="Duplicate Layer"]')!,
    Array.from(layerPanel.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent?.trim() === '清空图层')!,
    layerPanel.querySelector<HTMLButtonElement>('[aria-label="Delete Layer 1"]')!,
  ];
  layerControls.forEach(expectHitTarget);

  openColorPopover();
  const colorPanel = colorPopover()!;
  expect(colorPanel).not.toBeNull();
  expectWithinViewport(colorPanel);
  expectHitTarget(colorInput());
  expectHitTarget(alphaSlider());
  const closeColor = colorPanel.querySelector<HTMLButtonElement>('[aria-label="关闭颜色面板"]')!;
  expectHitTarget(closeColor);
});

test('layer numbers of one, two, and three digits keep minimum button width', () => {
  const { strip, paper } = createLayerRail(createPaper(120));
  act(() => paper.replaceLayers(Array.from({ length: 120 }, (_, i) => `layer-${i + 1}`), 'layer-120'));
  const widths = ['图层 1', '图层 10', '图层 100'].map((label) => strip.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!.getBoundingClientRect().width);
  expect(widths[0]).toBeGreaterThanOrEqual(36);
  expect(widths[1]).toBeGreaterThanOrEqual(widths[0]);
  expect(widths[2]).toBeGreaterThanOrEqual(widths[1]);
});

test('active and disabled visual state is preserved', () => {
  const paper = createPaper(2);
  const { strip } = createLayerRail(paper);
  act(() => paper.layers.items[0].setEnabled(false));
  const disabled = strip.querySelector<HTMLButtonElement>('button[aria-label="图层 1（已禁用）"]')!;
  expect(disabled.className).toContain('layerDisabled');
  act(() => disabled.click());
  expect(disabled.getAttribute('aria-pressed')).toBe('true');
  expect(disabled.className).toContain('layerActive');
  expect(disabled.className).toContain('layerDisabled');
  expect(openPopover()).not.toBeNull();
});

test('adds and deletes through the SDK, following activation and fallback', () => {
  const confirmation = vi.spyOn(window, 'confirm').mockReturnValue(true);
  const paper = createPaper(3);
  const { strip } = createLayerRail(paper);
  act(() => strip.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!.click());
  expect(paper.layers.items.map((layer) => layer.id)).toEqual(['layer-1', 'layer-2', 'layer-3', 'layer-4']);
  expect(paper.layers.active.id).toBe('layer-4');
  act(() => layerButtons(strip).find((button) => button.textContent === '2')!.click());
  expect(openPopover()).toBeNull();
  act(() => layerButtons(strip).find((button) => button.textContent === '2')!.click());
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="Delete Layer 2"]')!.click());
  expect(paper.layers.items.map((layer) => layer.id)).toEqual(['layer-1', 'layer-3', 'layer-4']);
  expect(paper.layers.active.id).toBe('layer-3');
  expect(confirmation).toHaveBeenCalledWith('确定删除当前图层？此操作不可撤销！');
  expect(openPopover()).toBeNull();
});

test('cancelling layer deletion preserves the layer and open popover without starting a mutation', () => {
  const confirmation = vi.spyOn(window, 'confirm').mockReturnValue(false);
  const beforeMutation = vi.fn();
  const paper = createPaper(2);
  const remove = vi.spyOn(paper.layers, 'remove');
  const { strip } = createLayerRail(paper, beforeMutation);
  act(() => layerButtons(strip)[0].click());
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="Delete Layer 1"]')!.click());
  expect(confirmation).toHaveBeenCalledWith('确定删除当前图层？此操作不可撤销！');
  expect(remove).not.toHaveBeenCalled();
  expect(beforeMutation).not.toHaveBeenCalled();
  expect(paper.layers.items.map((layer) => layer.id)).toEqual(['layer-1', 'layer-2']);
  expect(paper.layers.active.id).toBe('layer-1');
  expect(openPopover()).not.toBeNull();
});

test('layer rows contain only the index, with no permanent drag handle', () => {
  const { strip } = createLayerRail(createPaper(3));
  expect(strip.querySelector('[class*="layerDragHandle"]')).toBeNull();
  expect(Array.from(strip.querySelectorAll('[data-layer-id]')).map((row) => row.querySelectorAll('button').length)).toEqual([1, 1, 1]);
});

test('moves layers by ArrowUp/Down in physical SDK order without changing activation', () => {
  const paper = createPaper(3);
  const { strip } = createLayerRail(paper);
  const move = vi.spyOn(paper.layers, 'move');
  const topIndex = layerButtons(strip)[0];
  act(() => topIndex.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })));
  expect(paper.layers.items.map((layer) => layer.id)).toEqual(['layer-2', 'layer-1', 'layer-3']);
  expect(strip.querySelector('[data-layer-id="layer-1"] button[aria-label^="图层 "]')?.textContent).toBe('2');
  expect(paper.layers.active.id).toBe('layer-1');
  expect(move).toHaveBeenCalledWith(paper.layers.active, 1);
  const bottomIndex = layerButtons(strip)[2];
  act(() => bottomIndex.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true })));
  expect(paper.layers.items.map((layer) => layer.id)).toEqual(['layer-2', 'layer-3', 'layer-1']);
});

test('pointer drag uses vertical geometry and commits once at the physical final index', () => {
  const paper = createPaper(3);
  const { strip } = createLayerRail(paper);
  const move = vi.spyOn(paper.layers, 'move');
  const rows = mockRows(strip);
  const index = rows[0].querySelector<HTMLButtonElement>('button[aria-label^="图层 "]')!;
  vi.spyOn(index, 'setPointerCapture').mockImplementation(() => {});
  act(() => { index.dispatchEvent(pointer('pointerdown', 25)); index.dispatchEvent(pointer('pointerup', 25)); });
  expect(move).not.toHaveBeenCalled();
  act(() => { index.dispatchEvent(pointer('pointerdown', 25)); index.dispatchEvent(pointer('pointermove', 125)); index.dispatchEvent(pointer('pointercancel', 125)); });
  expect(move).not.toHaveBeenCalled();
  act(() => { index.dispatchEvent(pointer('pointerdown', 25)); index.dispatchEvent(pointer('pointermove', 125)); index.dispatchEvent(pointer('pointerup', 125)); });
  expect(move).toHaveBeenCalledOnce();
  expect(paper.layers.items.map((layer) => layer.id)).toEqual(['layer-2', 'layer-3', 'layer-1']);
  expect(strip.querySelector('[data-layer-id="layer-1"] button[aria-label^="图层 "]')?.textContent).toBe('3');
  expect(move).toHaveBeenCalledWith(paper.layers.items[2], 2);
  expect(paper.layers.active.id).toBe('layer-1');
});

test('desktop threshold preserves click semantics, while a drag never activates or opens the menu', () => {
  const paper = createPaper(3);
  const { strip } = createLayerRail(paper);
  const move = vi.spyOn(paper.layers, 'move');
  const rows = mockRows(strip);
  const inactive = rows[1].querySelector<HTMLButtonElement>('button')!;
  vi.spyOn(inactive, 'setPointerCapture').mockImplementation(() => {});
  act(() => {
    inactive.dispatchEvent(pointer('pointerdown', 75));
    inactive.dispatchEvent(pointer('pointermove', 80));
    inactive.dispatchEvent(pointer('pointerup', 80));
    inactive.click();
  });
  expect(paper.layers.active.id).toBe('layer-2');
  expect(move).not.toHaveBeenCalled();
  const active = strip.querySelector<HTMLButtonElement>('[data-layer-id="layer-2"] button')!;
  vi.spyOn(active, 'setPointerCapture').mockImplementation(() => {});
  act(() => {
    active.dispatchEvent(pointer('pointerdown', 75));
    active.dispatchEvent(pointer('pointerup', 75));
    active.click();
  });
  expect(openPopover()).not.toBeNull();
  act(() => active.click());
  expect(openPopover()).toBeNull();
  act(() => {
    active.dispatchEvent(pointer('pointerdown', 75));
    active.dispatchEvent(pointer('pointermove', 125));
  });
  expect(move).not.toHaveBeenCalled();
  expect(active.className).toContain('layerDragging');
  expect(strip.querySelector('[data-layer-id="layer-3"]')?.getAttribute('data-drop')).toBe('after');
  act(() => { active.dispatchEvent(pointer('pointerup', 125)); active.click(); });
  expect(move).toHaveBeenCalledOnce();
  expect(paper.layers.active.id).toBe('layer-2');
  expect(openPopover()).toBeNull();
  expect(active.className).not.toContain('layerDragging');
  act(() => {
    active.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    active.click();
  });
  expect(openPopover()).not.toBeNull();
});

test('desktop drag closes an already open active layer menu only after crossing the threshold', () => {
  const paper = createPaper(3);
  const { strip } = createLayerRail(paper);
  const move = vi.spyOn(paper.layers, 'move');
  const active = mockRows(strip)[0].querySelector<HTMLButtonElement>('button')!;
  vi.spyOn(active, 'setPointerCapture').mockImplementation(() => {});
  act(() => active.click());
  expect(openPopover()).not.toBeNull();
  act(() => {
    active.dispatchEvent(pointer('pointerdown', 25));
    active.dispatchEvent(pointer('pointermove', 30));
  });
  expect(openPopover()).not.toBeNull();
  expect(active.className).not.toContain('layerDragging');
  act(() => active.dispatchEvent(pointer('pointermove', 125)));
  expect(openPopover()).toBeNull();
  expect(active.className).toContain('layerDragging');
  expect(strip.querySelector('[data-layer-id="layer-3"]')?.getAttribute('data-drop')).toBe('after');
  act(() => { active.dispatchEvent(pointer('pointerup', 125)); active.click(); });
  expect(move).toHaveBeenCalledOnce();
  expect(paper.layers.items.map((layer) => layer.id)).toEqual(['layer-2', 'layer-3', 'layer-1']);
  expect(paper.layers.active.id).toBe('layer-1');
  expect(active.className).not.toContain('layerDragging');
  expect(openPopover()).toBeNull();
});

test('pointer cancel and lost capture do not commit, and dropping on the same slot is a no-op', () => {
  const paper = createPaper(3);
  const { strip } = createLayerRail(paper);
  const move = vi.spyOn(paper.layers, 'move');
  const index = mockRows(strip)[0].querySelector<HTMLButtonElement>('button')!;
  vi.spyOn(index, 'setPointerCapture').mockImplementation(() => {});
  act(() => {
    index.dispatchEvent(pointer('pointerdown', 25));
    index.dispatchEvent(pointer('pointermove', 125));
    index.dispatchEvent(pointer('lostpointercapture', 125));
    index.click();
  });
  expect(move).not.toHaveBeenCalled();
  expect(openPopover()).toBeNull();
  act(() => {
    index.dispatchEvent(pointer('pointerdown', 25));
    index.dispatchEvent(pointer('pointermove', 32));
    index.dispatchEvent(pointer('pointerup', 32));
    index.click();
  });
  expect(move).not.toHaveBeenCalled();
  expect(openPopover()).toBeNull();
});

test('touch swipe cancels long press and leaves native vertical scrolling available', () => {
  vi.useFakeTimers();
  const paper = createPaper(40);
  const { strip } = createLayerRail(paper);
  const move = vi.spyOn(paper.layers, 'move');
  const scroller = strip.querySelector<HTMLElement>('[class*="layerScrollArea"]')!;
  const index = layerButtons(strip)[0];
  const firstMove = touch('touchmove', index, 31);
  const scrollMove = touch('touchmove', index, 35);
  act(() => {
    index.dispatchEvent(touch('touchstart', index, 25));
    index.dispatchEvent(firstMove);
    index.dispatchEvent(scrollMove);
    vi.advanceTimersByTime(500);
    index.dispatchEvent(touch('touchend', index, 45));
  });
  expect(firstMove.defaultPrevented).toBe(false);
  expect(scrollMove.defaultPrevented).toBe(false);
  expect(move).not.toHaveBeenCalled();
  expect(index.className).not.toContain('layerDragging');
  expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);
  scroller.scrollTop = 100;
  expect(scroller.scrollTop).toBe(100);
});

test('browser scroll cancellation before long press never becomes a reorder', () => {
  vi.useFakeTimers();
  const paper = createPaper(3);
  const { strip } = createLayerRail(paper);
  const move = vi.spyOn(paper.layers, 'move');
  const index = layerButtons(strip)[0];
  act(() => {
    index.dispatchEvent(touch('touchstart', index, 25));
    index.dispatchEvent(pointer('pointercancel', 25, 'touch'));
    vi.advanceTimersByTime(500);
    index.dispatchEvent(touch('touchend', index, 125));
  });
  expect(move).not.toHaveBeenCalled();
  expect(index.className).not.toContain('layerDragging');
});

test('touch long press reorders only on release and suppresses the resulting click', () => {
  vi.useFakeTimers();
  const paper = createPaper(3);
  const { strip } = createLayerRail(paper);
  const move = vi.spyOn(paper.layers, 'move');
  const index = mockRows(strip)[0].querySelector<HTMLButtonElement>('button')!;
  act(() => { index.dispatchEvent(touch('touchstart', index, 25)); vi.advanceTimersByTime(400); });
  expect(index.className).toContain('layerDragging');
  const reorderMove = touch('touchmove', index, 125);
  act(() => index.dispatchEvent(reorderMove));
  expect(reorderMove.defaultPrevented).toBe(true);
  expect(move).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(1000));
  act(() => { index.dispatchEvent(touch('touchend', index, 125)); index.click(); });
  expect(move).toHaveBeenCalledOnce();
  expect(paper.layers.items.map((layer) => layer.id)).toEqual(['layer-2', 'layer-3', 'layer-1']);
  expect(paper.layers.active.id).toBe('layer-1');
  expect(openPopover()).toBeNull();
});

test('touch long press keeps an open menu until reorder begins, then closes it', () => {
  vi.useFakeTimers();
  const paper = createPaper(3);
  const { strip } = createLayerRail(paper);
  const move = vi.spyOn(paper.layers, 'move');
  const active = mockRows(strip)[0].querySelector<HTMLButtonElement>('button')!;
  act(() => active.click());
  expect(openPopover()).not.toBeNull();
  act(() => {
    active.dispatchEvent(touch('touchstart', active, 25));
    vi.advanceTimersByTime(399);
  });
  expect(openPopover()).not.toBeNull();
  expect(active.className).not.toContain('layerDragging');
  act(() => vi.advanceTimersByTime(1));
  expect(openPopover()).toBeNull();
  expect(active.className).toContain('layerDragging');
  const reorderMove = touch('touchmove', active, 125);
  act(() => active.dispatchEvent(reorderMove));
  expect(reorderMove.defaultPrevented).toBe(true);
  expect(move).not.toHaveBeenCalled();
  act(() => { active.dispatchEvent(touch('touchend', active, 125)); active.click(); });
  expect(move).toHaveBeenCalledOnce();
  expect(paper.layers.items.map((layer) => layer.id)).toEqual(['layer-2', 'layer-3', 'layer-1']);
  expect(paper.layers.active.id).toBe('layer-1');
  expect(active.className).not.toContain('layerDragging');
  expect(openPopover()).toBeNull();
});

test('uncancelable touch movement after long press aborts rather than competing with browser scroll', () => {
  vi.useFakeTimers();
  const paper = createPaper(3);
  const { strip } = createLayerRail(paper);
  const move = vi.spyOn(paper.layers, 'move');
  const index = mockRows(strip)[0].querySelector<HTMLButtonElement>('button')!;
  act(() => {
    index.dispatchEvent(touch('touchstart', index, 25));
    vi.advanceTimersByTime(400);
    index.dispatchEvent(new TouchEvent('touchmove', {
      bubbles: true, cancelable: false,
      touches: [new Touch({ identifier: 7, target: index, clientX: 50, clientY: 125 })],
    }));
    index.dispatchEvent(touch('touchend', index, 125));
  });
  expect(move).not.toHaveBeenCalled();
});

test('touch cancel never commits or opens a menu, while a normal tap still activates', () => {
  vi.useFakeTimers();
  const paper = createPaper(3);
  const { strip } = createLayerRail(paper);
  const move = vi.spyOn(paper.layers, 'move');
  const rows = mockRows(strip);
  const active = rows[0].querySelector<HTMLButtonElement>('button')!;
  act(() => {
    active.dispatchEvent(touch('touchstart', active, 25));
    vi.advanceTimersByTime(400);
    active.dispatchEvent(touch('touchmove', active, 125));
    active.dispatchEvent(touch('touchcancel', active, 125));
    active.click();
  });
  expect(move).not.toHaveBeenCalled();
  expect(openPopover()).toBeNull();
  const inactive = rows[1].querySelector<HTMLButtonElement>('button')!;
  act(() => {
    inactive.dispatchEvent(touch('touchstart', inactive, 75));
    inactive.dispatchEvent(touch('touchend', inactive, 75));
    inactive.click();
  });
  expect(paper.layers.active.id).toBe('layer-2');
  expect(openPopover()).toBeNull();
  const newActive = strip.querySelector<HTMLButtonElement>('[data-layer-id="layer-2"] button')!;
  act(() => {
    newActive.dispatchEvent(touch('touchstart', newActive, 75));
    newActive.dispatchEvent(touch('touchend', newActive, 75));
    newActive.click();
  });
  expect(openPopover()).not.toBeNull();
});
