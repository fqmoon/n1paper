// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import type { ShaderParamDefinition, ShaderParamValue } from 'n1paper';

import '../style.css';

import { OverlayStackProvider } from '../components/overlay/OverlayStack';
import type { LayerStripLayer, LayerStripPaper } from '../toolbar/contracts';

import { LayerDock } from './layer-dock';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let reactRoot: Root | undefined;

const definitions: readonly ShaderParamDefinition[] = [
  { name: 'n1_param_opacity', line: 1, type: 'f32', defaultValue: 0.8, control: 'number', min: 0, max: 1 },
  { name: 'n1_param_color', line: 2, type: 'color', defaultValue: '#FFFFFFFF', control: 'color_picker' },
];

interface FakeMaterial {
  values: Readonly<Record<string, ShaderParamValue>>;
  writes: Array<[string, ShaderParamValue]>;
  getParameterDefinitions(): readonly ShaderParamDefinition[];
  getParameterValues(): Readonly<Record<string, ShaderParamValue>>;
  setParameter(name: string, value: ShaderParamValue): void;
}

interface FakeLayer extends LayerStripLayer {
  material: FakeMaterial;
  kill(): void;
}

type FakePaper = LayerStripPaper & {
  replaceLayers(ids: string[], activeId?: string): void;
};

function createPaper(count = 3): FakePaper {
  let layers: FakeLayer[] = [];
  let active!: FakeLayer;
  let viewLinked = true;
  let nextId = count + 1;
  const listeners = new Map<'contentchange' | 'viewchange', Set<() => void>>();
  const emit = (type: 'contentchange' | 'viewchange') => listeners.get(type)?.forEach((listener) => listener());

  const makeLayer = (id: string): FakeLayer => {
    let enabled = true;
    let alive = true;
    const material: FakeMaterial = {
      values: Object.freeze({ n1_param_opacity: 0.8, n1_param_color: '#FFFFFFFF' }),
      writes: [],
      getParameterDefinitions: () => definitions,
      getParameterValues: () => material.values,
      setParameter(name, value) {
        if (!alive) throw new Error('Layer is no longer available');
        material.writes.push([name, value]);
        material.values = Object.freeze({ ...material.values, [name]: value });
        emit('contentchange');
      },
    };
    return {
      id,
      get enabled() { return enabled; },
      setEnabled(next) {
        if (!alive) throw new Error('Layer is no longer available');
        enabled = next;
        emit('contentchange');
      },
      getBrushMaterial() {
        if (!alive) throw new Error('Layer is no longer available');
        return material;
      },
      material,
      kill() { alive = false; },
    };
  };

  layers = Array.from({ length: count }, (_, index) => makeLayer(`layer-${index + 1}`));
  active = layers[0];
  const requireCurrent = (layer: LayerStripLayer) => {
    if (!layers.includes(layer as FakeLayer)) throw new RangeError('Invalid layer');
  };

  const paper: FakePaper = {
    get viewLinked() { return viewLinked; },
    setViewLinked(linked) {
      if (viewLinked === linked) return;
      viewLinked = linked;
      emit('viewchange');
    },
    layers: {
      get items() { return layers.slice(); },
      get active() { return active; },
      add() {
        const layer = makeLayer(`layer-${nextId++}`);
        layers = [...layers, layer];
        emit('contentchange');
        return layer;
      },
      remove(layer) {
        requireCurrent(layer);
        if (layers.length <= 1) throw new RangeError('Layer collection must contain at least one layer');
        const index = layers.indexOf(layer as FakeLayer);
        const wasActive = active === layer;
        (layer as FakeLayer).kill();
        layers = layers.filter((candidate) => candidate !== layer);
        if (wasActive) active = layers[Math.min(index, layers.length - 1)];
        emit('contentchange');
        if (wasActive) emit('viewchange');
      },
      move(layer, index) {
        requireCurrent(layer);
        const old = layers.indexOf(layer as FakeLayer);
        if (index === old) return false;
        layers.splice(old, 1);
        layers.splice(index, 0, layer as FakeLayer);
        emit('contentchange');
        return true;
      },
      async duplicate(layer) {
        requireCurrent(layer);
        const copy = makeLayer(`layer-${nextId++}`);
        copy.setEnabled(layer.enabled);
        layers.splice(layers.indexOf(layer as FakeLayer) + 1, 0, copy);
        active = copy;
        emit('contentchange');
        emit('viewchange');
        return copy;
      },
      activate(layer) {
        requireCurrent(layer);
        if (active === layer) return;
        active = layer as FakeLayer;
        emit('viewchange');
      },
    },
    addEventListener(type, listener) {
      const typeListeners = listeners.get(type) ?? new Set();
      typeListeners.add(listener);
      listeners.set(type, typeListeners);
    },
    removeEventListener(type, listener) { listeners.get(type)?.delete(listener); },
    replaceLayers(nextIds, nextActive = nextIds[0]) {
      layers = nextIds.map((id) => makeLayer(id));
      active = layers.find((layer) => layer.id === nextActive) ?? layers[0];
      emit('contentchange');
      emit('viewchange');
    },
  };
  return paper;
}

