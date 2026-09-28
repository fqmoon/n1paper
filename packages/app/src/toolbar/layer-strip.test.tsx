// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';

import { LayerStrip, type LayerStripLayer, type LayerStripPaper } from './layer-strip';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let reactRoot: Root | undefined;

type FakePaper = LayerStripPaper & {
  replaceLayers(ids: string[], activeId?: string): void;
};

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
  const requireCurrent = (layer: LayerStripLayer) => {
    if (!layers.includes(layer)) throw new RangeError('Invalid layer');
  };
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

function ControlledLayerStrip({ paper, beforeMutation }: { paper: LayerStripPaper; beforeMutation?: () => void }) {
  const [popoverOpen, setPopoverOpen] = useState(false);
  return <LayerStrip paper={paper} popoverOpen={popoverOpen} onPopoverOpenChange={setPopoverOpen} onBeforeLayerMutation={beforeMutation} />;
}

function createLayerStrip(paper = createPaper(), beforeMutation?: () => void) {
  const root = document.createElement('div');
  document.body.append(root);
  act(() => {
    reactRoot = createRoot(root);
    reactRoot.render(<ControlledLayerStrip paper={paper} beforeMutation={beforeMutation} />);
  });
  return {
    paper,
    strip: root.querySelector<HTMLElement>('[role="group"][aria-label="图层列表"]')!,
  };
}

function layerButtons(strip: HTMLElement) {
  return Array.from(strip.querySelectorAll<HTMLButtonElement>('button[aria-label^="图层 "]'));
}

function openPopover() {
  return document.querySelector<HTMLElement>('[data-slot="layer-popover"][data-open]');
}

afterEach(() => {
  if (reactRoot) act(() => reactRoot?.unmount());
  reactRoot = undefined;
  document.body.replaceChildren();
});

test('renders the SDK single-layer collection and disables deletion', () => {
  const { strip } = createLayerStrip(createPaper(1));
  expect(layerButtons(strip).map((button) => button.textContent)).toEqual(['1']);
  expect(layerButtons(strip)[0].getAttribute('aria-pressed')).toBe('true');
  act(() => layerButtons(strip)[0].click());
  expect(document.querySelector<HTMLButtonElement>('[aria-label="Delete Layer 1"]')?.disabled).toBe(true);
});

test('renders three SDK layers and switches the SDK active layer', () => {
  const paper = createPaper(3);
  const { strip } = createLayerStrip(paper);

  expect(layerButtons(strip).map((button) => button.textContent)).toEqual(['1', '2', '3']);
  act(() => layerButtons(strip)[2].click());

  expect(paper.layers.active.id).toBe('layer-3');
  expect(layerButtons(strip).map((button) => button.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'true']);
  expect(openPopover()).toBeNull();
});

test('updates from SDK changes without a local layer copy', () => {
  const paper = createPaper(1);
  const { strip } = createLayerStrip(paper);

  act(() => paper.replaceLayers(['bottom', 'middle', 'top'], 'top'));
  expect(layerButtons(strip).map((button) => button.textContent)).toEqual(['1', '2', '3']);
  expect(layerButtons(strip).map((button) => button.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'true']);
});

