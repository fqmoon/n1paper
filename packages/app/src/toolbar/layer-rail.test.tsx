// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import '../style.css';

import { LayerRail } from './layer-rail';
import { initLocale } from '@/i18n/i18n';
import type { LayerStripLayer, LayerStripPaper } from './contracts';

import { endTouch, settleFeedback, startTouch, expectInputHover, feedbackColors, hasMouseHover, tap } from '@/test-support/input-feedback.helpers';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let reactRoot: Root | undefined;

type FakePaper = Omit<LayerStripPaper, 'layers'> & {
  readonly layers: Omit<LayerStripPaper['layers'], 'items' | 'active'> & {
    readonly items: readonly FakeLayer[];
    readonly active: FakeLayer;
  };
  replaceLayers(ids: string[], activeId?: string): void;
};

interface FakeLayer extends LayerStripLayer {
  isEnabled: boolean;
  isAcceptingStrokes: boolean;
  /** `silent` leaves the rendered UI stale to exercise guarded activation. */
  setAcceptsStrokes(acceptStrokes: boolean, silent?: boolean): void;
}

function createPaper(count = 2): FakePaper {
  let layers: FakeLayer[] = [];
  let active!: FakeLayer;
  let viewLinked = true;
  let nextId = count + 1;
  const listeners = new Map<'contentchange' | 'viewchange', Set<() => void>>();
  const emit = (type: 'contentchange' | 'viewchange') => listeners.get(type)?.forEach((listener) => listener());
  const makeLayer = (id: string): FakeLayer => {
    const layer: FakeLayer = {
      id,
      isEnabled: true,
      isAcceptingStrokes: true,
      get enabled() { return layer.isEnabled; },
      setEnabled(enabled) { layer.isEnabled = enabled; emit('contentchange'); },
      clear: vi.fn(() => false),
      getBrushMaterial() {
        return {
          getShaderMetadata: () => ({ acceptStrokes: layer.isAcceptingStrokes }),
          getParameterDefinitions: () => [],
          getParameterValues: () => ({}),
          setParameter() {},
        };
      },
      setAcceptsStrokes(acceptStrokes, silent = false) {
        layer.isAcceptingStrokes = acceptStrokes;
        if (!silent) emit('contentchange');
      },
    };
    return layer;
  };
  layers = Array.from({ length: count }, (_, index) => makeLayer(`layer-${index + 1}`));
  active = layers[0];
  function requireCurrent(layer: LayerStripLayer): asserts layer is FakeLayer {
    if (!layers.some((candidate) => candidate === layer)) throw new RangeError('Invalid layer');
  }
  const paper: FakePaper = {
    get viewLinked() { return viewLinked; },
    setViewLinked(linked) { if (viewLinked === linked) return; viewLinked = linked; emit('viewchange'); },
    layers: {
      get items() { return layers.slice(); }, get active() { return active; },
      add(index = layers.length) {
        if (!Number.isInteger(index) || index < 0 || index > layers.length) throw new RangeError('Invalid layer index');
        const layer = makeLayer(`layer-${nextId++}`);
        layers.splice(index, 0, layer);
        emit('contentchange');
        return layer;
      },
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
  expect(Array.from(strip.querySelectorAll<HTMLElement>('[data-layer-id] button[aria-label^="图层 "]')).map((button) => button.textContent)).toEqual(['0', '1', '2']);
  expect(layerButtons(strip).map((button) => button.getAttribute('aria-checked'))).toEqual(['false', 'false', 'true']);
  expect(layerButtons(strip)[2].querySelector('svg')).toBeNull();
  expect(layerButtons(strip)[2].querySelector('[class*="layerIndex"]')?.textContent).toBe('2');
});

test('隐藏不使用本层笔画的图层，剩余序号仍取完整集合的零基索引', () => {
  const paper = createPaper(3);
  paper.layers.items[1].setAcceptsStrokes(false);
  const { strip } = createLayerRail(paper);
  expect(layerButtons(strip).map((button) => button.textContent)).toEqual(['0', '2']);
  expect(strip.querySelectorAll('[data-layer-id]')).toHaveLength(2);
  expect(strip.querySelector('button[aria-label="图层 1"]')).toBeNull();
});

test('仅 Shader 元数据变化就更新 Rail 入口，不依赖激活层或参数变化', () => {
  const paper = createPaper(2);
  const { strip } = createLayerRail(paper);
  expect(layerButtons(strip).map((button) => button.textContent)).toEqual(['0', '1']);
  act(() => paper.layers.items[0].setAcceptsStrokes(false));
  expect(layerButtons(strip).map((button) => button.textContent)).toEqual(['1']);
  act(() => paper.layers.items[0].setAcceptsStrokes(true));
  expect(layerButtons(strip).map((button) => button.textContent)).toEqual(['0', '1']);
  expect(paper.layers.active).toBe(paper.layers.items[0]);
});

test('激活层被隐藏时，首个可见层成为唯一 Tab 入口但不自动激活', async () => {
  const paper = createPaper(3);
  paper.layers.items[0].setAcceptsStrokes(false);
  paper.layers.items[1].setAcceptsStrokes(false);
  const { strip } = createLayerRail(paper);
  const buttons = layerButtons(strip);
  expect(buttons.map((button) => button.textContent)).toEqual(['2']);
  expect(buttons[0].getAttribute('aria-checked')).toBe('false');
  expect(buttons[0].tabIndex).toBe(0);
  const link = strip.querySelector<HTMLButtonElement>('[aria-label="Link"]')!;
  link.focus();
  await act(async () => { await userEvent.keyboard('{Tab}'); });
  expect(document.activeElement).toBe(buttons[0]);
  expect(paper.layers.active).toBe(paper.layers.items[0]);
  await act(async () => { await userEvent.keyboard('[Space]'); });
  expect(paper.layers.active).toBe(paper.layers.items[2]);
  expect(buttons[0].getAttribute('aria-checked')).toBe('true');
});

test('没有可显示图层时保留警告入口，新增与 Link 仍可用，新增后移除气泡', async () => {
  const paper = createPaper(2);
  for (const layer of paper.layers.items) layer.setAcceptsStrokes(false);
  const { strip } = createLayerRail(paper);
  expect(strip.querySelector('[role="radiogroup"]')).toBeNull();
  expect(layerButtons(strip)).toHaveLength(0);
  expect(strip.querySelector('[data-layer-id]')).toBeNull();
  const warning = strip.querySelector<HTMLButtonElement>('button[aria-label="无可绘制图层"]')!;
  expectHitTarget(warning);
  expect(warning.querySelector('.lucide-circle-alert')).not.toBeNull();
  const link = strip.querySelector<HTMLButtonElement>('[aria-label="Link"]')!;
  act(() => link.click());
  expect(paper.viewLinked).toBe(false);
  expect(strip.querySelector('[aria-label="Unlink"]')).not.toBeNull();
  expect(paper.layers.active).toBe(paper.layers.items[0]);
  act(() => warning.click());
  await vi.waitFor(() => expect(document.querySelector('[data-slot="popover-content"][data-open]')?.textContent)
    .toBe('没有可以绘制的图层，建议新增图层。'));
  const add = strip.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!;
  act(() => add.click());
  expect(paper.layers.items).toHaveLength(3);
  // The hidden active Layer is still the insertion reference in the complete collection.
  expect(paper.layers.active).toBe(paper.layers.items[1]);
  expect(paper.layers.active.id).toBe('layer-3');
  expect(layerButtons(strip).map((button) => button.textContent)).toEqual(['1']);
  expect(strip.querySelector('[aria-label="无可绘制图层"]')).toBeNull();
  expect(document.querySelector('[data-slot="popover-content"]')).toBeNull();
});

test('无可绘制图层警告支持悬停和键盘打开，气泡在窄屏内可见', async () => {
  await page.viewport(360, 800);
  const paper = createPaper(1);
  paper.layers.items[0].setAcceptsStrokes(false);
  const { strip } = createLayerRail(paper);
  const warning = strip.querySelector<HTMLButtonElement>('button[aria-label="无可绘制图层"]')!;
  const popup = () => document.querySelector<HTMLElement>('[data-slot="popover-content"][data-open]');
  const beforeMutation = vi.spyOn(paper.layers, 'activate');
  const bounds = warning.getBoundingClientRect();
  act(() => {
    warning.dispatchEvent(new PointerEvent('pointerover', { pointerType: 'mouse', bubbles: true }));
    const position = { clientX: bounds.left + bounds.width / 2, clientY: bounds.top + bounds.height / 2 };
    warning.dispatchEvent(new MouseEvent('mouseenter', position));
    warning.dispatchEvent(new MouseEvent('mousemove', { ...position, bubbles: true }));
  });
  await vi.waitFor(() => expect(popup()).not.toBeNull());
  expectWithinViewport(popup()!);
  act(() => {
    warning.dispatchEvent(new MouseEvent('mouseleave', { clientX: 0, clientY: 0, relatedTarget: document.body }));
    document.dispatchEvent(new MouseEvent('mousemove', { clientX: 0, clientY: 0, bubbles: true }));
  });
  await vi.waitFor(() => expect(popup()).toBeNull());
  // Finish the hover popup's exit lifecycle before starting a separate keyboard interaction.
  await vi.waitFor(() => expect(document.querySelector('[data-slot="popover-content"]')).toBeNull());
  act(() => strip.querySelector<HTMLButtonElement>('[aria-label="Link"]')!.focus());
  await act(async () => { await userEvent.keyboard('{Tab}'); });
  expect(document.activeElement).toBe(warning);
  for (const key of ['{Enter}', '[Space]']) {
    await act(async () => { await userEvent.keyboard(key); });
    await vi.waitFor(() => expect(popup()).not.toBeNull());
    await act(async () => { await userEvent.keyboard('{Escape}'); });
    await vi.waitFor(() => expect(popup()).toBeNull());
    await vi.waitFor(() => expect(document.activeElement).toBe(warning));
  }
  expect(beforeMutation).not.toHaveBeenCalled();
});

test('输入能力：无可绘制图层警告可点按开关气泡，关闭后恢复警告底色', async () => {
  const paper = createPaper(1);
  paper.layers.items[0].setAcceptsStrokes(false);
  const { strip } = createLayerRail(paper);
  const warning = strip.querySelector<HTMLButtonElement>('button[aria-label="无可绘制图层"]')!;
  await settleFeedback(warning);
  const before = feedbackColors(warning);
  await tap(warning);
  await vi.waitFor(() => expect(warning.getAttribute('aria-expanded')).toBe('true'));
  expectWithinViewport(document.querySelector<HTMLElement>('[data-slot="popover-content"][data-open]')!);
  await tap(warning);
  await vi.waitFor(() => expect(warning.getAttribute('aria-expanded')).toBe('false'));
  await settleFeedback(warning);
  if (!hasMouseHover()) expect(feedbackColors(warning)).toEqual(before);
});

test('过期的入口事件不能激活不使用本层笔画的图层', () => {
  const paper = createPaper(2);
  const { strip } = createLayerRail(paper);
  const buttons = layerButtons(strip);
  // The Shader changed after this render; the stale entry is still mounted.
  paper.layers.items[1].setAcceptsStrokes(false, true);
  act(() => buttons[1].click());
  expect(paper.layers.active).toBe(paper.layers.items[0]);
});

test('操作前收尾改变 Shader 声明时，重新检查目标是否接受笔画', () => {
  const paper = createPaper(2);
  const target = paper.layers.items[1];
  const { strip } = createLayerRail(paper, () => target.setAcceptsStrokes(false));
  const activate = vi.spyOn(paper.layers, 'activate');
  act(() => layerButtons(strip)[1].click());
  expect(activate).not.toHaveBeenCalled();
  expect(paper.layers.active).toBe(paper.layers.items[0]);
});

test('keeps Link, both dividers and Add outside the scrolling layer switch and reflects SDK link changes', () => {
  const paper = createPaper();
  const { strip } = createLayerRail(paper);
  const link = strip.querySelector<HTMLButtonElement>('button[aria-label="Link"]')!;
  const group = strip.querySelector<HTMLElement>('[role="radiogroup"]')!;
  const add = strip.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!;
  const dividers = Array.from(strip.querySelectorAll<HTMLElement>('[class*="layerDivider"]'));
  expect(getComputedStyle(group).overflowY).toBe('auto');
  expect(getComputedStyle(group).overflowX).toBe('hidden');
  expect(getComputedStyle(layerButtons(strip)[0]).touchAction).toBe('pan-y');
  expect(group.contains(link)).toBe(false);
  expect(group.contains(add)).toBe(false);
  expect(getComputedStyle(link).flexShrink).toBe('0');
  expect(link.querySelector('.lucide-link')).not.toBeNull();
  expect(dividers).toHaveLength(2);
  for (const divider of dividers) expect(divider.getAttribute('aria-hidden')).toBe('true');
  expect(dividers[0].getBoundingClientRect().bottom).toBeLessThanOrEqual(group.getBoundingClientRect().top);
  expect(group.getBoundingClientRect().bottom).toBeLessThanOrEqual(dividers[1].getBoundingClientRect().top);
  expect(dividers[1].getBoundingClientRect().bottom).toBeLessThanOrEqual(add.getBoundingClientRect().top);
  act(() => link.click());
  expect(paper.viewLinked).toBe(false);
  expect(strip.querySelector('button[aria-label="Unlink"] .lucide-unlink')).not.toBeNull();
  act(() => paper.setViewLinked(true));
  expect(strip.querySelector('button[aria-label="Link"]')).not.toBeNull();
});

test('vertical rail geometry fits one layer and scrolls only the layer switch while Link, dividers and Add stay fixed', () => {
  const one = createLayerRail(createPaper(1));
  const oneRailRect = one.strip.getBoundingClientRect();
  const oneGroup = one.strip.querySelector<HTMLElement>('[role="radiogroup"]')!;
  const oneAdd = one.strip.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!;
  expect(oneRailRect.height).toBeGreaterThan(oneGroup.clientHeight);
  expect(oneRailRect.top + oneRailRect.height / 2).toBeCloseTo(window.innerHeight / 2, 0);
  expect(oneGroup.scrollHeight).toBeGreaterThanOrEqual(oneGroup.clientHeight);
  expect(oneAdd.getBoundingClientRect().top).toBeGreaterThanOrEqual(oneGroup.getBoundingClientRect().bottom);

  const link = one.strip.querySelector<HTMLButtonElement>('button[aria-label="Link"]')!;
  const expectRailCorners = () => {
    const railRect = one.strip.getBoundingClientRect();
    for (const [button, corner] of [[link, 'borderTopLeftRadius'], [oneAdd, 'borderBottomLeftRadius']] as const) {
      const rect = button.getBoundingClientRect();
      const radii = getComputedStyle(button)[corner].split(' ').map(parseFloat);
      const outerRadius = parseFloat(getComputedStyle(one.strip)[corner]);
      expect(radii[0] + rect.left - railRect.left).toBeCloseTo(outerRadius);
      const verticalInset = button === link ? rect.top - railRect.top : railRect.bottom - rect.bottom;
      expect((radii[1] ?? radii[0]) + verticalInset).toBeCloseTo(outerRadius);
    }
  };
  expectRailCorners();
  one.strip.style.setProperty('--layer-rail-padding-inline', '8px');
  one.strip.style.setProperty('--layer-rail-padding-block', '4px');
  one.strip.style.setProperty('--layer-group-border', '3px');
  expectRailCorners();

  act(() => reactRoot?.unmount());
  reactRoot = undefined;
  document.body.replaceChildren();
  const many = createLayerRail(createPaper(80));
  const railRect = many.strip.getBoundingClientRect();
  const group = many.strip.querySelector<HTMLElement>('[role="radiogroup"]')!;
  const fixedLink = many.strip.querySelector<HTMLButtonElement>('button[aria-label="Link"]')!;
  const dividers = Array.from(many.strip.querySelectorAll<HTMLElement>('[class*="layerDivider"]'));
  const add = many.strip.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!;
  expect(railRect.height).toBeLessThan(window.innerHeight);
  expect(railRect.top + railRect.height / 2).toBeCloseTo(window.innerHeight / 2, 0);
  expect(group.clientHeight).toBeLessThan(group.scrollHeight);
  // The switcher keeps its own border while its options move inside it.
  expect(getComputedStyle(group).borderLeftWidth).toBe('1px');
  expect(getComputedStyle(group).borderRightWidth).toBe('1px');
  expect(getComputedStyle(group).borderBottomLeftRadius).not.toBe('0px');
  expect(getComputedStyle(many.strip).overflowY).toBe('visible');
  expect(dividers).toHaveLength(2);
  const fixedTop = fixedLink.getBoundingClientRect().top;
  expect(fixedLink.getBoundingClientRect().bottom).toBeLessThanOrEqual(dividers[0].getBoundingClientRect().top);
  expect(dividers[0].getBoundingClientRect().bottom).toBeLessThanOrEqual(group.getBoundingClientRect().top);
  expect(group.getBoundingClientRect().bottom).toBeLessThanOrEqual(dividers[1].getBoundingClientRect().top);
  expect(dividers[1].getBoundingClientRect().bottom).toBeLessThanOrEqual(add.getBoundingClientRect().top);
  expect(add.getBoundingClientRect().bottom).toBeLessThanOrEqual(railRect.bottom);
  const fixedRects = [fixedLink, ...dividers, add].map((element) => element.getBoundingClientRect());
  const groupTop = group.getBoundingClientRect().top;
  const firstOptionTop = layerButtons(many.strip)[0].getBoundingClientRect().top;
  group.scrollTop = group.scrollHeight;
  expect(group.scrollTop).toBeGreaterThan(0);
  // Only the options move; the switcher frame and the surrounding controls stay put.
  expect(layerButtons(many.strip)[0].getBoundingClientRect().top).toBeLessThan(firstOptionTop);
  expect(group.getBoundingClientRect().top).toBeCloseTo(groupTop, 1);
  [fixedLink, ...dividers, add].forEach((element, index) => {
    expect(element.getBoundingClientRect().top).toBeCloseTo(fixedRects[index].top, 1);
    expect(element.getBoundingClientRect().bottom).toBeCloseTo(fixedRects[index].bottom, 1);
  });
  expect(fixedLink.getBoundingClientRect().top).toBe(fixedTop);
  expectHitTarget(add);
});

test('rail stays against the Canvas right edge without occupying a sidebar column', () => {
  const { strip, root } = createLayerRail(createPaper(40));
  root.style.cssText = 'position: relative; width: 240px; height: 320px;';
  const canvas = root.getBoundingClientRect();
  const rail = strip.getBoundingClientRect();
  const link = strip.querySelector<HTMLButtonElement>('button[aria-label="Link"]')!;
  const group = strip.querySelector<HTMLElement>('[role="radiogroup"]')!;
  const add = strip.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!;
  expect(rail.right).toBeCloseTo(canvas.right, 0);
  expect(rail.width).toBeLessThan(60);
  expect(rail.top + rail.height / 2).toBeCloseTo(canvas.top + canvas.height / 2, 0);
  expect(link.getBoundingClientRect().bottom).toBeLessThan(group.getBoundingClientRect().top);
  expect(group.clientHeight).toBeLessThan(group.scrollHeight);
  expect(group.getBoundingClientRect().bottom).toBeLessThan(add.getBoundingClientRect().top);
  expect(add.getBoundingClientRect().bottom).toBeLessThanOrEqual(rail.bottom);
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

test.each([
  { enabled: true, active: false },
  { enabled: true, active: true },
  { enabled: false, active: false },
  { enabled: false, active: true },
])('keeps enabled=$enabled independent from active=$active', ({ enabled, active }) => {
  const paper = createPaper(2);
  const layer = paper.layers.items[1];
  layer.setEnabled(enabled);
  if (active) paper.layers.activate(layer);
  const { strip } = createLayerRail(paper);
  const button = layerButtons(strip)[1];
  const index = button.querySelector<HTMLElement>('[class*="layerIndex"]')!;
  expect(button.querySelector('svg')).toBeNull();
  expect(button.getAttribute('aria-checked')).toBe(String(active));
  expect(button.className.includes('layerActive')).toBe(active);
  expect(button.className.includes('layerDisabled')).toBe(!enabled);
  expect(button.disabled).toBe(false);
  expect(button.hasAttribute('aria-disabled')).toBe(false);
  expect(index.textContent).toBe('1');
  expect(getComputedStyle(index).textDecorationLine).toBe('none');
  const strike = getComputedStyle(button, '::after');
  if (enabled) {
    expect(strike.content).toBe('none');
  } else {
    expect(strike.width).toBe('16px');
    expect(strike.height).toBe('2px');
    expect(strike.backgroundColor).toBe(getComputedStyle(index).color);
  }
  expect(getComputedStyle(button, '::before').content).toBe('none');
  const slider = strip.querySelector<HTMLElement>('[data-slot="selection-indicator"]')!;
  const indicator = getComputedStyle(slider, '::before');
  expect(indicator.width).toBe('3px');
  expect(indicator.backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
  expect(Math.abs(slider.getBoundingClientRect().top - button.getBoundingClientRect().top) < 0.5).toBe(active);
  act(() => button.click());
  expect(paper.layers.active).toBe(layer);
  expect(button.getAttribute('aria-checked')).toBe('true');
  expect(strip.querySelectorAll('[aria-haspopup], [aria-expanded]')).toHaveLength(0);
});

test('segments share a border without widening the rail, and disabled multi-digit numbers stay centered', () => {
  const paper = createPaper(120);
  for (const index of [0, 9, 99]) paper.layers.items[index].setEnabled(false);
  paper.layers.activate(paper.layers.items[99]);
  const { strip } = createLayerRail(paper);
  const group = strip.querySelector<HTMLElement>('[role="radiogroup"]')!;
  expect(strip.getBoundingClientRect().width).toBe(50);
  expect(getComputedStyle(group).borderLeftWidth).toBe('1px');
  expect(getComputedStyle(group).rowGap).toBe('2px');
  // The switch itself is the single scroll viewport of the Rail.
  expect(getComputedStyle(group).overflowY).toBe('auto');
  expect(group.scrollWidth).toBe(group.clientWidth);
  for (const position of [0, 9, 99]) {
    const button = layerButtons(strip)[position];
    const number = button.querySelector<HTMLElement>('[class*="layerIndex"]')!.getBoundingClientRect();
    const bounds = button.getBoundingClientRect();
    expect(bounds.width).toBe(36);
    expect(bounds.height).toBe(36);
    expect(getComputedStyle(button).borderLeftWidth).toBe('0px');
    expect(number.left).toBeGreaterThanOrEqual(bounds.left + 4);
    expect(number.right).toBeLessThanOrEqual(bounds.right);
    expect(number.left + number.width / 2).toBeCloseTo(bounds.left + bounds.width / 2, 1);
    expect(number.top + number.height / 2).toBeCloseTo(bounds.top + bounds.height / 2, 1);
  }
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
  expect(buttons.map((button) => button.textContent)).toEqual(['0', '1', '2']);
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
  expect(buttons.map((button) => button.getAttribute('aria-checked'))).toEqual(['false', 'false', 'true']);
  expect(strip.querySelector('[aria-haspopup], [aria-expanded]')).toBeNull();
  expect(document.querySelector('[data-slot="popover-content"]')).toBeNull();
});

test('Tab enters only the checked radio and leaves for the independent Add or Link button', async () => {
  const paper = createPaper(3);
  paper.layers.activate(paper.layers.items[1]);
  const { strip } = createLayerRail(paper);
  const group = strip.querySelector<HTMLElement>('[role="radiogroup"]')!;
  const buttons = layerButtons(strip);
  const link = strip.querySelector<HTMLButtonElement>('[aria-label="Link"]')!;
  const add = strip.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!;
  expect(group.getAttribute('aria-orientation')).toBe('vertical');
  expect(group.querySelectorAll('[role="radio"]')).toHaveLength(3);
  expect(group.querySelector('[aria-pressed]')).toBeNull();
  expect(group.contains(link)).toBe(false);
  expect(group.contains(add)).toBe(false);
  expect(buttons.map((button) => button.tabIndex)).toEqual([-1, 0, -1]);
  link.focus();
  await act(async () => { await userEvent.keyboard('{Tab}'); });
  expect(document.activeElement).toBe(buttons[1]);
  expect(buttons[1].matches(':focus-visible')).toBe(true);
  expect(getComputedStyle(buttons[1]).outlineStyle).toBe('solid');
  expect(getComputedStyle(buttons[1]).outlineWidth).toBe('2px');
  await act(async () => { await userEvent.keyboard('{Tab}'); });
  expect(document.activeElement).toBe(add);
  await act(async () => { await userEvent.keyboard('{Shift>}{Tab}{/Shift}'); });
  expect(document.activeElement).toBe(buttons[1]);
  await act(async () => { await userEvent.keyboard('{Shift>}{Tab}{/Shift}'); });
  expect(document.activeElement).toBe(link);
  expect(paper.layers.active).toBe(paper.layers.items[1]);
});

test('arrow keys select and focus enabled or disabled layers, wrapping without reordering', async () => {
  const paper = createPaper(3);
  paper.layers.items[1].setEnabled(false);
  const move = vi.spyOn(paper.layers, 'move');
  const { strip } = createLayerRail(paper);
  const buttons = layerButtons(strip);
  buttons[0].focus();
  for (const [key, position] of [
    ['ArrowDown', 1], ['ArrowRight', 2], ['ArrowDown', 0],
    ['ArrowUp', 2], ['ArrowLeft', 1], ['Home', 0], ['End', 2],
  ] as const) {
    await act(async () => { await userEvent.keyboard(`{${key}}`); });
    expect(paper.layers.active).toBe(paper.layers.items[position]);
    expect(document.activeElement).toBe(buttons[position]);
    expect(buttons.map((button) => button.tabIndex)).toEqual(buttons.map((_, index) => index === position ? 0 : -1));
    expect(strip.querySelectorAll('[role="radio"][aria-checked="true"]')).toHaveLength(1);
  }
  expect(move).not.toHaveBeenCalled();
  expect(paper.layers.items.map((layer) => layer.id)).toEqual(['layer-1', 'layer-2', 'layer-3']);
});

test('Space selects a focused radio and pressing it again does not repeat activation', async () => {
  const { strip, paper } = createLayerRail();
  const activate = vi.spyOn(paper.layers, 'activate');
  const button = layerButtons(strip)[1];
  button.focus();
  expect(paper.layers.active).toBe(paper.layers.items[0]);
  await act(async () => { await userEvent.keyboard('[Space]'); });
  expect(paper.layers.active).toBe(paper.layers.items[1]);
  await act(async () => { await userEvent.keyboard('[Space]'); });
  expect(activate).toHaveBeenCalledExactlyOnceWith(paper.layers.items[1]);
});

test('one-layer keyboard selection is a no-op and activation failures preserve focus and selection', async () => {
  const before = vi.fn();
  const { strip, paper } = createLayerRail(createPaper(1), before);
  const first = layerButtons(strip)[0];
  first.focus();
  await act(async () => { await userEvent.keyboard('{ArrowDown}{ArrowUp}{Home}{End}'); });
  expect(before).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(first);
  act(() => paper.layers.add());
  before.mockImplementationOnce(() => { throw new Error('stroke end failed'); });
  await act(async () => { await userEvent.keyboard('{ArrowDown}'); });
  expect(paper.layers.active).toBe(paper.layers.items[0]);
  expect(document.activeElement).toBe(first);
  expect(layerButtons(strip).map((button) => button.tabIndex)).toEqual([0, -1]);
  expect(strip.querySelector('[role="alert"]')?.textContent).toBe('stroke end failed');
});

test('hover and focus preserve selection and active styling, while external activation only moves focus inside the group', async () => {
  const { strip, paper } = createLayerRail();
  const buttons = layerButtons(strip);
  const activeBackground = getComputedStyle(buttons[0]).backgroundColor;
  await page.getByRole('radio', { name: '图层 0', exact: true }).hover();
  expect(getComputedStyle(buttons[0]).backgroundColor).toBe(activeBackground);
  await page.getByRole('radio', { name: '图层 1', exact: true }).hover();
  // Allow the short background transition to settle before comparing Hover to Active.
  await expect.poll(() => getComputedStyle(buttons[1]).backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
  expect(getComputedStyle(buttons[1]).backgroundColor).not.toBe(activeBackground);
  buttons[1].focus();
  expect(paper.layers.active).toBe(paper.layers.items[0]);
  act(() => paper.layers.activate(paper.layers.items[1]));
  expect(document.activeElement).toBe(buttons[1]);
  act(() => paper.layers.activate(paper.layers.items[0]));
  expect(document.activeElement).toBe(buttons[0]);
  const link = strip.querySelector<HTMLButtonElement>('[aria-label="Link"]')!;
  link.focus();
  act(() => paper.layers.activate(paper.layers.items[1]));
  expect(document.activeElement).toBe(link);
  expect(buttons.map((button) => button.tabIndex)).toEqual([-1, 0]);
});

test('selection changes reveal the active layer, while manual scrolling preserves selection and keeps Add reachable', async () => {
  const { strip, paper } = createLayerRail(createPaper(80));
  const buttons = layerButtons(strip);
  const scroller = strip.querySelector<HTMLElement>('[role="radiogroup"]')!;
  buttons[0].focus();
  await act(async () => { await userEvent.keyboard('{End}'); });
  expect(document.activeElement).toBe(buttons[79]);
  expectHitTarget(buttons[79]);
  const viewport = scroller.getBoundingClientRect();
  expect(buttons[79].getBoundingClientRect().bottom).toBeLessThanOrEqual(viewport.bottom);
  const slider = scroller.querySelector<HTMLElement>('[data-slot="selection-indicator"]')!;
  for (const animation of slider.getAnimations()) animation.finish();
  expect(slider.getBoundingClientRect().top).toBeCloseTo(buttons[79].getBoundingClientRect().top, 1);
  scroller.scrollTop = 0;
  scroller.dispatchEvent(new Event('scroll'));
  expect(slider.getBoundingClientRect().top).toBeCloseTo(buttons[79].getBoundingClientRect().top, 1);
  expect(paper.layers.active).toBe(paper.layers.items[79]);
  expect(buttons[79].getAttribute('aria-checked')).toBe('true');
  act(() => paper.layers.activate(paper.layers.items[0]));
  expectHitTarget(buttons[0]);
  act(() => paper.layers.activate(paper.layers.items[79]));
  await act(async () => { await userEvent.keyboard('{Tab}'); });
  const add = strip.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!;
  expect(document.activeElement).toBe(add);
  expectHitTarget(add);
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

test('新增图层插入到当前激活层之后并激活，当前层为末层时追加到末尾', () => {
  const paper = createPaper(4);
  paper.replaceLayers(['a', 'b', 'c', 'd'], 'b');
  const { strip } = createLayerRail(paper);
  const add = strip.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!;
  act(() => add.click());
  const first = paper.layers.active;
  expect(first.id).toBe('layer-5');
  expect(paper.layers.items.map((layer) => layer.id)).toEqual(['a', 'b', first.id, 'c', 'd']);
  expect(layerButtons(strip).map((button) => button.textContent)).toEqual(['0', '1', '2', '3', '4']);
  expect(layerButtons(strip).map((button) => button.getAttribute('aria-checked'))).toEqual(['false', 'false', 'true', 'false', 'false']);
  act(() => paper.layers.activate(paper.layers.items[4]));
  act(() => add.click());
  const last = paper.layers.active;
  expect(last.id).toBe('layer-6');
  expect(paper.layers.items.map((layer) => layer.id)).toEqual(['a', 'b', first.id, 'c', 'd', last.id]);
  expect(layerButtons(strip).map((button) => button.textContent)).toEqual(['0', '1', '2', '3', '4', '5']);
  expect(layerButtons(strip).at(-1)!.getAttribute('aria-checked')).toBe('true');
});

test('Rail 隐藏层不改变新增位置，隐藏的激活层仍按完整集合定位', () => {
  const paper = createPaper(4);
  paper.replaceLayers(['a', 'b', 'c', 'd'], 'b');
  const [, second, third] = paper.layers.items;
  second.setAcceptsStrokes(false);
  third.setAcceptsStrokes(false);
  const { strip } = createLayerRail(paper);
  expect(layerButtons(strip).map((button) => button.textContent)).toEqual(['0', '3']);
  act(() => strip.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!.click());
  const added = paper.layers.active;
  expect(added.id).toBe('layer-5');
  // The hidden active Layer keeps its real position as the insertion reference.
  expect(paper.layers.items.map((layer) => layer.id)).toEqual(['a', 'b', added.id, 'c', 'd']);
  expect(paper.layers.items[1]).toBe(second);
  expect(layerButtons(strip).map((button) => button.textContent)).toEqual(['0', '2', '4']);
  expect(layerButtons(strip).map((button) => button.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false']);
});

test('操作前收尾改变激活层后，按最新激活层的位置新增', () => {
  const paper = createPaper(3);
  const before = vi.fn(() => paper.layers.activate(paper.layers.items[2]));
  const { strip } = createLayerRail(paper, before);
  expect(paper.layers.active).toBe(paper.layers.items[0]);
  act(() => strip.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!.click());
  expect(before).toHaveBeenCalledOnce();
  const added = paper.layers.active;
  expect(added.id).toBe('layer-4');
  expect(paper.layers.items.map((layer) => layer.id)).toEqual(['layer-1', 'layer-2', 'layer-3', added.id]);
  expect(layerButtons(strip).map((button) => button.textContent)).toEqual(['0', '1', '2', '3']);
  expect(layerButtons(strip).at(-1)!.getAttribute('aria-checked')).toBe('true');
});

test('输入能力：Rail 触摸新增不残留 Hover，选中与禁用图层语义保留', async () => {
  const { strip, paper } = createLayerRail();
  const add = strip.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!;
  const link = strip.querySelector<HTMLButtonElement>('[aria-label="Link"]')!;
  const [active, other] = layerButtons(strip);
  await expectInputHover(link);
  await expectInputHover(active, false);
  await expectInputHover(other);
  const before = await expectInputHover(add);
  const count = paper.layers.items.length;
  const activeIndex = paper.layers.items.indexOf(paper.layers.active);
  await tap(add);
  expect(paper.layers.items).toHaveLength(count + 1);
  // The new Layer follows the active one, so it is not necessarily the last item.
  expect(paper.layers.active).toBe(paper.layers.items[activeIndex + 1]);
  if (!hasMouseHover()) expect(feedbackColors(add)).toEqual(before);
});

test('按压反馈：Rail 零位移按钮和已选图层可见反馈，取消不操作且松手只新增一次', async () => {
  const { strip, paper } = createLayerRail();
  const add = strip.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!;
  const link = strip.querySelector<HTMLButtonElement>('[aria-label="Link"]')!;
  const selected = layerButtons(strip)[0];
  for (const target of [selected, link, add]) {
    await settleFeedback(target);
    const before = feedbackColors(target);
    const rect = target.getBoundingClientRect();
    await startTouch(target);
    try {
      expect(feedbackColors(target)).not.toEqual(before);
      expect(target.getBoundingClientRect().top).toBe(rect.top);
      expect(paper.layers.items).toHaveLength(2);
      expect(paper.layers.active).toBe(paper.layers.items[0]);
      expect(paper.viewLinked).toBe(true);
    } finally { await endTouch(true); }
    await settleFeedback(target);
    if (!hasMouseHover()) expect(feedbackColors(target)).toEqual(before);
    expect(selected.getAttribute('aria-checked')).toBe('true');
  }
  await startTouch(add);
  try { expect(paper.layers.items).toHaveLength(2); }
  finally { await endTouch(); }
  expect(paper.layers.items).toHaveLength(3);
});

/** Mount without the Chinese-name lookups the other helpers use: this face speaks English. */
function mountRail(paper: FakePaper) {
  const root = document.createElement('div');
  document.body.append(root);
  act(() => {
    reactRoot = createRoot(root);
    reactRoot.render(<LayerRail paper={paper} />);
  });
  return { paper, root, strip: root.querySelector<HTMLElement>('[role="group"]')! };
}

test('英文界面下图层快速选择条按英文取词', () => {
  try {
    initLocale(null, ['en-US']);
    const paper = createPaper(2);
    const { strip } = mountRail(paper);

    expect(strip.getAttribute('aria-label')).toBe('Layer list');
    expect(strip.querySelector<HTMLElement>('[role="radiogroup"]')!.getAttribute('aria-label')).toBe('Current layer');
    expect(Array.from(strip.querySelectorAll<HTMLButtonElement>('[data-selection-item]')).map((button) => button.getAttribute('aria-label')))
      .toEqual(['Layer 0', 'Layer 1']);
    expect(strip.querySelector<HTMLButtonElement>('[aria-label="Add layer"]')).not.toBeNull();
    // Link / Unlink were already English in both interfaces and keep their wording.
    expect(strip.querySelector<HTMLButtonElement>('[aria-label="Link"]')).not.toBeNull();
    expect(strip.textContent).not.toMatch(/[一-龥]/);
  } finally {
    initLocale(null, ['zh-CN']);
  }
});

test('英文界面下空态说明与禁用标记按英文取词', async () => {
  try {
    initLocale(null, ['en-US']);
    const empty = createPaper(1);
    empty.layers.items[0].setAcceptsStrokes(false);
    const { strip } = mountRail(empty);
    const warning = strip.querySelector<HTMLButtonElement>('[aria-label="No drawable layers"]')!;
    expect(warning).not.toBeNull();
    act(() => warning.click());
    await vi.waitFor(() => expect(document.querySelector('[data-slot="popover-content"][data-open]')?.textContent)
      .toBe('There are no layers you can draw on. Add a layer to start drawing.'));

    const disabled = createPaper(1);
    disabled.layers.items[0].setEnabled(false);
    expect(Array.from(mountRail(disabled).strip.querySelectorAll<HTMLButtonElement>('[data-selection-item]'))
      .map((button) => button.getAttribute('aria-label'))).toEqual(['Layer 0 (disabled)']);
  } finally {
    initLocale(null, ['zh-CN']);
  }
});