interface DockOptions {
  beforeMutation?: () => void;
  canInteract?: () => boolean;
}

function DockHarness({ paper, canvas, beforeMutation, canInteract = () => true }: { paper: FakePaper; canvas: HTMLCanvasElement } & DockOptions) {
  const [railPopoverOpen, setRailPopoverOpen] = useState(false);
  return <OverlayStackProvider><LayerDock
    canvas={canvas}
    paper={paper}
    canInteract={canInteract}
    railPopoverOpen={railPopoverOpen}
    onRailPopoverOpenChange={setRailPopoverOpen}
    onBeforeLayerMutation={beforeMutation ?? (() => {})}
    onBeforeMaterialMutation={() => {}}
  /></OverlayStackProvider>;
}

function createDock(paper = createPaper(), options: DockOptions = {}) {
  document.body.innerHTML = `
    <div class="app-shell sidebar-collapsed">
      <aside class="sidebar"></aside>
      <main class="main">
        <div class="canvas-area">
          <canvas id="webgpu-canvas"></canvas>
          <div id="dock-root"></div>
        </div>
      </main>
    </div>
  `;
  const canvas = document.querySelector<HTMLCanvasElement>('#webgpu-canvas')!;
  const host = document.querySelector<HTMLElement>('#dock-root')!;
  act(() => {
    reactRoot = createRoot(host);
    reactRoot.render(<DockHarness paper={paper} canvas={canvas} {...options} />);
  });
  const rerender = (next: FakePaper) => {
    act(() => reactRoot?.render(<DockHarness paper={next} canvas={canvas} {...options} />));
  };
  const toggle = () => host.querySelector<HTMLButtonElement>('.layer-dock-toggle')!;
  const sidebar = () => host.querySelector<HTMLElement>('.layer-sidebar');
  const rail = () => host.querySelector<HTMLElement>('[role="group"][aria-label="图层列表"]');
  const sections = () => Array.from(host.querySelectorAll<HTMLElement>('.layer-section'));
  const section = (number: number) => sections().find((candidate) => candidate.getAttribute('aria-label') === `图层 ${number}`)!;
  const expansion = () => sections().map((candidate) => candidate
    .querySelector<HTMLButtonElement>('[aria-label^="折叠图层"], [aria-label^="展开图层"]')!
    .getAttribute('aria-expanded'));
  const open = () => act(() => toggle().click());
  const globalAction = (text: string) => act(() => {
    const button = [...host.querySelectorAll<HTMLButtonElement>('.layer-sidebar-actions button')]
      .find((candidate) => candidate.getAttribute('aria-label') === text)!;
    button.click();
  });
  return { paper, canvas, host, toggle, sidebar, rail, sections, section, expansion, open, rerender, globalAction };
}

function pointerDown(target: EventTarget) {
  const event = new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', button: 0 });
  act(() => target.dispatchEvent(event));
  return event;
}

function pressKey(target: EventTarget, key: string) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  act(() => target.dispatchEvent(event));
  return event;
}

function stepSlider(slider: HTMLElement) {
  return pressKey(slider, 'ArrowRight');
}

afterEach(async () => {
  if (reactRoot) act(() => reactRoot?.unmount());
  reactRoot = undefined;
  vi.restoreAllMocks();
  document.body.replaceChildren();
  await page.viewport(414, 896);
});