test('restores the active visual state after a PAPER load', () => {
  const paper = createPaper(1);
  const { strip } = createLayerStrip(paper);

  act(() => paper.replaceLayers(['bottom', 'top'], 'top'));

  expect(layerButtons(strip).map((button) => button.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
  expect(layerButtons(strip)[1].querySelector('svg')).not.toBeNull();
  expect(openPopover()).toBeNull();
});

test('Layer Popover controls current Layer color and follows active Layer', () => {
  const paper = createPaper();
  const { strip } = createLayerStrip(paper);
  act(() => layerButtons(strip)[0].click());
  const colorInput = document.querySelector<HTMLInputElement>('input[aria-label="Layer Color"]')!;
  expect(colorInput.value).toBe('#000000');
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(colorInput, '#12abef');
    colorInput.dispatchEvent(new Event('input', { bubbles: true }));
    colorInput.dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(paper.layers.active.getColor()).toBe(0x12abefff);
  act(() => layerButtons(strip)[1].click());
  act(() => layerButtons(strip)[1].click());
  expect(document.querySelector<HTMLInputElement>('input[aria-label="Layer Color"]')?.value).toBe('#000000');
});

test('renders a fixed Link icon outside the horizontally scrollable layer list', () => {
  const paper = createPaper();
  const { strip } = createLayerStrip(paper);
  const button = strip.querySelector<HTMLButtonElement>('button[aria-pressed]:first-child')!;
  const scroller = strip.lastElementChild!;

  expect(button.textContent?.trim()).toBe('');
  expect(button.getAttribute('aria-label')).toBe('Link');
  expect(button.getAttribute('aria-pressed')).toBe('true');
  expect(button.querySelector('svg.lucide-link-2')?.getAttribute('aria-hidden')).toBe('true');
  expect(getComputedStyle(scroller).overflowX).toBe('auto');
  expect(scroller.contains(button)).toBe(false);
  expect(scroller.contains(layerButtons(strip)[0])).toBe(true);
  expect(getComputedStyle(button).flexShrink).toBe('0');

  act(() => button.click());
  expect(paper.viewLinked).toBe(false);
  expect(button.getAttribute('aria-label')).toBe('Unlink');
  expect(button.getAttribute('aria-pressed')).toBe('false');
  expect(button.querySelector('svg.lucide-unlink-2')).not.toBeNull();
  expect(openPopover()).toBeNull();
  act(() => button.click());
  expect(paper.viewLinked).toBe(true);
  expect(button.getAttribute('aria-label')).toBe('Link');
  expect(button.getAttribute('aria-pressed')).toBe('true');
  expect(button.querySelector('svg.lucide-link-2')).not.toBeNull();
});

test('Link icon reflects external SDK changes without local state', () => {
  const paper = createPaper();
  const { strip } = createLayerStrip(paper);
  const button = strip.firstElementChild as HTMLButtonElement;

  act(() => paper.setViewLinked(false));
  expect(button.getAttribute('aria-label')).toBe('Unlink');
  expect(button.querySelector('svg.lucide-unlink-2')).not.toBeNull();
  act(() => paper.setViewLinked(true));
  expect(button.getAttribute('aria-label')).toBe('Link');
  expect(button.querySelector('svg.lucide-link-2')).not.toBeNull();
});

test('activates an inactive layer without opening its popover', () => {
  const { strip } = createLayerStrip();
  act(() => layerButtons(strip)[1].click());
  expect(layerButtons(strip).map((button) => button.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
  expect(layerButtons(strip)[1].querySelector('svg')).not.toBeNull();
  expect(openPopover()).toBeNull();
});

test('toggles the active layer popover', () => {
  const { strip } = createLayerStrip();
  const activeLayer = layerButtons(strip)[0];
  act(() => activeLayer.click());
  expect(openPopover()?.textContent).toContain('图层 1');
  expect(activeLayer.getAttribute('aria-expanded')).toBe('true');
  expect(activeLayer.querySelector('svg')?.className.baseVal).toContain('layerChevronOpen');
  act(() => activeLayer.click());
  expect(openPopover()).toBeNull();
});

test('adds through SDK and activates the returned layer', () => {
  const paper = createPaper();
  const { strip } = createLayerStrip(paper);
  act(() => strip.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!.click());
  expect(paper.layers.items.map((layer) => layer.id)).toEqual(['layer-1', 'layer-2', 'layer-3']);
  expect(paper.layers.active.id).toBe('layer-3');
  expect(layerButtons(strip)[2].getAttribute('aria-pressed')).toBe('true');
});

test('deletes through SDK and follows its active-layer fallback', () => {
  const paper = createPaper(3);
  const { strip } = createLayerStrip(paper);
  act(() => layerButtons(strip)[1].click());
  act(() => layerButtons(strip)[1].click());
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="Delete Layer 2"]')!.click());
  expect(paper.layers.items.map((layer) => layer.id)).toEqual(['layer-1', 'layer-3']);
  expect(paper.layers.active.id).toBe('layer-3');
  expect(layerButtons(strip).map((button) => button.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
  expect(openPopover()).toBeNull();
});

test('shows disabled state from SDK updates and keeps disabled Layer editable and selectable', () => {
  const paper = createPaper();
  const { strip } = createLayerStrip(paper);
  const notifyAutosave = vi.fn();
  paper.addEventListener('contentchange', notifyAutosave);
  act(() => layerButtons(strip)[0].click());
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="Disable Layer"]')!.click());
  expect(notifyAutosave).toHaveBeenCalledOnce();
  expect(layerButtons(strip)[0].getAttribute('aria-label')).toContain('已禁用');
  expect(layerButtons(strip)[0].className).toContain('layerDisabled');
  expect(document.querySelector<HTMLInputElement>('[aria-label="Layer Color"]')?.disabled).toBe(false);
  expect(document.querySelector<HTMLButtonElement>('[aria-label="Edit WGSL"]')?.disabled).toBe(false);
  act(() => layerButtons(strip)[1].click());
  act(() => layerButtons(strip)[0].click());
  expect(paper.layers.active.enabled).toBe(false);
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="Enable Layer"]')!.click());
  expect(paper.layers.active.enabled).toBe(true);
  expect(notifyAutosave).toHaveBeenCalledTimes(2);
});

test('duplicates the active disabled Layer asynchronously, activates its copy, and reports failures', async () => {
  const paper = createPaper();
  const { strip } = createLayerStrip(paper);
  const notifyAutosave = vi.fn();
  paper.addEventListener('contentchange', notifyAutosave);
  act(() => paper.layers.active.setEnabled(false));
  let finishImport!: () => void;
  const pending = new Promise<void>((resolve) => { finishImport = resolve; });
  const actualDuplicate = paper.layers.duplicate.bind(paper.layers);
  const duplicate = vi.spyOn(paper.layers, 'duplicate').mockImplementationOnce(async (layer) => {
    await pending;
    return actualDuplicate(layer);
  });
  act(() => layerButtons(strip)[0].click());
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="Duplicate Layer"]')!.click());
  expect(document.querySelector<HTMLButtonElement>('[aria-label="Duplicate Layer"]')?.disabled).toBe(true);
  expect(document.querySelector<HTMLButtonElement>('[aria-label="Delete Layer 1"]')?.disabled).toBe(true);
  expect(duplicate).toHaveBeenCalledOnce();
  expect(paper.layers.items).toHaveLength(2);
  expect(paper.layers.active.id).toBe('layer-1');
  await act(async () => { finishImport(); await pending; });
  expect(paper.layers.active.id).toBe('layer-3');
  expect(paper.layers.active.enabled).toBe(false);
  expect(notifyAutosave).toHaveBeenCalledTimes(2);
  expect(openPopover()).toBeNull();

  duplicate.mockImplementationOnce(async () => { throw new Error('copy failed'); });
  act(() => layerButtons(strip)[1].click());
  await act(async () => { document.querySelector<HTMLButtonElement>('[aria-label="Duplicate Layer"]')!.click(); });
  expect(document.querySelector('[role="alert"]')?.textContent).toContain('copy failed');
  expect(paper.layers.items).toHaveLength(3);
  expect(notifyAutosave).toHaveBeenCalledTimes(2);
});

test('moves by keyboard using physical final indices without changing activation', () => {
  const paper = createPaper(3);
  const { strip } = createLayerStrip(paper);
  const notifyAutosave = vi.fn();
  paper.addEventListener('contentchange', notifyAutosave);
  const move = vi.spyOn(paper.layers, 'move');
  const handle = strip.querySelector<HTMLButtonElement>('[aria-label^="移动图层 1"]')!;
  act(() => handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })));
  expect(paper.layers.items.map((layer) => layer.id)).toEqual(['layer-2', 'layer-1', 'layer-3']);
  expect(paper.layers.active.id).toBe('layer-1');
  expect(move).toHaveBeenCalledWith(paper.layers.active, 1);
  act(() => handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })));
  expect(paper.layers.items.map((layer) => layer.id)).toEqual(['layer-1', 'layer-2', 'layer-3']);
  expect(notifyAutosave).toHaveBeenCalledTimes(2);
});

