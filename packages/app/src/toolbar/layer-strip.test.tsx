// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test } from 'vitest';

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
  const makeLayer = (id: string): LayerStripLayer & { color: number } => ({
    id,
    color: 0x000000ff,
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
      activate(layer) { requireCurrent(layer); if (active === layer) return; active = layer; emit('viewchange'); },
    },
    addEventListener(type, listener) { const typeListeners = listeners.get(type) ?? new Set(); typeListeners.add(listener); listeners.set(type, typeListeners); },
    removeEventListener(type, listener) { listeners.get(type)?.delete(listener); },
    replaceLayers(nextIds, nextActive = nextIds[0]) { layers = nextIds.map((id) => makeLayer(id)); active = layers.find((layer) => layer.id === nextActive) ?? layers[0]; emit('contentchange'); emit('viewchange'); },
  };
  return paper;
}

function ControlledLayerStrip({ paper }: { paper: LayerStripPaper }) {
  const [popoverOpen, setPopoverOpen] = useState(false);
  return <LayerStrip paper={paper} popoverOpen={popoverOpen} onPopoverOpenChange={setPopoverOpen} />;
}

function createLayerStrip(paper = createPaper()) {
  const root = document.createElement('div');
  document.body.append(root);
  act(() => {
    reactRoot = createRoot(root);
    reactRoot.render(<ControlledLayerStrip paper={paper} />);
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