test('默认关闭：只显示 Rail，开关贴在 Rail 左侧边缘并垂直居中', () => {
  const dock = createDock(createPaper(3));
  expect(dock.sidebar()).toBeNull();
  expect(dock.rail()).not.toBeNull();

  const toggleRect = dock.toggle().getBoundingClientRect();
  const railRect = dock.rail()!.getBoundingClientRect();
  const canvasRect = dock.canvas.getBoundingClientRect();
  expect(Math.abs(toggleRect.right - railRect.left)).toBeLessThanOrEqual(1);
  expect(Math.abs((toggleRect.top + toggleRect.height / 2) - (railRect.top + railRect.height / 2))).toBeLessThanOrEqual(1);
  expect(railRect.right).toBeCloseTo(canvasRect.right, 0);
  expect(railRect.right).toBeCloseTo(window.innerWidth, 0);
  const railStyle = getComputedStyle(dock.rail()!);
  expect(railStyle.borderTopRightRadius).toBe('0px');
  expect(railStyle.borderBottomRightRadius).toBe('0px');
  expect(dock.toggle().getAttribute('aria-expanded')).toBe('false');
  expect(dock.toggle().getAttribute('aria-label')).toBe('打开图层侧栏');
  expect(dock.toggle().querySelector('svg')?.getAttribute('class')).toContain('chevron-left');

  // Changing the toggle width must not resize the Rail or shift its right edge.
  expect(toggleRect.width).toBe(24);
  dock.toggle().style.width = '32px';
  const widerToggleRailRect = dock.rail()!.getBoundingClientRect();
  expect(widerToggleRailRect.width).toBeCloseTo(railRect.width, 0);
  expect(widerToggleRailRect.right).toBeCloseTo(railRect.right, 0);
  dock.toggle().style.removeProperty('width');
});

test('打开后隐藏 Rail：Sidebar 全高覆盖 Canvas，开关贴在 Sidebar 左侧', () => {
  const dock = createDock(createPaper(3));
  dock.open();

  expect(dock.rail()).toBeNull();
  const sidebar = dock.sidebar()!;
  expect(sidebar).not.toBeNull();
  const canvasRect = dock.canvas.getBoundingClientRect();
  const sidebarRect = sidebar.getBoundingClientRect();
  const toggleRect = dock.toggle().getBoundingClientRect();
  expect(sidebarRect.top).toBeCloseTo(canvasRect.top, 0);
  expect(sidebarRect.bottom).toBeCloseTo(canvasRect.bottom, 0);
  expect(sidebarRect.right).toBeCloseTo(canvasRect.right, 0);
  expect(Math.abs(toggleRect.right - sidebarRect.left)).toBeLessThanOrEqual(1);
  expect(dock.toggle().getAttribute('aria-expanded')).toBe('true');
  expect(dock.toggle().getAttribute('aria-label')).toBe('关闭图层侧栏');
  expect(dock.toggle().querySelector('svg')?.getAttribute('class')).toContain('chevron-right');
  expect(sidebar.querySelector('h2')?.textContent).toBe('图层');

  dock.open();
  expect(dock.sidebar()).toBeNull();
  expect(dock.rail()).not.toBeNull();
});

test('点击 Canvas 关闭 Sidebar，并吞掉这次 pointerdown', () => {
  const dock = createDock(createPaper(2));
  dock.open();
  const received: string[] = [];
  const listener = () => received.push('bubble');
  dock.canvas.addEventListener('pointerdown', listener);
  const event = pointerDown(dock.canvas);
  dock.canvas.removeEventListener('pointerdown', listener);

  expect(event.defaultPrevented).toBe(true);
  expect(received).toEqual([]);
  expect(dock.sidebar()).toBeNull();
  expect(dock.rail()).not.toBeNull();
});

test('Escape 关闭 Sidebar', () => {
  const dock = createDock(createPaper(2));
  dock.open();
  expect(pressKey(document, 'Escape').defaultPrevented).toBe(true);
  expect(dock.sidebar()).toBeNull();
  expect(dock.rail()).not.toBeNull();
});

test('Section 可单独折叠，全局按钮在全部折叠时展开，否则折叠', () => {
  const dock = createDock(createPaper(3));
  dock.open();
  const expectGlobalAction = (label: string, icon: string) => {
    const buttons = dock.host.querySelectorAll<HTMLButtonElement>('.layer-sidebar-actions button');
    expect(buttons.length).toBe(1);
    expect(buttons[0].getAttribute('aria-label')).toBe(label);
    expect(buttons[0].title).toBe(label);
    expect(buttons[0].disabled).toBe(false);
    expect(buttons[0].querySelector('svg')?.classList.contains(`lucide-${icon}`)).toBe(true);
  };

  // Match the Layer Rail's display order, and every Layer starts expanded.
  expect(dock.sections().map((section) => section.getAttribute('aria-label'))).toEqual(['图层 1', '图层 2', '图层 3']);
  expect(dock.expansion()).toEqual(['true', 'true', 'true']);
  expectGlobalAction('全部折叠', 'chevrons-down-up');

  act(() => dock.section(2).querySelector<HTMLButtonElement>('[aria-label="折叠图层 2"]')!.click());
  expect(dock.expansion()).toEqual(['true', 'false', 'true']);
  expect(dock.section(2).querySelector('.layer-section-body')).toBeNull();
  expect(dock.section(1).querySelector('.layer-section-body')).not.toBeNull();
  expectGlobalAction('全部折叠', 'chevrons-down-up');

  act(() => dock.section(2).querySelector<HTMLButtonElement>('[aria-label="展开图层 2"]')!.click());
  expect(dock.expansion()).toEqual(['true', 'true', 'true']);

  dock.globalAction('全部折叠');
  expect(dock.expansion()).toEqual(['false', 'false', 'false']);
  expect(dock.sections().every((section) => section.querySelector('.layer-section-body') === null)).toBe(true);
  expectGlobalAction('全部展开', 'chevrons-up-down');

  act(() => dock.section(2).querySelector<HTMLButtonElement>('[aria-label="展开图层 2"]')!.click());
  expect(dock.expansion()).toEqual(['false', 'true', 'false']);
  expectGlobalAction('全部折叠', 'chevrons-down-up');

  dock.globalAction('全部折叠');
  expect(dock.expansion()).toEqual(['false', 'false', 'false']);
  expectGlobalAction('全部展开', 'chevrons-up-down');

  dock.globalAction('全部展开');
  expect(dock.expansion()).toEqual(['true', 'true', 'true']);
  expectGlobalAction('全部折叠', 'chevrons-down-up');
});