test('pointer drag calls move once with the final physical index and ignores no-op and cancelled drags', () => {
  const paper = createPaper(3);
  const { strip } = createLayerStrip(paper);
  const move = vi.spyOn(paper.layers, 'move');
  const scroller = strip.querySelector<HTMLElement>('[class*="layerStripScroller"]')!;
  const itemRects = [0, 100, 200].map((left) => ({ left, right: left + 100, top: 0, bottom: 40, width: 100, height: 40 } as DOMRect));
  vi.spyOn(scroller, 'getBoundingClientRect').mockReturnValue({ left: 0, right: 300, top: 0, bottom: 40 } as DOMRect);
  for (const [index, item] of Array.from(scroller.querySelectorAll<HTMLElement>('[data-layer-id]')).entries()) {
    vi.spyOn(item, 'getBoundingClientRect').mockReturnValue(itemRects[index]);
  }
  const handle = scroller.querySelector<HTMLButtonElement>('[aria-label^="移动图层 1"]')!;
  vi.spyOn(handle, 'setPointerCapture').mockImplementation(() => {});
  const pointer = (type: string, x: number) => new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType: 'mouse', button: 0, clientX: x, clientY: 20 });
  act(() => { handle.dispatchEvent(pointer('pointerdown', 50)); handle.dispatchEvent(pointer('pointerup', 50)); });
  expect(move).not.toHaveBeenCalled();
  act(() => { handle.dispatchEvent(pointer('pointerdown', 50)); handle.dispatchEvent(pointer('pointermove', 250)); handle.dispatchEvent(pointer('pointercancel', 250)); });
  expect(move).not.toHaveBeenCalled();
  act(() => { handle.dispatchEvent(pointer('pointerdown', 50)); handle.dispatchEvent(pointer('pointermove', 250)); handle.dispatchEvent(pointer('pointerup', 250)); });
  expect(move).toHaveBeenCalledOnce();
  expect(move).toHaveBeenCalledWith(paper.layers.active, 2);
  expect(paper.layers.items.map((layer) => layer.id)).toEqual(['layer-2', 'layer-3', 'layer-1']);
});

