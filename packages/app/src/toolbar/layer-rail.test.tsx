// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';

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

function ControlledLayerRail({ paper, beforeMutation }: { paper: LayerStripPaper; beforeMutation?: () => void }) {
  const [popoverOpen, setPopoverOpen] = useState(false);
  return <LayerRail paper={paper} popoverOpen={popoverOpen} onPopoverOpenChange={setPopoverOpen} onBeforeLayerMutation={beforeMutation} />;
}

function createLayerRail(paper = createPaper(), beforeMutation?: () => void) {
  const root = document.createElement('div');
  document.body.append(root);
  act(() => {
    reactRoot = createRoot(root);
    reactRoot.render(<ControlledLayerRail paper={paper} beforeMutation={beforeMutation} />);
  });
  return { paper, root, strip: root.querySelector<HTMLElement>('[role="group"][aria-label="图层列表"]')! };
}

function layerButtons(strip: HTMLElement) {
  return Array.from(strip.querySelectorAll<HTMLButtonElement>('button[aria-label^="图层 "]'))
    .sort((a, b) => Number(a.textContent) - Number(b.textContent));
}
function openPopover() { return document.querySelector<HTMLElement>('[data-slot="layer-popover"][data-open]'); }

afterEach(() => {
  if (reactRoot) act(() => reactRoot?.unmount());
  reactRoot = undefined;
  document.body.replaceChildren();
});

test('renders a single layer and disables deletion', () => {
  const { strip } = createLayerRail(createPaper(1));
  expect(layerButtons(strip).map((button) => button.textContent)).toEqual(['1']);
  expect(layerButtons(strip)[0].getAttribute('aria-pressed')).toBe('true');
  act(() => layerButtons(strip)[0].click());
  expect(document.querySelector<HTMLButtonElement>('[aria-label="Delete Layer 1"]')?.disabled).toBe(true);
});

test('layer popover opens to the left without covering the drag handle', async () => {
  const { strip } = createLayerRail(createPaper(1));
  const handle = strip.querySelector<HTMLButtonElement>('[aria-label^="移动图层 1"]')!;
  act(() => layerButtons(strip)[0].click());
  await vi.waitFor(() => {
    const popup = openPopover()!;
    expect(popup.getBoundingClientRect().right).toBeLessThan(handle.getBoundingClientRect().left);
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
  const color = document.querySelector<HTMLInputElement>('input[aria-label="Layer Color"]')!;
  expect(color.value).toBe('#000000');
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(color, '#12abef');
    color.dispatchEvent(new Event('input', { bubbles: true }));
    color.dispatchEvent(new Event('change', { bubbles: true }));
  });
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
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="Duplicate Layer"]')!.click());
  expect(duplicate).toHaveBeenCalledOnce();
  expect(document.querySelector<HTMLButtonElement>('[aria-label="Delete Layer 1"]')?.disabled).toBe(true);
  expect(strip.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')?.disabled).toBe(true);
  expect(paper.layers.items).toHaveLength(2);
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
  act(() => strip.querySelector<HTMLButtonElement>('[aria-label^="移动图层 1"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })));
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
  expect(rail.width).toBeLessThan(90);
  expect(rail.top + rail.height / 2).toBeCloseTo(canvas.top + canvas.height / 2, 0);
  expect(link.getBoundingClientRect().bottom).toBeLessThan(scroller.getBoundingClientRect().top);
  expect(scroller.clientHeight).toBeLessThan(scroller.scrollHeight);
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
});

test('moves layers by ArrowUp/Down in physical SDK order without changing activation', () => {
  const paper = createPaper(3);
  const { strip } = createLayerRail(paper);
  const move = vi.spyOn(paper.layers, 'move');
  const topHandle = strip.querySelector<HTMLButtonElement>('[aria-label^="移动图层 1"]')!;
  act(() => topHandle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })));
  expect(paper.layers.items.map((layer) => layer.id)).toEqual(['layer-2', 'layer-1', 'layer-3']);
  expect(strip.querySelector('[data-layer-id="layer-1"] button[aria-label^="图层 "]')?.textContent).toBe('2');
  expect(paper.layers.active.id).toBe('layer-1');
  expect(move).toHaveBeenCalledWith(paper.layers.active, 1);
  const bottomHandle = strip.querySelector<HTMLButtonElement>('[aria-label^="移动图层 3"]')!;
  act(() => bottomHandle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true })));
  expect(paper.layers.items.map((layer) => layer.id)).toEqual(['layer-2', 'layer-3', 'layer-1']);
});

test('pointer drag uses vertical geometry and commits once at the physical final index', () => {
  const paper = createPaper(3);
  const { strip } = createLayerRail(paper);
  const move = vi.spyOn(paper.layers, 'move');
  const scroller = strip.querySelector<HTMLElement>('[class*="layerScrollArea"]')!;
  vi.spyOn(scroller, 'getBoundingClientRect').mockReturnValue({ left: 0, right: 100, top: 0, bottom: 300 } as DOMRect);
  const rows = Array.from(scroller.querySelectorAll<HTMLElement>('[data-layer-id]'));
  rows.forEach((row, index) => vi.spyOn(row, 'getBoundingClientRect').mockReturnValue({ left: 0, right: 100, top: index * 50, bottom: (index + 1) * 50, width: 100, height: 50 } as DOMRect));
  const handle = rows[0].querySelector<HTMLButtonElement>('[aria-label^="移动图层 1"]')!;
  vi.spyOn(handle, 'setPointerCapture').mockImplementation(() => {});
  const pointer = (type: string, y: number) => new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType: 'mouse', button: 0, clientX: 50, clientY: y });
  act(() => { handle.dispatchEvent(pointer('pointerdown', 25)); handle.dispatchEvent(pointer('pointerup', 25)); });
  expect(move).not.toHaveBeenCalled();
  act(() => { handle.dispatchEvent(pointer('pointerdown', 25)); handle.dispatchEvent(pointer('pointermove', 125)); handle.dispatchEvent(pointer('pointercancel', 125)); });
  expect(move).not.toHaveBeenCalled();
  act(() => { handle.dispatchEvent(pointer('pointerdown', 25)); handle.dispatchEvent(pointer('pointermove', 125)); handle.dispatchEvent(pointer('pointerup', 125)); });
  expect(move).toHaveBeenCalledOnce();
  expect(paper.layers.items.map((layer) => layer.id)).toEqual(['layer-2', 'layer-3', 'layer-1']);
  expect(strip.querySelector('[data-layer-id="layer-1"] button[aria-label^="图层 "]')?.textContent).toBe('3');
  expect(move).toHaveBeenCalledWith(paper.layers.items[2], 2);
});