test('直接编辑非激活 Layer 的参数，并且不激活它', () => {
  const dock = createDock(createPaper(2));
  dock.open();
  const [first, second] = dock.paper.layers.items as FakeLayer[];

  const slider = dock.section(2).querySelector<HTMLElement>('[role="slider"][aria-label="opacity"]')!;
  stepSlider(slider);

  expect(second.material.writes.map(([name]) => name)).toEqual(['n1_param_opacity']);
  expect(second.material.getParameterValues().n1_param_opacity).toBeGreaterThan(0.8);
  expect(first.material.writes).toEqual([]);
  expect(dock.paper.layers.active).toBe(first);
  expect(dock.section(1).getAttribute('data-active')).toBe('true');
  expect(dock.section(2).getAttribute('data-active')).toBe('false');
});

test('切换激活层不改变其他 Layer 的展开状态', () => {
  const dock = createDock(createPaper(3));
  dock.open();
  act(() => dock.section(3).querySelector<HTMLButtonElement>('[aria-label="折叠图层 3"]')!.click());

  act(() => dock.section(2).querySelector<HTMLButtonElement>('.layer-section-activate')!.click());

  expect(dock.paper.layers.active).toBe(dock.paper.layers.items[1]);
  expect(dock.section(2).getAttribute('data-active')).toBe('true');
  expect(dock.section(1).getAttribute('data-active')).toBe('false');
  expect(dock.section(3).querySelector('.layer-section-body')).toBeNull();
  expect(dock.section(1).querySelector('.layer-section-body')).not.toBeNull();
});

test('删除 Layer 后其 Section 消失，剩余 Layer 的参数仍写入正确对象', () => {
  const dock = createDock(createPaper(3));
  dock.open();
  const [first, second, removed] = dock.paper.layers.items as FakeLayer[];

  act(() => dock.paper.layers.remove(removed));

  expect(dock.sections().map((section) => section.getAttribute('aria-label'))).toEqual(['图层 1', '图层 2']);
  const slider = dock.section(1).querySelector<HTMLElement>('[role="slider"][aria-label="opacity"]')!;
  stepSlider(slider);

  expect(first.material.writes.map(([name]) => name)).toEqual(['n1_param_opacity']);
  expect(second.material.writes).toEqual([]);
  expect(removed.material.writes).toEqual([]);
});

test('切换 Paper 后回到关闭状态，折叠状态一并清空', () => {
  const dock = createDock(createPaper(2));
  dock.open();
  act(() => dock.section(2).querySelector<HTMLButtonElement>('[aria-label="折叠图层 2"]')!.click());

  dock.rerender(createPaper(2));

  expect(dock.sidebar()).toBeNull();
  expect(dock.rail()).not.toBeNull();
  dock.open();
  expect(dock.expansion()).toEqual(['true', 'true']);
});

test('打开 Sidebar 会收起 Rail 的浮层，关闭 Sidebar 后 Rail 不会自动重新打开它', () => {
  const dock = createDock(createPaper(2));
  const activeButton = dock.rail()!.querySelector<HTMLButtonElement>('button[aria-label="图层 1"]')!;
  act(() => activeButton.click());
  expect(document.querySelector('[data-slot="layer-popover"][data-open]')).not.toBeNull();

  dock.open();
  expect(dock.sidebar()).not.toBeNull();
  expect(document.querySelector('[data-slot="layer-popover"][data-open]')).toBeNull();

  dock.open();
  expect(dock.rail()).not.toBeNull();
  expect(document.querySelector('[data-slot="layer-popover"][data-open]')).toBeNull();
});