test('finishes an active stroke before idle Layer actions and catches preparation errors', async () => {
  const paper = createPaper();
  const before = vi.fn();
  const { strip } = createLayerStrip(paper, before);
  const move = vi.spyOn(paper.layers, 'move');
  act(() => strip.querySelector<HTMLButtonElement>('[aria-label^="移动图层 1"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })));
  expect(before).toHaveBeenCalledOnce();
  expect(before.mock.invocationCallOrder[0]).toBeLessThan(move.mock.invocationCallOrder[0]);
  act(() => layerButtons(strip)[1].click());
  await act(async () => { document.querySelector<HTMLButtonElement>('[aria-label="Duplicate Layer"]')!.click(); });
  expect(before).toHaveBeenCalledTimes(2);
  before.mockImplementationOnce(() => { throw new Error('stroke end failed'); });
  act(() => layerButtons(strip)[2].click());
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="Disable Layer"]')!.click());
  expect(document.querySelector('[role="alert"]')?.textContent).toContain('stroke end failed');
  expect(paper.layers.active.enabled).toBe(true);
});

test('closes the popover when switching or adding a layer', () => {
  const { strip } = createLayerStrip();
  const buttons = layerButtons(strip);
  const add = strip.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!;
  act(() => buttons[0].click());
  expect(openPopover()).not.toBeNull();
  act(() => buttons[1].click());
  expect(openPopover()).toBeNull();
  act(() => layerButtons(strip)[1].click());
  act(() => add.click());
  expect(layerButtons(strip).map((button) => button.textContent)).toEqual(['1', '2', '3']);
  expect(openPopover()).toBeNull();
});
