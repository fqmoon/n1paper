// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test } from 'vitest';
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

function DockHarness({ paper, canvas }: { paper: FakePaper; canvas: HTMLCanvasElement }) {
  const [railPopoverOpen, setRailPopoverOpen] = useState(false);
  return <OverlayStackProvider><LayerDock
    canvas={canvas}
    paper={paper}
    canInteract={() => true}
    railPopoverOpen={railPopoverOpen}
    onRailPopoverOpenChange={setRailPopoverOpen}
    onBeforeLayerMutation={() => {}}
    onBeforeMaterialMutation={() => {}}
  /></OverlayStackProvider>;
}

function createDock(paper = createPaper()) {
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
    reactRoot.render(<DockHarness paper={paper} canvas={canvas} />);
  });
  const rerender = (next: FakePaper) => {
    act(() => reactRoot?.render(<DockHarness paper={next} canvas={canvas} />));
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