test('Rail 在 dock 内仍靠 Canvas 右侧垂直居中，图层过多时局部滚动', () => {
  const dock = createDock(createPaper(80));
  const rail = dock.rail()!;
  const railRect = rail.getBoundingClientRect();
  const canvasRect = dock.canvas.getBoundingClientRect();
  expect(railRect.right).toBeCloseTo(canvasRect.right, 0);
  expect(railRect.top + railRect.height / 2).toBeCloseTo(canvasRect.top + canvasRect.height / 2, 0);
  expect(railRect.height).toBeLessThanOrEqual(canvasRect.height - 164 + 1);
  const scroller = rail.querySelector<HTMLElement>('[class*="layerScrollArea"]')!;
  expect(scroller.clientHeight).toBeLessThan(scroller.scrollHeight);
});

test('Sidebar 只有一个纵向滚动容器', () => {
  const dock = createDock(createPaper(4));
  dock.open();
  const content = dock.sidebar()!.querySelector<HTMLElement>('.layer-sidebar-content')!;
  expect(getComputedStyle(content).overflowY).toBe('auto');
  expect(getComputedStyle(content).overflowX).toBe('hidden');
  expect(content.querySelectorAll('.layer-section').length).toBe(4);
});

test('360px 视口下 Sidebar 与开关不溢出，全局操作仍可命中', async () => {
  await page.viewport(360, 800);
  const dock = createDock(createPaper(2));
  dock.open();

  const sidebarRect = dock.sidebar()!.getBoundingClientRect();
  const toggleRect = dock.toggle().getBoundingClientRect();
  expect(sidebarRect.right).toBeLessThanOrEqual(window.innerWidth);
  expect(dock.sidebar()!.getBoundingClientRect().right).toBeCloseTo(window.innerWidth, 0);
  expect(toggleRect.left).toBeGreaterThanOrEqual(0);
  expect(Math.abs(toggleRect.right - sidebarRect.left)).toBeLessThanOrEqual(1);

  const collapseAll = [...dock.host.querySelectorAll<HTMLButtonElement>('.layer-sidebar-actions button')]
    .find((button) => button.getAttribute('aria-label') === '全部折叠')!;
  const rect = collapseAll.getBoundingClientRect();
  const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
  expect(hit !== null && collapseAll.contains(hit)).toBe(true);
});

function openLayerMenu(dock: ReturnType<typeof createDock>, number: number) {
  act(() => dock.section(number).querySelector<HTMLButtonElement>('.layer-section-menu')!.click());
  return layerMenu()!;
}

function layerMenu() {
  return document.querySelector<HTMLElement>('[data-slot="layer-popover"][data-open]');
}

function menuButton(label: string) {
  return [...layerMenu()!.querySelectorAll<HTMLButtonElement>('button')]
    .find((button) => button.getAttribute('aria-label') === label || button.textContent?.trim() === label)!;
}

function clickMenu(label: string) {
  act(() => menuButton(label).click());
}

function confirmDelete() {
  act(() => document.querySelector<HTMLButtonElement>('[role="alertdialog"] [data-slot="alert-dialog-action"]')!.click());
}

test('Sidebar Header 的联动按钮与 Paper 和 Rail 双向同步', () => {
  const beforeMutation = vi.fn();
  const dock = createDock(createPaper(), { beforeMutation });
  dock.open();
  const link = () => dock.sidebar()!.querySelector<HTMLButtonElement>('.layer-sidebar-header button')!;
  expect(link().getAttribute('aria-label')).toBe('Link');
  expect(link().getAttribute('aria-pressed')).toBe('true');
  expect(link().querySelector('svg')!.classList.contains('lucide-link-2')).toBe(true);
  act(() => link().click());
  expect(beforeMutation).toHaveBeenCalledOnce();
  expect(dock.paper.viewLinked).toBe(false);
  expect(link().getAttribute('aria-label')).toBe('Unlink');
  expect(link().getAttribute('aria-pressed')).toBe('false');
  act(() => dock.paper.setViewLinked(true));
  expect(link().getAttribute('aria-pressed')).toBe('true');
  act(() => link().click());
  dock.open();
  expect(dock.rail()!.querySelector('[aria-label="Unlink"]')?.getAttribute('aria-pressed')).toBe('false');
});

