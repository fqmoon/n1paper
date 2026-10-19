// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import '../style.css';


import { LayerRail } from './layer-rail';
import type { LayerStripLayer, LayerStripPaper } from './contracts';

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
  const makeLayer = (id: string): LayerStripLayer & { isEnabled: boolean } => ({
    id,
    isEnabled: true,
    get enabled() { return this.isEnabled; },
    setEnabled(enabled) { this.isEnabled = enabled; emit('contentchange'); },
    clear: vi.fn(() => false),
    getBrushMaterial() { return { getParameterDefinitions: () => [], getParameterValues: () => ({}), setParameter() {} }; },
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

function createLayerRail(paper = createPaper(), beforeMutation?: () => void, options: { parent?: HTMLElement } = {}) {
  const root = document.createElement('div');
  (options.parent ?? document.body).append(root);
  act(() => {
    reactRoot = createRoot(root);
    reactRoot.render(<LayerRail paper={paper} onBeforeLayerMutation={beforeMutation} />);
  });
  return { paper, root, strip: root.querySelector<HTMLElement>('[role="group"][aria-label="图层列表"]')! };
}

function layerButtons(strip: HTMLElement) {
  return Array.from(strip.querySelectorAll<HTMLButtonElement>('button[aria-label^="图层 "]'))
    .sort((a, b) => Number(a.textContent) - Number(b.textContent));
}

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

afterEach(async () => {
  if (reactRoot) act(() => reactRoot?.unmount());
  reactRoot = undefined;
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.replaceChildren();
  await page.viewport(414, 896);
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
  expect(rail.right).toBeCloseTo(canvas.right, 0);
  expect(rail.width).toBeLessThan(60);
  expect(rail.top + rail.height / 2).toBeCloseTo(canvas.top + canvas.height / 2, 0);
  expect(link.getBoundingClientRect().bottom).toBeLessThan(scroller.getBoundingClientRect().top);
  expect(scroller.clientHeight).toBeLessThan(scroller.scrollHeight);
});

test('LayerRail fits and remains hittable on a 360px Canvas', async () => {
  await page.viewport(360, 800);
  document.body.innerHTML = `
    <div class="app-shell sidebar-collapsed">
      <aside class="sidebar"></aside>
      <main class="main"><div class="canvas-area"><div id="layer-rail-root"></div></div></main>
    </div>
  `;
  const canvas = document.querySelector<HTMLElement>('.canvas-area')!;
  const { strip } = createLayerRail(createPaper(2), undefined, { parent: canvas });
  const canvasRect = canvas.getBoundingClientRect();
  const rail = strip.getBoundingClientRect();
  expectWithinViewport(strip);
  expect(rail.right).toBeCloseTo(canvasRect.right, 0);
  expect(rail.left).toBeGreaterThanOrEqual(canvasRect.left);

  const link = strip.querySelector<HTMLButtonElement>('button[aria-label="Link"]')!;
  const index = layerButtons(strip)[0];
  const add = strip.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!;
  [link, index, add].forEach(expectHitTarget);
  act(() => index.click());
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
  expect(strip.querySelectorAll('[aria-haspopup], [aria-expanded]')).toHaveLength(0);
});

test('layer rows contain only the index, with no permanent drag handle', () => {
  const { strip } = createLayerRail(createPaper(3));
  expect(strip.querySelector('[class*="layerDragHandle"]')).toBeNull();
  expect(Array.from(strip.querySelectorAll('[data-layer-id]')).map((row) => row.querySelectorAll('button').length)).toEqual([1, 1, 1]);
});

test('rail pointer, long press and arrow keys no longer reorder layers', () => {
  vi.useFakeTimers();
  const { strip, paper } = createLayerRail(createPaper(3));
  const move = vi.spyOn(paper.layers, 'move');
  const button = layerButtons(strip)[0];
  act(() => {
    button.dispatchEvent(pointer('pointerdown', 25));
    button.dispatchEvent(pointer('pointermove', 125));
    button.dispatchEvent(pointer('pointerup', 125));
    button.dispatchEvent(touch('touchstart', button, 25));
    vi.advanceTimersByTime(500);
    button.dispatchEvent(touch('touchmove', button, 125));
    button.dispatchEvent(touch('touchend', button, 125));
    button.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    button.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
  });
  expect(move).not.toHaveBeenCalled();
  expect(paper.layers.items.map((layer) => layer.id)).toEqual(['layer-1', 'layer-2', 'layer-3']);
  act(() => button.click());
  expect(strip.querySelectorAll('[aria-haspopup], [aria-expanded]')).toHaveLength(0);
});

test('activates inactive layers once, preserves button nodes, and never opens a menu', () => {
  const paper = createPaper(3);
  const before = vi.fn();
  const activate = vi.spyOn(paper.layers, 'activate');
  const { strip } = createLayerRail(paper, before);
  const buttons = layerButtons(strip);
  expect(buttons.map((button) => button.textContent)).toEqual(['1', '2', '3']);
  act(() => buttons[0].click());
  expect(activate).not.toHaveBeenCalled();
  expect(before).not.toHaveBeenCalled();
  act(() => buttons[2].click());
  expect(activate).toHaveBeenCalledExactlyOnceWith(paper.layers.items[2]);
  expect(before).toHaveBeenCalledOnce();
  act(() => buttons[2].click());
  expect(activate).toHaveBeenCalledOnce();
  expect(before).toHaveBeenCalledOnce();
  expect(layerButtons(strip)).toEqual(buttons);
  expect(buttons.map((button) => button.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'true']);
  expect(strip.querySelector('[aria-haspopup], [aria-expanded]')).toBeNull();
  expect(document.querySelector('[data-slot="popover-content"]')).toBeNull();
});

test('adds and activates a Layer and reports preparation failures without mutation', () => {
  const before = vi.fn();
  const { paper, strip } = createLayerRail(createPaper(1), before);
  const add = strip.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!;
  act(() => add.click());
  expect(paper.layers.items).toHaveLength(2);
  expect(paper.layers.active.id).toBe('layer-2');
  before.mockImplementationOnce(() => { throw new Error('stroke end failed'); });
  act(() => add.click());
  expect(paper.layers.items).toHaveLength(2);
  expect(strip.querySelector('[role="alert"]')?.textContent).toBe('stroke end failed');
});