test('每层菜单独立于激活和折叠，启用操作始终指向所属 Layer', () => {
  const beforeMutation = vi.fn();
  const dock = createDock(createPaper(), { beforeMutation });
  const [first, second, third] = dock.paper.layers.items;
  const activate = vi.spyOn(dock.paper.layers, 'activate');
  dock.open();
  const trigger = dock.section(3).querySelector<HTMLButtonElement>('.layer-section-menu')!;
  openLayerMenu(dock, 3);
  expect(layerMenu()?.getAttribute('aria-label')).toBe('图层 3 面板');
  expect(trigger.getAttribute('aria-expanded')).toBe('true');
  expect(activate).not.toHaveBeenCalled();
  expect(dock.expansion()).toEqual(['true', 'true', 'true']);
  clickMenu('Disable Layer');
  expect([first.enabled, second.enabled, third.enabled]).toEqual([true, true, false]);
  expect(dock.paper.layers.active).toBe(first);
  clickMenu('Enable Layer');
  expect(third.enabled).toBe(true);
  expect(beforeMutation).toHaveBeenCalledTimes(2);
  openLayerMenu(dock, 2);
  expect(layerMenu()?.getAttribute('aria-label')).toBe('图层 2 面板');
  clickMenu('Disable Layer');
  expect(second.enabled).toBe(false);
  expect(third.enabled).toBe(true);
});

test('非激活 Layer 上下移后，编号、菜单边界与按身份保存的折叠状态同步', () => {
  const dock = createDock();
  const [active, , target] = dock.paper.layers.items;
  dock.open();
  act(() => dock.section(3).querySelector<HTMLButtonElement>('.layer-section-toggle')!.click());
  openLayerMenu(dock, 3);
  expect(menuButton('下移一层').disabled).toBe(true);
  clickMenu('上移一层');
  expect(dock.paper.layers.items[1]).toBe(target);
  expect(dock.paper.layers.active).toBe(active);
  expect(layerMenu()?.getAttribute('aria-label')).toBe('图层 2 面板');
  expect(dock.expansion()).toEqual(['true', 'false', 'true']);
  clickMenu('上移一层');
  expect(menuButton('上移一层').disabled).toBe(true);
  expect(dock.sections().map((entry) => entry.dataset.layerId)).toEqual(['layer-3', 'layer-1', 'layer-2']);
  expect(dock.sections().map((entry) => entry.getAttribute('aria-label'))).toEqual(['图层 1', '图层 2', '图层 3']);
  clickMenu('下移一层');
  expect(dock.expansion()).toEqual(['true', 'false', 'true']);
});

test('删除非激活 Layer 先确认，取消不修改，激活层变化不改变确认目标', () => {
  const beforeMutation = vi.fn();
  const dock = createDock(createPaper(), { beforeMutation });
  const [first, second, third] = dock.paper.layers.items;
  dock.open();
  openLayerMenu(dock, 3);
  clickMenu('Delete Layer 3');
  expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain('删除图层 3？');
  expect(beforeMutation).not.toHaveBeenCalled();
  act(() => document.querySelector<HTMLButtonElement>('[data-slot="alert-dialog-cancel"]')!.click());
  expect(dock.paper.layers.items).toHaveLength(3);
  expect(layerMenu()).not.toBeNull();
  clickMenu('Delete Layer 3');
  act(() => dock.paper.layers.activate(second));
  confirmDelete();
  expect(dock.paper.layers.items).toEqual([first, second]);
  expect(dock.paper.layers.active).toBe(second);
  expect(beforeMutation).toHaveBeenCalledOnce();
  expect(layerMenu()).toBeNull();
  expect(dock.sections()).toHaveLength(2);
  expect(dock.paper.layers.items).not.toContain(third);
});

test('删除激活层使用 SDK 的后继层；最后一层禁止删除和移动', () => {
  const dock = createDock(createPaper(2));
  dock.open();
  openLayerMenu(dock, 1);
  clickMenu('Delete Layer 1');
  confirmDelete();
  expect(dock.paper.layers.active.id).toBe('layer-2');
  expect(dock.section(1).dataset.active).toBe('true');
  openLayerMenu(dock, 1);
  expect(menuButton('Delete Layer 1').disabled).toBe(true);
  expect(menuButton('上移一层').disabled).toBe(true);
  expect(menuButton('下移一层').disabled).toBe(true);
});

test('Add 位于统一滚动列表末尾，新增并激活且滚动到新条目，保留已有折叠状态', () => {
  const beforeMutation = vi.fn();
  const dock = createDock(createPaper(20), { beforeMutation });
  dock.open();
  dock.globalAction('全部折叠');
  const content = dock.sidebar()!.querySelector<HTMLElement>('.layer-sidebar-content')!;
  const add = dock.sidebar()!.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!;
  expect(content.lastElementChild).toBe(add);
  expect(add.previousElementSibling).toBe(dock.sections().at(-1));
  expect(content.scrollHeight).toBeGreaterThan(content.clientHeight);
  act(() => add.click());
  expect(beforeMutation).toHaveBeenCalledOnce();
  expect(dock.paper.layers.active.id).toBe('layer-21');
  expect(dock.expansion()).toEqual([...Array(20).fill('false'), 'true']);
  const header = dock.section(21).querySelector<HTMLElement>('.layer-section-header')!;
  expect(content.scrollTop).toBeGreaterThan(0);
  expect(header.getBoundingClientRect().top).toBeGreaterThanOrEqual(content.getBoundingClientRect().top);
  expect(header.getBoundingClientRect().bottom).toBeLessThanOrEqual(content.getBoundingClientRect().bottom);
  expect(content.lastElementChild).toBe(add);
});

test('复制非激活层等待完成并阻止重复与冲突操作，成功后副本激活且旧折叠状态保留', async () => {
  const beforeMutation = vi.fn();
  const dock = createDock(createPaper(), { beforeMutation });
  const source = dock.paper.layers.items[2];
  const original = dock.paper.layers.duplicate.bind(dock.paper.layers);
  let finish!: () => void;
  const duplicate = vi.spyOn(dock.paper.layers, 'duplicate').mockImplementation(async (layer) => {
    await new Promise<void>((resolve) => { finish = resolve; });
    return original(layer);
  });
  dock.open();
  act(() => dock.section(1).querySelector<HTMLButtonElement>('.layer-section-toggle')!.click());
  openLayerMenu(dock, 3);
  const duplicateButton = menuButton('Duplicate Layer');
  act(() => { duplicateButton.click(); duplicateButton.click(); });
  expect(duplicate).toHaveBeenCalledExactlyOnceWith(source);
  expect(beforeMutation).toHaveBeenCalledOnce();
  expect(duplicateButton.textContent).toBe('Duplicating…');
  expect([...layerMenu()!.querySelectorAll<HTMLButtonElement>('button')].every((button) => button.disabled)).toBe(true);
  expect(dock.sidebar()!.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!.disabled).toBe(true);
  act(() => dock.section(2).querySelector<HTMLButtonElement>('.layer-section-activate')!.click());
  expect(dock.paper.layers.active.id).toBe('layer-1');
  await act(async () => finish());
  expect(dock.paper.layers.active.id).toBe('layer-4');
  expect(layerMenu()).toBeNull();
  expect(dock.expansion()).toEqual(['false', 'true', 'true', 'true']);
});

test('复制 pending 跨 Sidebar/Rail 切换仍保护同一个 Paper', async () => {
  const dock = createDock();
  let finish!: () => void;
  vi.spyOn(dock.paper.layers, 'duplicate').mockImplementation(async () => {
    await new Promise<void>((resolve) => { finish = resolve; });
    throw new Error('Copy failed');
  });
  dock.open();
  openLayerMenu(dock, 2);
  clickMenu('Duplicate Layer');
  dock.open();
  expect(dock.rail()!.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!.disabled).toBe(true);
  await act(async () => finish());
  expect(dock.rail()!.textContent).toContain('Copy failed');
  expect(dock.rail()!.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!.disabled).toBe(false);
});

test.each(['enabled', 'move', 'remove', 'duplicate', 'add'] as const)('操作失败反馈：%s', async (operation) => {
  const dock = createDock();
  dock.open();
  const failure = new Error(`${operation} failed`);
  const fail = () => { throw failure; };
  if (operation === 'add') {
    vi.spyOn(dock.paper.layers, 'add').mockImplementation(fail);
    act(() => dock.sidebar()!.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!.click());
    expect(dock.sidebar()!.querySelector('[role="alert"]')?.textContent).toBe(failure.message);
  } else {
    openLayerMenu(dock, 2);
    if (operation === 'enabled') {
      vi.spyOn(dock.paper.layers.items[1], 'setEnabled').mockImplementation(fail);
      clickMenu('Disable Layer');
    } else if (operation === 'move') {
      vi.spyOn(dock.paper.layers, 'move').mockImplementation(fail);
      clickMenu('上移一层');
    } else if (operation === 'remove') {
      vi.spyOn(dock.paper.layers, 'remove').mockImplementation(fail);
      clickMenu('Delete Layer 2');
      confirmDelete();
    } else {
      vi.spyOn(dock.paper.layers, 'duplicate').mockRejectedValue(failure);
      await act(async () => menuButton('Duplicate Layer').click());
    }
    expect(layerMenu()?.querySelector('[role="alert"]')?.textContent).toBe(failure.message);
  }
  expect(dock.paper.layers.items).toHaveLength(3);
  expect(dock.paper.layers.active.id).toBe('layer-1');
});

test('目标被删除或被同 ID 新对象替换后，旧菜单和确认失效', () => {
  const dock = createDock();
  dock.open();
  openLayerMenu(dock, 3);
  clickMenu('Delete Layer 3');
  const remove = vi.spyOn(dock.paper.layers, 'remove');
  act(() => dock.paper.replaceLayers(['layer-1', 'layer-2', 'layer-3']));
  expect(document.querySelector('[role="alertdialog"][data-open]')).toBeNull();
  expect(layerMenu()).toBeNull();
  expect(remove).not.toHaveBeenCalled();
  openLayerMenu(dock, 2);
  act(() => dock.paper.layers.remove(dock.paper.layers.items[1]));
  expect(layerMenu()).toBeNull();
});

test('复制期间切换 Paper：旧完成结果不影响新 Paper 菜单和 pending', async () => {
  const dock = createDock();
  let fail!: (error: Error) => void;
  vi.spyOn(dock.paper.layers, 'duplicate').mockImplementation(() => new Promise((_, reject) => { fail = reject; }));
  dock.open();
  openLayerMenu(dock, 2);
  clickMenu('Duplicate Layer');
  dock.rerender(createPaper());
  dock.open();
  openLayerMenu(dock, 3);
  await act(async () => fail(new Error('stale copy failed')));
  expect(layerMenu()?.getAttribute('aria-label')).toBe('图层 3 面板');
  expect(layerMenu()?.querySelector('[role="alert"]')).toBeNull();
  expect(menuButton('Duplicate Layer').disabled).toBe(false);
  expect(dock.paper.layers.items).toHaveLength(3);
});

test('操作前收尾若移除目标，后续动作不访问失效 Layer', () => {
  const paper = createPaper();
  const target = paper.layers.items[2];
  const toggle = vi.spyOn(target, 'setEnabled');
  const dock = createDock(paper, { beforeMutation: () => paper.layers.remove(target) });
  dock.open();
  openLayerMenu(dock, 3);
  clickMenu('Disable Layer');
  expect(toggle).not.toHaveBeenCalled();
  expect(layerMenu()).toBeNull();
});

test.each([320, 360])('%ipx 视口菜单定位与独立点击区域可用，弹窗和关闭操作不传入 Canvas', async (width) => {
  await page.viewport(width, 800);
  const dock = createDock(createPaper(2));
  dock.open();
  const received = vi.fn();
  dock.canvas.addEventListener('pointerdown', received);
  const section = dock.section(2);
  for (const button of section.querySelectorAll<HTMLButtonElement>('.layer-section-header button')) {
    const rect = button.getBoundingClientRect();
    expect(rect.width).toBeGreaterThanOrEqual(32);
    expect(rect.height).toBeGreaterThanOrEqual(32);
    expect(rect.left).toBeGreaterThanOrEqual(0);
    expect(rect.right).toBeLessThanOrEqual(width);
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    expect(hit === button || button.contains(hit)).toBe(true);
  }
  const trigger = section.querySelector<HTMLButtonElement>('.layer-section-menu')!;
  await page.getByRole('button', { name: '图层 2 菜单', exact: true }).click();
  await vi.waitFor(() => {
    const rect = layerMenu()!.getBoundingClientRect();
    expect(rect.width).toBeGreaterThan(100);
    expect(rect.left).toBeGreaterThanOrEqual(0);
    expect(rect.right).toBeLessThanOrEqual(width);
    expect(rect.top).toBeGreaterThanOrEqual(0);
    expect(rect.bottom).toBeLessThanOrEqual(800);
    const button = menuButton('Delete Layer 2');
    const buttonRect = button.getBoundingClientRect();
    expect(button.contains(document.elementFromPoint(buttonRect.left + buttonRect.width / 2, buttonRect.top + buttonRect.height / 2))).toBe(true);
  });
  await page.getByRole('button', { name: 'Delete Layer 2', exact: true }).click();
  const dialog = document.querySelector<HTMLElement>('[role="alertdialog"]')!;
  await vi.waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
  pressKey(document.activeElement!, 'Escape');
  await vi.waitFor(() => expect(document.activeElement).toBe(trigger));
  expect(dock.sidebar()).not.toBeNull();
  expect(layerMenu()).not.toBeNull();
  pressKey(layerMenu()!, 'Escape');
  expect(layerMenu()).toBeNull();
  expect(dock.sidebar()).not.toBeNull();
  pointerDown(dock.canvas);
  expect(dock.sidebar()).toBeNull();
  expect(received).not.toHaveBeenCalled();
});
