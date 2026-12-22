// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type {} from '@vitest/browser-playwright';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { cdp, page, userEvent } from 'vitest/browser';
import type { ShaderParamDefinition, ShaderParamValue } from 'n1paper';

import '../style.css';

import { OverlayStackProvider } from '../components/overlay/OverlayStack';
import type { LayerStripLayer, LayerStripPaper } from '../toolbar/contracts';

import { initLocale, t } from '@/i18n/i18n';
import { settleFeedback } from '@/test-support/input-feedback.helpers';
import { WorkspaceLayout } from '@/sidebar/workspace-layout';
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
  acceptStrokes: boolean;
  getShaderMetadata(): { readonly acceptStrokes: boolean };
  getParameterDefinitions(): readonly ShaderParamDefinition[];
  getParameterValues(): Readonly<Record<string, ShaderParamValue>>;
  setParameter(name: string, value: ShaderParamValue): void;
}

interface FakeLayer extends LayerStripLayer {
  material: FakeMaterial;
  /** Mirrors a committed Shader source that does or does not use this Layer's strokes. */
  setAcceptsStrokes(acceptStrokes: boolean): void;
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
      acceptStrokes: true,
      getShaderMetadata: () => ({ acceptStrokes: material.acceptStrokes }),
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
      clear: vi.fn(() => false),
      getBrushMaterial() {
        if (!alive) throw new Error('Layer is no longer available');
        return material;
      },
      material,
      setAcceptsStrokes(acceptStrokes) {
        if (!alive) throw new Error('Layer is no longer available');
        material.acceptStrokes = acceptStrokes;
        emit('contentchange');
      },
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
      add(index = layers.length) {
        if (!Number.isInteger(index) || index < 0 || index > layers.length) throw new RangeError('Invalid layer index');
        const layer = makeLayer(`layer-${nextId++}`);
        layers.splice(index, 0, layer);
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
  onLayerError?: (message: string) => void;
  onViewLinkedChange?: (linked: boolean) => void;
  onEditShader?: (layer: LayerStripLayer) => void;
  onOpenTemplateLibrary?: (layer: LayerStripLayer) => void;
}

function DockHarness({ paper, canvas, beforeMutation, canInteract = () => true, onLayerError, onViewLinkedChange, onEditShader, onOpenTemplateLibrary }: { paper: FakePaper; canvas: HTMLCanvasElement } & DockOptions) {
  return <OverlayStackProvider><WorkspaceLayout root={null} initialPaperOpen={false}><LayerDock
    canvas={canvas}
    paper={paper}
    canInteract={canInteract}
    onBeforeLayerMutation={beforeMutation ?? (() => {})}
    onBeforeMaterialMutation={() => {}}
    onLayerError={onLayerError}
    onViewLinkedChange={onViewLinkedChange}
    onEditShader={onEditShader}
    onOpenTemplateLibrary={onOpenTemplateLibrary}
  /></WorkspaceLayout></OverlayStackProvider>;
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
  const section = (number: number) => sections()[number - 1];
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

async function settleLayerPanels(dock: ReturnType<typeof createDock>) {
  await vi.waitFor(() => {
    for (const section of dock.sections()) {
      const panel = section.querySelector<HTMLElement>('.layer-section-panel');
      const expanded = section.querySelector('.layer-section-toggle')!.getAttribute('aria-expanded') === 'true';
      if (!expanded) {
        expect(panel).toBeNull();
        continue;
      }
      expect(panel).not.toBeNull();
      const body = panel!.querySelector<HTMLElement>('.layer-section-body')!;
      expect(panel!.getBoundingClientRect().height).toBeCloseTo(body.getBoundingClientRect().height, 0);
      expect(panel!.getAnimations()).toHaveLength(0);
    }
  });
}

function expectLayerHeaderVisible(dock: ReturnType<typeof createDock>, number: number) {
  const content = dock.sidebar()!.querySelector<HTMLElement>('.layer-sidebar-content')!;
  const header = dock.section(number).querySelector<HTMLElement>('.layer-section-header')!;
  expect(header.getBoundingClientRect().top).toBeGreaterThanOrEqual(content.getBoundingClientRect().top);
  expect(header.getBoundingClientRect().bottom).toBeLessThanOrEqual(content.getBoundingClientRect().bottom);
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
  expect(dock.toggle().querySelector('svg')?.getAttribute('class')).toContain('grip-vertical');

  // Changing the toggle width must not resize the Rail or shift its right edge.
  expect(toggleRect.width).toBe(24);
  dock.toggle().style.width = '32px';
  const widerToggleRailRect = dock.rail()!.getBoundingClientRect();
  expect(widerToggleRailRect.width).toBeCloseTo(railRect.width, 0);
  expect(widerToggleRailRect.right).toBeCloseTo(railRect.right, 0);
  dock.toggle().style.removeProperty('width');

  // The Tab is a sibling of the presented body, so it can keep its identity
  // while Rail and Sidebar swap, and its hidden tail does not take hits.
  const dockRoot = dock.host.querySelector<HTMLElement>('.layer-dock')!;
  const dockBody = dockRoot.querySelector<HTMLElement>('.layer-dock-body')!;
  expect(dockRoot.firstElementChild).toBe(dock.toggle());
  expect(dockBody.contains(dock.toggle())).toBe(false);
  const toggleCenter = dock.toggle().getBoundingClientRect();
  expect(document.elementFromPoint(
    toggleCenter.left + toggleCenter.width / 2,
    toggleCenter.top + toggleCenter.height / 2,
  )).toBe(dock.toggle());
  const tailBand = document.elementFromPoint(railRect.left + 2, toggleCenter.top + toggleCenter.height / 2);
  expect(dock.toggle().contains(tailBand)).toBe(false);
  expect(dock.rail()!.contains(tailBand)).toBe(true);
});

test('打开后隐藏 Rail：Sidebar 全高覆盖 Canvas，开关贴在 Sidebar 左侧', async () => {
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
  expect(dock.toggle().querySelector('svg')?.getAttribute('class')).toContain('grip-vertical');
  expect(sidebar.querySelector('h2')?.textContent).toBe('图层');
  await settleFeedback(dock.toggle().querySelector<HTMLElement>('[data-slot="button-indicator"]')!);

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

test.each([3, 4])('侧键 %s 关闭图层侧栏时保留 mouse 事件，不传入绘制输入', (button) => {
  const dock = createDock(createPaper(2));
  dock.open();
  const canvasInputListener = vi.fn();
  dock.canvas.addEventListener('pointerdown', canvasInputListener);
  const event = new PointerEvent('pointerdown', { pointerType: 'mouse', button, bubbles: true, cancelable: true });
  act(() => dock.canvas.dispatchEvent(event));

  expect(dock.sidebar()).toBeNull();
  expect(dock.rail()).not.toBeNull();
  expect(canvasInputListener).not.toHaveBeenCalled();
  expect(event.defaultPrevented).toBe(false);
});

test('Escape 关闭 Sidebar', () => {
  const dock = createDock(createPaper(2));
  dock.open();
  expect(pressKey(document, 'Escape').defaultPrevented).toBe(true);
  expect(dock.sidebar()).toBeNull();
  expect(dock.rail()).not.toBeNull();
});

test('Section 可单独折叠，全局按钮在全部折叠时展开，否则折叠', async () => {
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
  expect(dock.sections().map((section) => section.getAttribute('aria-label'))).toEqual(['图层 0', '图层 1', '图层 2']);
  expect(dock.expansion()).toEqual(['true', 'true', 'true']);
  expectGlobalAction('全部折叠', 'chevrons-down-up');

  act(() => dock.section(2).querySelector<HTMLButtonElement>('[aria-label="折叠图层 1"]')!.click());
  expect(dock.expansion()).toEqual(['true', 'false', 'true']);
  expect(dock.section(2).querySelector('.layer-section-toggle')!.hasAttribute('aria-controls')).toBe(false);
  await settleLayerPanels(dock);
  expect(dock.section(2).querySelector('.layer-section-body')).toBeNull();
  expect(dock.section(1).querySelector('.layer-section-body')).not.toBeNull();
  expectGlobalAction('全部折叠', 'chevrons-down-up');

  act(() => dock.section(2).querySelector<HTMLButtonElement>('[aria-label="展开图层 1"]')!.click());
  expect(dock.expansion()).toEqual(['true', 'true', 'true']);
  const controls = dock.section(2).querySelector('.layer-section-toggle')!.getAttribute('aria-controls')!;
  expect(document.getElementById(controls)).toBe(dock.section(2).querySelector('.layer-section-panel'));

  dock.globalAction('全部折叠');
  expect(dock.expansion()).toEqual(['false', 'false', 'false']);
  await settleLayerPanels(dock);
  expect(dock.sections().every((section) => section.querySelector('.layer-section-body') === null)).toBe(true);
  expectGlobalAction('全部展开', 'chevrons-up-down');

  act(() => dock.section(2).querySelector<HTMLButtonElement>('[aria-label="展开图层 1"]')!.click());
  expect(dock.expansion()).toEqual(['false', 'true', 'false']);
  expectGlobalAction('全部折叠', 'chevrons-down-up');

  dock.globalAction('全部折叠');
  expect(dock.expansion()).toEqual(['false', 'false', 'false']);
  expectGlobalAction('全部展开', 'chevrons-up-down');

  dock.globalAction('全部展开');
  expect(dock.expansion()).toEqual(['true', 'true', 'true']);
  expectGlobalAction('全部折叠', 'chevrons-down-up');
});

test('初次打开侧栏不播放内容展开动画，折叠中保持挂载并支持反向展开', async () => {
  const dock = createDock(createPaper(2));
  dock.open();
  const section = dock.section(2);
  const panel = section.querySelector<HTMLElement>('.layer-section-panel')!;
  const toggle = section.querySelector<HTMLButtonElement>('.layer-section-toggle')!;
  const chevron = toggle.querySelector('svg')!;
  expect(new DOMMatrix(getComputedStyle(chevron).transform).b).toBeCloseTo(1, 2);
  expect(panel.getAnimations()).toHaveLength(0);
  const expandedHeight = panel.getBoundingClientRect().height;
  const slider = section.querySelector<HTMLElement>('[role="slider"][aria-label="opacity"]')!;
  slider.focus();
  act(() => toggle.click());
  expect(section.querySelector('.layer-section-panel')).toBe(panel);
  expect(panel.inert).toBe(true);
  expect(panel.getAttribute('aria-hidden')).toBe('true');
  expect(document.activeElement).toBe(toggle);
  await vi.waitFor(() => expect(panel.getAnimations().length).toBeGreaterThan(0));
  const transition = panel.getAnimations()[0];
  transition.pause();
  transition.currentTime = Number(transition.effect!.getTiming().duration) / 2;
  const halfwayHeight = panel.getBoundingClientRect().height;
  expect(halfwayHeight).toBeGreaterThan(0);
  expect(halfwayHeight).toBeLessThan(expandedHeight);
  const rail = section.querySelector<HTMLElement>('.layer-section-rail')!;
  expect(rail.getBoundingClientRect().height).toBeCloseTo(section.getBoundingClientRect().height, 1);

  act(() => toggle.click());
  await settleLayerPanels(dock);
  expect(section.querySelector('.layer-section-panel')).toBe(panel);
  expect(panel.inert).toBe(false);
  expect(panel.getBoundingClientRect().height).toBeCloseTo(expandedHeight, 0);
  expect(dock.paper.layers.active.id).toBe('layer-1');
  act(() => toggle.click());
  await settleLayerPanels(dock);
  expect(section.querySelector('.layer-section-panel')).toBeNull();
  expect(rail.getBoundingClientRect().height).toBeCloseTo(section.getBoundingClientRect().height, 1);
  await vi.waitFor(() => expect(new DOMMatrix(getComputedStyle(chevron).transform).b).toBeCloseTo(0, 2));
});

test('接着展开另一条目后，旧动画完成不会抢回定位', async () => {
  const dock = createDock(createPaper(20));
  dock.open();
  dock.globalAction('全部折叠');
  await settleLayerPanels(dock);
  const content = dock.sidebar()!.querySelector<HTMLElement>('.layer-sidebar-content')!;
  content.scrollTop = content.scrollHeight;
  act(() => dock.section(20).querySelector<HTMLButtonElement>('.layer-section-toggle')!.click());
  const oldPanel = dock.section(20).querySelector<HTMLElement>('.layer-section-panel')!;
  await vi.waitFor(() => expect(oldPanel.getAnimations().length).toBeGreaterThan(0));
  const oldTransition = oldPanel.getAnimations()[0];
  oldTransition.pause();
  oldTransition.currentTime = Number(oldTransition.effect!.getTiming().duration) / 2;
  act(() => dock.section(18).querySelector<HTMLButtonElement>('.layer-section-toggle')!.click());
  const current = dock.section(18);
  await vi.waitFor(() => {
    const panel = current.querySelector<HTMLElement>('.layer-section-panel')!;
    expect(panel.getBoundingClientRect().height).toBeCloseTo(panel.firstElementChild!.getBoundingClientRect().height, 0);
    expect(panel.getAnimations()).toHaveLength(0);
  });
  const scrollBy = vi.spyOn(content, 'scrollBy');
  await act(async () => { oldTransition.finish(); });
  await settleLayerPanels(dock);
  expect(scrollBy).not.toHaveBeenCalled();
  expect(current.getBoundingClientRect().top).toBeGreaterThanOrEqual(content.getBoundingClientRect().top);
  expect(current.getBoundingClientRect().bottom).toBeLessThanOrEqual(content.getBoundingClientRect().bottom);
});

test('用户主动滚动后，展开动画结束不再拉回条目', async () => {
  const dock = createDock(createPaper(20));
  dock.open();
  dock.globalAction('全部折叠');
  await settleLayerPanels(dock);
  act(() => dock.section(20).querySelector<HTMLButtonElement>('.layer-section-toggle')!.click());
  const panel = dock.section(20).querySelector<HTMLElement>('.layer-section-panel')!;
  await vi.waitFor(() => expect(panel.getAnimations().length).toBeGreaterThan(0));
  const transition = panel.getAnimations()[0];
  transition.pause();
  transition.currentTime = Number(transition.effect!.getTiming().duration) / 2;
  const content = dock.sidebar()!.querySelector<HTMLElement>('.layer-sidebar-content')!;
  content.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: -100 }));
  content.scrollTop = 0;
  const scrollBy = vi.spyOn(content, 'scrollBy');
  await act(async () => { transition.finish(); });
  await settleLayerPanels(dock);
  expect(scrollBy).not.toHaveBeenCalled();
  expect(content.scrollTop).toBe(0);
});

test('全部折叠和展开播放动画但不发起自动定位', async () => {
  const dock = createDock(createPaper(20));
  dock.open();
  const content = dock.sidebar()!.querySelector<HTMLElement>('.layer-sidebar-content')!;
  const scrollBy = vi.spyOn(content, 'scrollBy');
  dock.globalAction('全部折叠');
  expect(dock.sections().every((section) => section.querySelector<HTMLElement>('.layer-section-panel')?.inert)).toBe(true);
  await settleLayerPanels(dock);
  dock.globalAction('全部展开');
  await settleLayerPanels(dock);
  expect(scrollBy).not.toHaveBeenCalled();
  expect(dock.expansion()).toEqual(Array(20).fill('true'));
});

test('减少动态效果时直接切换内容，展开定位仍然有效', async () => {
  await act(async () => {
    await cdp().send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  });
  try {
    expect(window.matchMedia('(prefers-reduced-motion: reduce)').matches).toBe(true);
    const dock = createDock(createPaper(20));
    dock.open();
    const panel = dock.section(20).querySelector<HTMLElement>('.layer-section-panel')!;
    expect(getComputedStyle(panel).transitionDuration).toBe('0s');
    expect(getComputedStyle(dock.section(20).querySelector('.layer-section-toggle svg')!).transitionDuration).toBe('0s');
    dock.globalAction('全部折叠');
    await settleLayerPanels(dock);
    const content = dock.sidebar()!.querySelector<HTMLElement>('.layer-sidebar-content')!;
    content.scrollTop = content.scrollHeight;
    act(() => dock.section(20).querySelector<HTMLButtonElement>('.layer-section-toggle')!.click());
    await settleLayerPanels(dock);
    const section = dock.section(20);
    expect(section.querySelector<HTMLElement>('.layer-section-panel')!.getAnimations()).toHaveLength(0);
    expect(section.getBoundingClientRect().top).toBeGreaterThanOrEqual(content.getBoundingClientRect().top);
    expect(section.getBoundingClientRect().bottom).toBeLessThanOrEqual(content.getBoundingClientRect().bottom);
  } finally {
    await act(async () => {
      await cdp().send('Emulation.setEmulatedMedia', { features: [] });
    });
  }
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

test('切换激活层不改变其他 Layer 的展开状态', async () => {
  const dock = createDock(createPaper(3));
  dock.open();
  act(() => dock.section(3).querySelector<HTMLButtonElement>('[aria-label="折叠图层 2"]')!.click());

  act(() => dock.section(2).querySelector<HTMLButtonElement>('.layer-section-activate')!.click());

  expect(dock.paper.layers.active).toBe(dock.paper.layers.items[1]);
  expect(dock.section(2).getAttribute('data-active')).toBe('true');
  expect(dock.section(1).getAttribute('data-active')).toBe('false');
  await settleLayerPanels(dock);
  expect(dock.section(3).querySelector('.layer-section-body')).toBeNull();
  expect(dock.section(1).querySelector('.layer-section-body')).not.toBeNull();
});

test.each([320, 360, 1280])('%ipx 下静态指示轨道占 12px 且指示条居中，卡片和控件不溢出', async (width) => {
  await page.viewport(width, 896);
  const dock = createDock(createPaper(2));
  dock.open();
  const content = dock.sidebar()!.querySelector<HTMLElement>('.layer-sidebar-content')!;
  // The Sidebar retains its original width, including the existing narrow-screen cap.
  expect(dock.sidebar()!.clientWidth).toBe(Math.min(280, width - 48));
  const cardStyle = getComputedStyle(dock.section(1).querySelector('.layer-section-card')!);
  expect(cardStyle.borderColor).toBe(getComputedStyle(dock.section(2).querySelector('.layer-section-card')!).borderColor);
  expect(cardStyle.boxShadow).toBe('none');
  expect(getComputedStyle(dock.section(1), '::after').content).toBe('none');

  const expectRailGeometry = (section: HTMLElement) => {
    const bounds = section.getBoundingClientRect();
    const rail = section.querySelector<HTMLElement>('.layer-section-rail')!;
    const track = rail.getBoundingClientRect();
    const card = section.querySelector<HTMLElement>('.layer-section-card')!;
    const indicator = rail.querySelector<HTMLElement>('.layer-section-indicator')!;
    const line = indicator.getBoundingClientRect();
    expect(rail.tagName).toBe('SPAN');
    expect(rail.getAttribute('aria-hidden')).toBe('true');
    expect(rail.hasAttribute('tabindex')).toBe(false);
    expect(rail.querySelector('button')).toBeNull();
    expect(rail.getAttribute('data-slot')).toBeNull();
    expect(track.width).toBe(12);
    expect(track.left).toBe(content.getBoundingClientRect().left);
    expect(track.top).toBe(bounds.top);
    expect(track.bottom).toBe(bounds.bottom);
    expect(card.getBoundingClientRect().left).toBe(track.right);
    expect(line.left - track.left).toBeCloseTo(track.right - line.right, 1);
    expect(line.width).toBe(section.dataset.active === 'true' ? 5 : 3);
    expect(line.height).toBeGreaterThan(0);
    expect(getComputedStyle(rail).pointerEvents).toBe('none');
    expect(getComputedStyle(indicator).pointerEvents).toBe('none');
    expect(section.querySelector('.layer-section-current')).toBeNull();
    // The static gutter never receives hit testing at any height or coarse-pointer extension.
    section.scrollIntoView({ block: 'nearest' });
    const visibleTrack = rail.getBoundingClientRect();
    for (const x of [1, visibleTrack.width / 2, visibleTrack.width - 1]) {
      for (const y of [1, visibleTrack.height / 2, visibleTrack.height - 1]) {
        const hit = document.elementFromPoint(visibleTrack.left + x, visibleTrack.top + y);
        expect(hit === rail || rail.contains(hit)).toBe(false);
      }
    }
    for (const element of [section, card, ...card.querySelectorAll<HTMLElement>('.layer-section-header, .layer-section-activate, .layer-section-body, .layer-section-shader-header, [role="slider"]')]) {
      expect(element.scrollWidth).toBeLessThanOrEqual(element.clientWidth);
      expect(element.getBoundingClientRect().right).toBeLessThanOrEqual(content.getBoundingClientRect().right);
    }
  };

  dock.sections().forEach(expectRailGeometry);
  const expandedHeight = dock.section(2).getBoundingClientRect().height;
  act(() => dock.section(2).querySelector<HTMLButtonElement>('.layer-section-toggle')!.click());
  await settleLayerPanels(dock);
  expect(dock.section(2).getBoundingClientRect().height).toBeLessThan(expandedHeight);
  dock.sections().forEach(expectRailGeometry);
  expect(dock.section(2).getBoundingClientRect().top - dock.section(1).getBoundingClientRect().bottom).toBe(8);
  expect(content.scrollWidth).toBe(content.clientWidth);
});

test('激活轨道为静态指示：不可点击或聚焦，激活与非激活指示条颜色不同', () => {
  const dock = createDock(createPaper(2));
  dock.open();
  const rail = dock.section(2).querySelector<HTMLElement>('.layer-section-rail')!;
  const indicator = rail.querySelector<HTMLElement>('.layer-section-indicator')!;
  const activeIndicator = dock.section(1).querySelector<HTMLElement>('.layer-section-indicator')!;
  const activate = vi.spyOn(dock.paper.layers, 'activate');
  expect(getComputedStyle(activeIndicator).backgroundColor).toBe('rgb(111, 127, 199)');
  expect(getComputedStyle(indicator).backgroundColor).toBe('rgba(34, 40, 51, 0.12)');
  const before = indicator.getBoundingClientRect().toJSON();
  rail.focus();
  expect(document.activeElement).not.toBe(rail);
  pointerDown(rail);
  act(() => rail.click());
  expect(activate).not.toHaveBeenCalled();
  expect(dock.paper.layers.active.id).toBe('layer-1');
  expect(dock.expansion()).toEqual(['true', 'true']);
  expect(indicator.getBoundingClientRect().toJSON()).toEqual(before);
  expect(getComputedStyle(indicator).backgroundColor).toBe('rgba(34, 40, 51, 0.12)');
});

test('点击行主体激活 Layer；独立 Chevron 只折叠，Eye 保持独立', async () => {
  const beforeMutation = vi.fn();
  const dock = createDock(createPaper(2), { beforeMutation });
  dock.open();
  const target = dock.paper.layers.items[1];
  const activate = vi.spyOn(dock.paper.layers, 'activate');
  const second = dock.section(2);
  const activationElement = second.querySelector<HTMLButtonElement>('.layer-section-activate')!;
  const activationBounds = activationElement.getBoundingClientRect();
  const labelBounds = activationElement.querySelector('.layer-section-label')!.getBoundingClientRect();
  const labelX = labelBounds.left - activationBounds.left + 2;
  for (const x of [2, labelX, activationBounds.width / 2, activationBounds.width - 3]) {
    act(() => dock.paper.layers.activate(dock.paper.layers.items[0]));
    activate.mockClear();
    beforeMutation.mockClear();
    await act(async () => { await page.elementLocator(activationElement).click({ position: { x, y: activationBounds.height / 2 } }); });
    expect(activate).toHaveBeenCalledExactlyOnceWith(target);
    expect(beforeMutation).toHaveBeenCalledOnce();
    expect(dock.expansion()).toEqual(['true', 'true']);
    expect(target.enabled).toBe(true);
    activate.mockClear();
    beforeMutation.mockClear();
    await act(async () => { await page.elementLocator(activationElement).click({ position: { x, y: activationBounds.height / 2 } }); });
    expect(activate).not.toHaveBeenCalled();
    expect(beforeMutation).not.toHaveBeenCalled();
  }

  const toggle = second.querySelector<HTMLButtonElement>('.layer-section-toggle')!;
  expect(toggle.querySelector('.layer-section-label')).toBeNull();
  expect(second.querySelector('.layer-section-activate .layer-section-label')).not.toBeNull();
  act(() => dock.paper.layers.activate(dock.paper.layers.items[0]));
  activate.mockClear();
  beforeMutation.mockClear();
  const toggleBounds = toggle.getBoundingClientRect();
  for (const x of [2, toggleBounds.width / 2, toggleBounds.width - 3]) {
    const expanded = toggle.getAttribute('aria-expanded') === 'true';
    await act(async () => { await page.elementLocator(toggle).click({ position: { x, y: toggleBounds.height / 2 } }); });
    await settleLayerPanels(dock);
    expect(toggle.getAttribute('aria-expanded')).toBe(String(!expanded));
    expect(dock.paper.layers.active.id).toBe('layer-1');
    expect(target.enabled).toBe(true);
  }
  expect(activate).not.toHaveBeenCalled();
  expect(beforeMutation).not.toHaveBeenCalled();

  const expansionBeforeEye = dock.expansion();
  act(() => second.querySelector<HTMLButtonElement>('.layer-section-eye')!.click());
  expect(target.enabled).toBe(false);
  expect(dock.paper.layers.active.id).toBe('layer-1');
  expect(dock.expansion()).toEqual(expansionBeforeEye);
});

test('折叠箭头、激活主体和 Eye 具有独立的键盘操作和焦点顺序', async () => {
  const beforeMutation = vi.fn();
  const dock = createDock(createPaper(2), { beforeMutation });
  dock.open();
  dock.globalAction('全部折叠');
  await settleLayerPanels(dock);
  const toggle = dock.section(2).querySelector<HTMLButtonElement>('.layer-section-toggle')!;
  const activation = dock.section(2).querySelector<HTMLButtonElement>('.layer-section-activate')!;
  const eye = dock.section(2).querySelector<HTMLButtonElement>('.layer-section-eye')!;
  const activate = vi.spyOn(dock.paper.layers, 'activate');
  dock.section(1).querySelector<HTMLButtonElement>('.layer-section-eye')!.focus();
  await userEvent.keyboard('{Tab}');
  expect(document.activeElement).toBe(toggle);
  expect(toggle.matches(':focus-visible')).toBe(true);
  expect(getComputedStyle(toggle).outlineStyle).toBe('solid');
  await userEvent.keyboard(' ');
  await settleLayerPanels(dock);
  expect(dock.expansion()).toEqual(['false', 'true']);
  expect(activate).not.toHaveBeenCalled();
  expect(beforeMutation).not.toHaveBeenCalled();
  await userEvent.keyboard('{Enter}');
  await settleLayerPanels(dock);
  expect(dock.expansion()).toEqual(['false', 'false']);
  expect(document.activeElement).toBe(toggle);

  await userEvent.keyboard('{Tab}');
  expect(document.activeElement).toBe(activation);
  await userEvent.keyboard('{Enter}');
  expect(dock.paper.layers.active.id).toBe('layer-2');
  expect(activation.getAttribute('aria-pressed')).toBe('true');
  expect(beforeMutation).toHaveBeenCalledOnce();
  await userEvent.keyboard(' ');
  expect(beforeMutation).toHaveBeenCalledOnce();

  await userEvent.keyboard('{Tab}');
  expect(document.activeElement).toBe(eye);
  await userEvent.keyboard(' ');
  expect(dock.paper.layers.items[1].enabled).toBe(false);
  expect(dock.paper.layers.active.id).toBe('layer-2');
  expect(dock.expansion()).toEqual(['false', 'false']);
  expect(beforeMutation).toHaveBeenCalledTimes(2);
});

test('真实触摸点击行主体激活图层，从行主体纵向滑动只滚动且取消点击', async () => {
  await page.viewport(360, 800);
  // Dispatch native touch input without changing the shared browser's device
  // emulation: disabling CDP touch emulation can leave hover/pointer media stale.
  const hover = matchMedia('(hover: hover)').matches;
  const finePointer = matchMedia('(pointer: fine)').matches;
  const dock = createDock(createPaper(12));
  dock.open();
  const activate = vi.spyOn(dock.paper.layers, 'activate');
  const content = dock.sidebar()!.querySelector<HTMLElement>('.layer-sidebar-content')!;
  const target = dock.section(2).querySelector<HTMLElement>('.layer-section-activate')!;
  target.scrollIntoView({ block: 'center' });
  const bounds = target.getBoundingClientRect();
  const point = { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 };
  await cdp().send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
  expect(activate).not.toHaveBeenCalled();
  await cdp().send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await vi.waitFor(() => expect(dock.paper.layers.active.id).toBe('layer-2'));
  expect(activate).toHaveBeenCalledExactlyOnceWith(dock.paper.layers.items[1]);
  expect(dock.expansion()).toEqual(Array(12).fill('true'));

  // Start the scroll on a different, inactive activation area. A completed
  // gesture must produce pointercancel and scrolling, without selecting any
  // crossed Layer.
  const inactive = dock.section(10).querySelector<HTMLElement>('.layer-section-activate')!;
  inactive.scrollIntoView({ block: 'center' });
  const rect = inactive.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  const initialScroll = content.scrollTop;
  const cancel = vi.fn();
  inactive.addEventListener('pointercancel', cancel);
  activate.mockClear();
  await act(async () => {
    await cdp().send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  });
  try {
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    for (const delta of [30, 60, 100, 140]) {
      await act(async () => {
        await cdp().send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - delta }] });
      });
    }
  } finally {
    await act(async () => {
      await cdp().send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    });
  }
  await vi.waitFor(() => expect(content.scrollTop).toBeGreaterThan(initialScroll));
  expect(cancel).toHaveBeenCalledOnce();
  expect(activate).not.toHaveBeenCalled();
  expect(dock.paper.layers.active.id).toBe('layer-2');
  expect(dock.expansion()).toEqual(Array(12).fill('true'));
  expect(matchMedia('(hover: hover)').matches).toBe(hover);
  expect(matchMedia('(pointer: fine)').matches).toBe(finePointer);
});

test('新增、复制、重排序、删除和同 ID 替换后，轨道始终指向当前 Layer 对象', async () => {
  const dock = createDock(createPaper(2));
  dock.open();
  act(() => dock.sidebar()!.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!.click());
  await act(async () => actionButton(dock, 2, '复制').click());
  const copy = dock.paper.layers.active;
  clickAction(dock, 3, '上移');
  act(() => dock.paper.layers.remove(dock.paper.layers.items[0]));
  expect(dock.section(1).dataset.layerId).toBe(copy.id);
  const expectTargets = () => {
    for (const [index, layer] of dock.paper.layers.items.entries()) {
      const section = dock.section(index + 1);
      const activateButton = section.querySelector<HTMLButtonElement>('.layer-section-activate')!;
      expect(section.dataset.layerId).toBe(layer.id);
      expect(activateButton.getAttribute('aria-label')).toBe(`激活图层 ${index}`);
      act(() => activateButton.click());
      expect(dock.paper.layers.active).toBe(layer);
      expect(dock.sections().filter((entry) => entry.querySelector('.layer-section-activate[aria-pressed="true"]'))).toEqual([section]);
    }
  };
  expectTargets();
  act(() => dock.paper.replaceLayers(dock.paper.layers.items.map((layer) => layer.id)));
  expectTargets();
});

test('交互锁定后激活入口不可用，折叠箭头仍可独立工作', () => {
  let ready = true;
  const beforeMutation = vi.fn();
  const dock = createDock(createPaper(2), { beforeMutation, canInteract: () => ready });
  dock.open();
  const activate = vi.spyOn(dock.paper.layers, 'activate');
  const activation = dock.section(2).querySelector<HTMLButtonElement>('.layer-section-activate')!;
  ready = false;
  act(() => activation.click());
  act(() => dock.section(2).querySelector<HTMLButtonElement>('.layer-section-toggle')!.click());
  expect(dock.expansion()).toEqual(['true', 'false']);
  expect(activation.disabled).toBe(true);
  expect(activate).not.toHaveBeenCalled();
  expect(beforeMutation).not.toHaveBeenCalled();
});

test('删除 Layer 后其 Section 消失，剩余 Layer 的参数仍写入正确对象', () => {
  const dock = createDock(createPaper(3));
  dock.open();
  const [first, second, removed] = dock.paper.layers.items as FakeLayer[];

  act(() => dock.paper.layers.remove(removed));

  expect(dock.sections().map((section) => section.getAttribute('aria-label'))).toEqual(['图层 0', '图层 1']);
  const slider = dock.section(1).querySelector<HTMLElement>('[role="slider"][aria-label="opacity"]')!;
  stepSlider(slider);

  expect(first.material.writes.map(([name]) => name)).toEqual(['n1_param_opacity']);
  expect(second.material.writes).toEqual([]);
  expect(removed.material.writes).toEqual([]);
});

test('切换 Paper 后回到关闭状态，折叠状态一并清空', () => {
  const dock = createDock(createPaper(2));
  dock.open();
  act(() => dock.section(2).querySelector<HTMLButtonElement>('[aria-label="折叠图层 1"]')!.click());

  dock.rerender(createPaper(2));

  expect(dock.sidebar()).toBeNull();
  expect(dock.rail()).not.toBeNull();
  dock.open();
  expect(dock.expansion()).toEqual(['true', 'true']);
});

test('Sidebar 切换后 Rail 仍为快速选择器，重复点击当前层不执行操作', () => {
  const dock = createDock(createPaper(2));
  const activate = vi.spyOn(dock.paper.layers, 'activate');
  act(() => dock.rail()!.querySelector<HTMLButtonElement>('[aria-label="图层 0"]')!.click());
  expect(activate).not.toHaveBeenCalled();
  dock.open();
  expect(dock.sidebar()).not.toBeNull();
  dock.open();
  expect(dock.rail()).not.toBeNull();
  act(() => dock.rail()!.querySelector<HTMLButtonElement>('[aria-label="图层 1"]')!.click());
  expect(activate).toHaveBeenCalledExactlyOnceWith(dock.paper.layers.items[1]);
  expect(dock.rail()!.querySelector('[aria-haspopup], [aria-expanded]')).toBeNull();
});

test('Rail 在 dock 内仍靠 Canvas 右侧垂直居中，图层过多时局部滚动', () => {
  const dock = createDock(createPaper(80));
  const rail = dock.rail()!;
  const railRect = rail.getBoundingClientRect();
  const canvasRect = dock.canvas.getBoundingClientRect();
  expect(railRect.right).toBeCloseTo(canvasRect.right, 0);
  expect(railRect.top + railRect.height / 2).toBeCloseTo(canvasRect.top + canvasRect.height / 2, 0);
  expect(railRect.height).toBeLessThanOrEqual(canvasRect.height - 164 + 1);
  const scroller = rail.querySelector<HTMLElement>('[role="radiogroup"]')!;
  expect(scroller.clientHeight).toBeLessThan(scroller.scrollHeight);
  expect(getComputedStyle(scroller).overflowY).toBe('auto');
  const add = rail.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!;
  const addTop = add.getBoundingClientRect().top;
  scroller.scrollTop = scroller.scrollHeight;
  expect(add.getBoundingClientRect().top).toBeCloseTo(addTop, 1);
});

test('Sidebar 只有一个纵向滚动容器，Add 位于其外的底部操作区', () => {
  const dock = createDock(createPaper(4));
  dock.open();
  const content = dock.sidebar()!.querySelector<HTMLElement>('.layer-sidebar-content')!;
  const footer = dock.sidebar()!.querySelector<HTMLElement>('.layer-sidebar-footer')!;
  expect(getComputedStyle(content).overflowY).toBe('auto');
  expect(getComputedStyle(content).overflowX).toBe('hidden');
  expect(content.querySelectorAll('.layer-section').length).toBe(4);
  expect(Array.from(content.children).every((child) => child.classList.contains('layer-section'))).toBe(true);
  expect(content.contains(footer)).toBe(false);
  expect(footer.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')).not.toBeNull();
  expect(getComputedStyle(footer).flexShrink).toBe('0');
});

test.each([320, 360])('%ipx 视口下 Header 控件尺寸一致且可命中，Sidebar 与开关不溢出', async (width) => {
  await page.viewport(width, 800);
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
  const link = dock.sidebar()!.querySelector<HTMLButtonElement>('.layer-sidebar-link')!;
  const collapseRect = collapseAll.getBoundingClientRect();
  const linkRect = link.getBoundingClientRect();
  expect(linkRect.width).toBe(collapseRect.width);
  expect(linkRect.height).toBe(collapseRect.height);
  expect(linkRect.width).toBeGreaterThanOrEqual(32);
  expect(linkRect.right).toBeLessThanOrEqual(collapseRect.left);
  for (const button of [link, collapseAll]) {
    const rect = button.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    expect(hit !== null && button.contains(hit)).toBe(true);
    expect(button.querySelector('svg')!.getBoundingClientRect().width).toBe(link.querySelector('svg')!.getBoundingClientRect().width);
    expect(button.querySelector('svg')!.getAttribute('stroke-width')).toBe(link.querySelector('svg')!.getAttribute('stroke-width'));
  }
});

function actionButton(dock: ReturnType<typeof createDock>, number: number, action: string) {
  return dock.section(number).querySelector<HTMLButtonElement>(`[aria-label="${action}图层 ${number - 1}"]`)!;
}

function clickAction(dock: ReturnType<typeof createDock>, number: number, action: string) {
  act(() => actionButton(dock, number, action).click());
}

function confirmDelete() {
  act(() => document.querySelector<HTMLButtonElement>('[role="alertdialog"] [data-slot="alert-dialog-action"]')!.click());
}

test('Sidebar 与 Rail 联动操作仅在成功后报告当前状态', () => {
  const beforeMutation = vi.fn();
  const onViewLinkedChange = vi.fn();
  const dock = createDock(createPaper(), { beforeMutation, onViewLinkedChange });
  dock.open();
  const link = () => dock.sidebar()!.querySelector<HTMLButtonElement>('.layer-sidebar-header button')!;
  expect(link().getAttribute('aria-label')).toBe('联动');
  expect(link().getAttribute('aria-pressed')).toBe('true');
  expect(link().querySelector('.lucide-link')).not.toBeNull();
  act(() => link().click());
  expect(beforeMutation).toHaveBeenCalledOnce();
  expect(dock.paper.viewLinked).toBe(false);
  expect(link().getAttribute('aria-label')).toBe('取消联动');
  expect(link().getAttribute('aria-pressed')).toBe('false');
  expect(link().querySelector('.lucide-unlink')).not.toBeNull();
  expect(onViewLinkedChange).toHaveBeenCalledExactlyOnceWith(false);
  act(() => dock.paper.setViewLinked(true));
  expect(link().getAttribute('aria-pressed')).toBe('true');
  expect(onViewLinkedChange).toHaveBeenCalledTimes(1);
  act(() => link().click());
  dock.open();
  expect(dock.rail()!.querySelector('[aria-label="取消联动"]')?.getAttribute('aria-pressed')).toBe('false');
  expect(onViewLinkedChange).toHaveBeenCalledTimes(2);
  expect(onViewLinkedChange).toHaveBeenLastCalledWith(false);
  act(() => dock.rail()!.querySelector<HTMLButtonElement>('[aria-label="取消联动"]')!.click());
  expect(onViewLinkedChange).toHaveBeenLastCalledWith(true);
  expect(onViewLinkedChange).toHaveBeenCalledTimes(3);
  vi.spyOn(dock.paper, 'setViewLinked').mockImplementation(() => { throw new Error('无法切换联动'); });
  act(() => dock.rail()!.querySelector<HTMLButtonElement>('[aria-label="联动"]')!.click());
  expect(onViewLinkedChange).toHaveBeenCalledTimes(3);
  expect(dock.host.querySelector('[role="alert"]')?.textContent).toBe('无法切换联动');
});

test('轨道、标题和 Eye 相互独立，折叠后卡片仅保留 Header', async () => {
  const beforeMutation = vi.fn();
  const dock = createDock(createPaper(), { beforeMutation });
  const [first, , third] = dock.paper.layers.items;
  const activate = vi.spyOn(dock.paper.layers, 'activate');
  dock.open();
  expect(dock.sidebar()!.querySelector('.layer-section-menu')).toBeNull();
  const section = dock.section(3);
  const header = section.querySelector('.layer-section-header')!;
  const card = section.querySelector('.layer-section-card')!;
  const expectHeaderCorners = (expanded: boolean) => {
    const style = getComputedStyle(header);
    const inset = header.getBoundingClientRect().left - card.getBoundingClientRect().left;
    expect(parseFloat(style.borderTopLeftRadius) + inset)
      .toBeCloseTo(parseFloat(getComputedStyle(card).borderTopLeftRadius));
    expect(style.borderBottomLeftRadius).toBe(expanded ? '0px' : style.borderTopLeftRadius);
  };
  expectHeaderCorners(true);
  expect([...header.querySelectorAll('button')].map((button) => button.className)).toEqual([
    expect.stringContaining('layer-section-toggle'),
    expect.stringContaining('layer-section-activate'),
    expect.stringContaining('layer-section-eye'),
  ]);
  expect(header.querySelector('.lucide-chevron-right')).not.toBeNull();
  act(() => dock.section(3).querySelector<HTMLButtonElement>('.layer-section-toggle')!.click());
  await settleLayerPanels(dock);
  expect(dock.section(3).querySelector('.layer-section-body')).toBeNull();
  expectHeaderCorners(false);
  expect(dock.section(3).querySelector('.lucide-chevron-right')).not.toBeNull();
  clickAction(dock, 3, '禁用');
  expect(third.enabled).toBe(false);
  expect(dock.paper.layers.active).toBe(first);
  expect(activate).not.toHaveBeenCalled();
  expect(dock.expansion()).toEqual(['true', 'true', 'false']);
  expect(dock.section(3).querySelector('.lucide-eye-off')).not.toBeNull();
  expect(dock.section(3).querySelector('.layer-section-actions')).toBeNull();
  act(() => dock.section(3).querySelector<HTMLButtonElement>('.layer-section-activate')!.click());
  expect(dock.paper.layers.active).toBe(third);
  expect(dock.expansion()).toEqual(['true', 'true', 'false']);
  act(() => dock.section(3).querySelector<HTMLButtonElement>('.layer-section-toggle')!.click());
  expect(dock.section(3).querySelector('.layer-section-body')).not.toBeNull();
  expectHeaderCorners(true);
  expect(actionButton(dock, 3, '复制').disabled).toBe(false);
  expect(actionButton(dock, 3, '删除').disabled).toBe(false);
  const slider = dock.section(3).querySelector<HTMLElement>('[role="slider"][aria-label="opacity"]')!;
  stepSlider(slider);
  expect((third as FakeLayer).material.writes).toHaveLength(1);
  clickAction(dock, 3, '启用');
  expect(third.enabled).toBe(true);
  expect(dock.expansion()).toEqual(['true', 'true', 'true']);
});

test('非激活 Layer 内联上下移后，编号、边界与按 ID 保存的折叠状态同步', () => {
  const dock = createDock();
  const [active, collapsed, target] = dock.paper.layers.items;
  dock.open();
  act(() => dock.section(2).querySelector<HTMLButtonElement>('.layer-section-toggle')!.click());
  expect(actionButton(dock, 3, '下移').disabled).toBe(true);
  clickAction(dock, 3, '上移');
  expect(dock.paper.layers.items).toEqual([active, target, collapsed]);
  expect(dock.paper.layers.active).toBe(active);
  expect(dock.expansion()).toEqual(['true', 'true', 'false']);
  clickAction(dock, 2, '上移');
  expect(actionButton(dock, 1, '上移').disabled).toBe(true);
  expect(dock.sections().map((entry) => entry.dataset.layerId)).toEqual(['layer-3', 'layer-1', 'layer-2']);
  expect(dock.sections().map((entry) => entry.getAttribute('aria-label'))).toEqual(['图层 0', '图层 1', '图层 2']);
  clickAction(dock, 1, '下移');
  expect(dock.expansion()).toEqual(['true', 'true', 'false']);
});

test('禁用的非激活 Layer 可以直接移动与确认删除，不自动激活', () => {
  const dock = createDock();
  const [active, second, target] = dock.paper.layers.items;
  const activate = vi.spyOn(dock.paper.layers, 'activate');
  dock.open();
  clickAction(dock, 3, '禁用');
  expect(target.enabled).toBe(false);
  clickAction(dock, 3, '上移');
  expect(dock.paper.layers.items).toEqual([active, target, second]);
  expect(actionButton(dock, 2, '复制').disabled).toBe(false);
  clickAction(dock, 2, '删除');
  confirmDelete();
  expect(dock.paper.layers.items).toEqual([active, second]);
  expect(dock.paper.layers.active).toBe(active);
  expect(activate).not.toHaveBeenCalled();
});

test('删除非激活 Layer 先确认，取消不修改，激活层变化不改变确认目标', () => {
  const beforeMutation = vi.fn();
  const dock = createDock(createPaper(), { beforeMutation });
  const [first, second, third] = dock.paper.layers.items;
  dock.open();
  clickAction(dock, 3, '删除');
  expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain('删除图层 2？');
  expect(beforeMutation).not.toHaveBeenCalled();
  act(() => document.querySelector<HTMLButtonElement>('[data-slot="alert-dialog-cancel"]')!.click());
  expect(dock.paper.layers.items).toHaveLength(3);
  clickAction(dock, 3, '删除');
  act(() => dock.paper.layers.activate(second));
  confirmDelete();
  expect(dock.paper.layers.items).toEqual([first, second]);
  expect(dock.paper.layers.active).toBe(second);
  expect(beforeMutation).toHaveBeenCalledOnce();
  expect(dock.sections()).toHaveLength(2);
  expect(dock.paper.layers.items).not.toContain(third);
});

test('清空非激活图层先确认，取消不修改，切换激活层仍清空原目标', () => {
  const beforeMutation = vi.fn();
  const dock = createDock(createPaper(), { beforeMutation });
  const [, second, target] = dock.paper.layers.items;
  act(() => target.setEnabled(false));
  const activate = vi.spyOn(dock.paper.layers, 'activate');
  dock.open();
  clickAction(dock, 3, '清空');
  const dialog = document.querySelector('[role="alertdialog"]')!;
  expect(dialog.textContent).toContain('清空图层 2？');
  expect(dialog.textContent).toContain('此操作不可撤销');
  expect(beforeMutation).not.toHaveBeenCalled();
  expect(target.clear).not.toHaveBeenCalled();
  act(() => document.querySelector<HTMLButtonElement>('[data-slot="alert-dialog-cancel"]')!.click());
  expect(target.clear).not.toHaveBeenCalled();
  clickAction(dock, 3, '清空');
  act(() => dock.paper.layers.activate(second));
  activate.mockClear();
  confirmDelete();
  expect(beforeMutation).toHaveBeenCalledOnce();
  expect(target.clear).toHaveBeenCalledOnce();
  expect(second.clear).not.toHaveBeenCalled();
  expect(dock.paper.layers.active).toBe(second);
  expect(activate).not.toHaveBeenCalled();
  expect(dock.paper.layers.items).toHaveLength(3);
  expect(target.enabled).toBe(false);
});

test('唯一图层可以清空，交互锁定后已有确认不能执行', () => {
  let ready = true;
  const dock = createDock(createPaper(1), { canInteract: () => ready });
  const target = dock.paper.layers.active;
  dock.open();
  expect(actionButton(dock, 1, '删除').disabled).toBe(true);
  expect(actionButton(dock, 1, '清空').disabled).toBe(false);
  clickAction(dock, 1, '清空');
  confirmDelete();
  expect(target.clear).toHaveBeenCalledOnce();
  vi.mocked(target.clear).mockClear();
  clickAction(dock, 1, '清空');
  ready = false;
  confirmDelete();
  expect(target.clear).not.toHaveBeenCalled();
  expect(dock.paper.layers.items).toEqual([target]);
});

test('清空前收尾若移除目标，不访问失效图层', () => {
  const paper = createPaper();
  const target = paper.layers.items[2];
  const dock = createDock(paper, { beforeMutation: () => paper.layers.remove(target) });
  dock.open();
  clickAction(dock, 3, '清空');
  confirmDelete();
  expect(target.clear).not.toHaveBeenCalled();
  expect(dock.sections()).toHaveLength(2);
});

test('删除激活层使用 SDK 的后继层；最后一层禁止删除和移动', () => {
  const dock = createDock(createPaper(2));
  dock.open();
  clickAction(dock, 1, '删除');
  expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain('删除当前图层？');
  confirmDelete();
  expect(dock.paper.layers.active.id).toBe('layer-2');
  expect(dock.section(1).dataset.active).toBe('true');
  expect(actionButton(dock, 1, '删除').disabled).toBe(true);
  expect(actionButton(dock, 1, '上移').disabled).toBe(true);
  expect(actionButton(dock, 1, '下移').disabled).toBe(true);
});

test('Add 固定在滚动区外，末层新增后揭示新条目，保留已有折叠状态', async () => {
  const beforeMutation = vi.fn();
  const dock = createDock(createPaper(20), { beforeMutation });
  dock.open();
  dock.globalAction('全部折叠');
  await settleLayerPanels(dock);
  const content = dock.sidebar()!.querySelector<HTMLElement>('.layer-sidebar-content')!;
  const footer = dock.sidebar()!.querySelector<HTMLElement>('.layer-sidebar-footer')!;
  const add = dock.sidebar()!.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!;
  expect(footer.contains(add)).toBe(true);
  expect(content.contains(add)).toBe(false);
  expect(content.lastElementChild).toBe(dock.sections().at(-1));
  expect(content.scrollHeight).toBeGreaterThan(content.clientHeight);
  // Appending requires the last Layer as the insertion reference.
  act(() => dock.paper.layers.activate(dock.paper.layers.items[19]));
  const footerRect = footer.getBoundingClientRect();
  content.scrollTop = 0;
  expect(content.scrollTop).toBe(0);
  expect(footer.getBoundingClientRect().top).toBeCloseTo(footerRect.top, 0);
  expect(footer.getBoundingClientRect().bottom).toBeCloseTo(footerRect.bottom, 0);
  const addRect = add.getBoundingClientRect();
  expect(add.contains(document.elementFromPoint(addRect.left + addRect.width / 2, addRect.top + addRect.height / 2))).toBe(true);
  content.scrollTop = content.scrollHeight;
  expect(content.scrollTop).toBeGreaterThan(0);
  expect(footer.getBoundingClientRect().top).toBeCloseTo(footerRect.top, 0);
  act(() => add.click());
  expect(beforeMutation).toHaveBeenCalledOnce();
  expect(dock.paper.layers.active.id).toBe('layer-21');
  expect(dock.expansion()).toEqual([...Array(20).fill('false'), 'true']);
  const header = dock.section(21).querySelector<HTMLElement>('.layer-section-header')!;
  expect(content.scrollTop).toBeGreaterThan(0);
  expect(header.getBoundingClientRect().top).toBeGreaterThanOrEqual(content.getBoundingClientRect().top);
  expect(header.getBoundingClientRect().bottom).toBeLessThanOrEqual(content.getBoundingClientRect().bottom);
  expect(footer.contains(add)).toBe(true);
  expect(footer.getBoundingClientRect().top).toBeCloseTo(footerRect.top, 0);
});

test('Sidebar 新增插入到当前激活层之后并激活，后继层与折叠状态保留', () => {
  const dock = createDock(createPaper(4));
  dock.open();
  act(() => dock.paper.layers.activate(dock.paper.layers.items[1]));
  act(() => dock.section(2).querySelector<HTMLButtonElement>('[aria-label="折叠图层 1"]')!.click());
  act(() => dock.sidebar()!.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!.click());
  const added = dock.paper.layers.active;
  expect(added.id).toBe('layer-5');
  expect(dock.paper.layers.items.map((layer) => layer.id)).toEqual(['layer-1', 'layer-2', added.id, 'layer-3', 'layer-4']);
  expect(dock.sections().map((section) => section.getAttribute('aria-label'))).toEqual(['图层 0', '图层 1', '图层 2', '图层 3', '图层 4']);
  expect(dock.sections().map((section) => section.dataset.active)).toEqual(['false', 'false', 'true', 'false', 'false']);
  expect(dock.expansion()).toEqual(['true', 'false', 'true', 'true', 'true']);
  expectLayerHeaderVisible(dock, 3);
});

test('打开或重新打开 Sidebar 时定位当前层标题，保留折叠状态', () => {
  const dock = createDock(createPaper(20));
  act(() => dock.paper.layers.activate(dock.paper.layers.items[19]));
  dock.open();
  expectLayerHeaderVisible(dock, 20);
  act(() => dock.section(20).querySelector<HTMLButtonElement>('.layer-section-toggle')!.click());
  dock.open();
  dock.open();
  expect(dock.expansion()[19]).toBe('false');
  expectLayerHeaderVisible(dock, 20);
});

test('展开条目放得下时，打开侧栏和切层都显示完整条目', () => {
  const dock = createDock(createPaper(20));
  act(() => dock.paper.layers.activate(dock.paper.layers.items[19]));
  dock.open();
  const content = dock.sidebar()!.querySelector<HTMLElement>('.layer-sidebar-content')!;
  const expectSectionVisible = (number: number) => {
    const bounds = dock.section(number).getBoundingClientRect();
    expect(bounds.height).toBeLessThan(content.clientHeight);
    expect(bounds.top).toBeGreaterThanOrEqual(content.getBoundingClientRect().top);
    expect(bounds.bottom).toBeLessThanOrEqual(content.getBoundingClientRect().bottom);
  };
  expectSectionVisible(20);
  act(() => dock.paper.layers.activate(dock.paper.layers.items[9]));
  expectSectionVisible(10);
});

test('展开条目超过可视区时对齐顶部，标题与开头内容可见', () => {
  const dock = createDock(createPaper(20));
  const target = dock.paper.layers.items[19] as FakeLayer;
  vi.spyOn(target.material, 'getParameterDefinitions').mockReturnValue(
    Array.from({ length: 20 }, (_, index) => ({ ...definitions[0], name: `n1_param_value_${index}` })),
  );
  dock.open();
  const content = dock.sidebar()!.querySelector<HTMLElement>('.layer-sidebar-content')!;
  act(() => dock.paper.layers.activate(target));
  const section = dock.section(20);
  const bounds = section.getBoundingClientRect();
  expect(bounds.height).toBeGreaterThan(content.clientHeight);
  expect(bounds.top).toBeCloseTo(content.getBoundingClientRect().top, 0);
  expectLayerHeaderVisible(dock, 20);
  const body = section.querySelector<HTMLElement>('.layer-section-body')!.getBoundingClientRect();
  expect(body.top).toBeLessThan(content.getBoundingClientRect().bottom);
});

test.each([false, true])('展开条目后完整显示，激活状态保持不变：当前层 %s', async (active) => {
  const dock = createDock(createPaper(20));
  const target = dock.paper.layers.items[19];
  if (active) act(() => dock.paper.layers.activate(target));
  dock.open();
  dock.globalAction('全部折叠');
  await settleLayerPanels(dock);
  const originalActive = dock.paper.layers.active;
  const content = dock.sidebar()!.querySelector<HTMLElement>('.layer-sidebar-content')!;
  content.scrollTop = content.scrollHeight;
  const toggle = dock.section(20).querySelector<HTMLButtonElement>('.layer-section-toggle')!;
  act(() => toggle.click());
  await settleLayerPanels(dock);
  // Finishing the animation and dispatching transitionend (which corrects
  // scrolling) are separate browser tasks. Wait for the final visible layout.
  await vi.waitFor(() => {
    const bounds = dock.section(20).getBoundingClientRect();
    expect(bounds.height).toBeLessThan(content.clientHeight);
    expect(bounds.top).toBeGreaterThanOrEqual(content.getBoundingClientRect().top);
    expect(bounds.bottom).toBeLessThanOrEqual(content.getBoundingClientRect().bottom);
  });
  expect(dock.paper.layers.active).toBe(originalActive);

  const scrollBy = vi.spyOn(content, 'scrollBy');
  act(() => toggle.click());
  await settleLayerPanels(dock);
  expect(scrollBy).not.toHaveBeenCalled();
  expect(dock.expansion()[19]).toBe('false');
  expect(dock.paper.layers.active).toBe(originalActive);
});

test('展开非激活的过高条目时对齐顶部，不切换激活层', async () => {
  const dock = createDock(createPaper(20));
  const target = dock.paper.layers.items[19] as FakeLayer;
  vi.spyOn(target.material, 'getParameterDefinitions').mockReturnValue(
    Array.from({ length: 20 }, (_, index) => ({ ...definitions[0], name: `n1_param_value_${index}` })),
  );
  dock.open();
  dock.globalAction('全部折叠');
  await settleLayerPanels(dock);
  const content = dock.sidebar()!.querySelector<HTMLElement>('.layer-sidebar-content')!;
  content.scrollTop = content.scrollHeight;
  act(() => dock.section(20).querySelector<HTMLButtonElement>('.layer-section-toggle')!.click());
  await settleLayerPanels(dock);
  // The height animation can finish before its transitionend task performs
  // the final scroll correction, just as for the shorter-section case above.
  await vi.waitFor(() => {
    const bounds = dock.section(20).getBoundingClientRect();
    expect(bounds.height).toBeGreaterThan(content.clientHeight);
    expect(bounds.top).toBeCloseTo(content.getBoundingClientRect().top, 0);
    expectLayerHeaderVisible(dock, 20);
  });
  expect(dock.paper.layers.active.id).toBe('layer-1');
});

test('外部切层和当前层位置变化时定位标题，普通参数编辑不抢滚动', async () => {
  const dock = createDock(createPaper(20));
  dock.open();
  dock.globalAction('全部折叠');
  await settleLayerPanels(dock);
  const target = dock.paper.layers.items[19];
  act(() => dock.paper.layers.activate(target));
  expectLayerHeaderVisible(dock, 20);
  expect(dock.expansion()).toEqual(Array(20).fill('false'));
  act(() => dock.paper.layers.move(target, 0));
  expectLayerHeaderVisible(dock, 1);

  const content = dock.sidebar()!.querySelector<HTMLElement>('.layer-sidebar-content')!;
  content.scrollTop = content.scrollHeight;
  const scrollTop = content.scrollTop;
  expect(scrollTop).toBeGreaterThan(0);
  act(() => (dock.paper.layers.items[19] as FakeLayer).material.setParameter('n1_param_opacity', 0.5));
  expect(content.scrollTop).toBe(scrollTop);
});

test('复制后定位新激活的副本，删除当前层后定位后继层', async () => {
  const dock = createDock(createPaper(20));
  dock.open();
  await act(async () => actionButton(dock, 20, '复制').click());
  expect(dock.paper.layers.active.id).toBe('layer-21');
  expectLayerHeaderVisible(dock, 21);

  const content = dock.sidebar()!.querySelector<HTMLElement>('.layer-sidebar-content')!;
  content.scrollTop = 0;
  act(() => dock.paper.layers.remove(dock.paper.layers.active));
  expect(dock.paper.layers.active.id).toBe('layer-20');
  expectLayerHeaderVisible(dock, 20);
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
  const duplicateButton = actionButton(dock, 3, '复制');
  act(() => { duplicateButton.click(); duplicateButton.click(); });
  expect(duplicate).toHaveBeenCalledExactlyOnceWith(source);
  expect(beforeMutation).toHaveBeenCalledOnce();
  expect(duplicateButton.getAttribute('aria-busy')).toBe('true');
  expect(duplicateButton.title).toBe('正在复制…');
  expect(duplicateButton.querySelector('.lucide-loader-circle')).not.toBeNull();
  const otherCopy = actionButton(dock, 2, '复制');
  expect(otherCopy.getAttribute('aria-busy')).toBe('false');
  expect(otherCopy.title).toBe('复制图层');
  expect(otherCopy.querySelector('.lucide-copy')).not.toBeNull();
  expect(dock.sidebar()!.querySelectorAll('.lucide-loader-circle')).toHaveLength(1);
  expect([...dock.sidebar()!.querySelectorAll<HTMLButtonElement>('.layer-section-actions button, .layer-section-eye, .layer-section-activate')].every((button) => button.disabled)).toBe(true);
  expect(dock.sidebar()!.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!.disabled).toBe(true);
  act(() => dock.section(2).querySelector<HTMLButtonElement>('.layer-section-activate')!.click());
  expect(dock.paper.layers.active.id).toBe('layer-1');
  await act(async () => finish());
  expect(dock.paper.layers.active.id).toBe('layer-4');
  expect(actionButton(dock, 3, '复制').disabled).toBe(false);
  expect(dock.sidebar()!.querySelector('.lucide-loader-circle')).toBeNull();
  expect(dock.expansion()).toEqual(['false', 'true', 'true', 'true']);
});

test.each([false, true])('复制 pending 跨 Sidebar/Rail 切换仍保护同一个 Paper：失败 %s', async (fails) => {
  const dock = createDock();
  const duplicate = dock.paper.layers.duplicate.bind(dock.paper.layers);
  let finish!: () => void;
  vi.spyOn(dock.paper.layers, 'duplicate').mockImplementation(async (layer) => {
    await new Promise<void>((resolve) => { finish = resolve; });
    if (fails) throw new Error('Copy failed');
    return duplicate(layer);
  });
  dock.open();
  clickAction(dock, 2, '复制');
  dock.open();
  expect(dock.rail()!.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!.disabled).toBe(true);
  dock.open();
  expect(actionButton(dock, 1, '复制').disabled).toBe(true);
  dock.open();
  await act(async () => finish());
  expect(dock.rail()!.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!.disabled).toBe(false);
  if (fails) {
    expect(dock.rail()!.textContent).toContain('Copy failed');
    expect(dock.paper.layers.items).toHaveLength(3);
  } else {
    expect(dock.paper.layers.items).toHaveLength(4);
    expect(dock.paper.layers.active).toBe(dock.paper.layers.items[2]);
    expect(dock.rail()!.querySelector('[role="radio"][aria-checked="true"]')?.textContent).toBe('2');
  }
});

test.each((['enabled', 'move', 'clear', 'remove', 'duplicate', 'add'] as const).flatMap((operation) => [
  { operation, routed: false }, { operation, routed: true },
]))('内联操作失败反馈：$operation，顶部回调 $routed', async ({ operation, routed }) => {
  const onLayerError = vi.fn();
  const dock = createDock(createPaper(), { onLayerError: routed ? onLayerError : undefined });
  dock.open();
  const failure = new Error(`${operation} failed`);
  const fail = () => { throw failure; };
  if (operation === 'add') {
    vi.spyOn(dock.paper.layers, 'add').mockImplementation(fail);
    act(() => dock.sidebar()!.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!.click());
  } else if (operation === 'enabled') {
    vi.spyOn(dock.paper.layers.items[1], 'setEnabled').mockImplementation(fail);
    clickAction(dock, 2, '禁用');
  } else if (operation === 'move') {
    vi.spyOn(dock.paper.layers, 'move').mockImplementation(fail);
    clickAction(dock, 2, '上移');
  } else if (operation === 'clear') {
    vi.spyOn(dock.paper.layers.items[1], 'clear').mockImplementation(fail);
    clickAction(dock, 2, '清空');
    confirmDelete();
  } else if (operation === 'remove') {
    vi.spyOn(dock.paper.layers, 'remove').mockImplementation(fail);
    clickAction(dock, 2, '删除');
    confirmDelete();
  } else {
    vi.spyOn(dock.paper.layers, 'duplicate').mockRejectedValue(failure);
    await act(async () => actionButton(dock, 2, '复制').click());
    expect(actionButton(dock, 2, '复制').disabled).toBe(false);
  }
  if (routed) {
    expect(onLayerError).toHaveBeenCalledExactlyOnceWith(failure.message);
    expect(dock.sidebar()!.querySelector('[role="alert"]')).toBeNull();
  } else {
    const alert = dock.sidebar()!.querySelector('[role="alert"]');
    expect(alert?.textContent).toBe(failure.message);
    if (operation === 'add') {
      // Action failures remain visible outside the Layer list.
      const footer = dock.sidebar()!.querySelector<HTMLElement>('.layer-sidebar-footer')!;
      const content = dock.sidebar()!.querySelector<HTMLElement>('.layer-sidebar-content')!;
      expect(footer.contains(alert)).toBe(true);
      expect(content.contains(alert)).toBe(false);
    }
    expect(onLayerError).not.toHaveBeenCalled();
  }
  expect(dock.paper.layers.items).toHaveLength(3);
  expect(dock.paper.layers.active.id).toBe('layer-1');
});

test.each(['clear', 'delete'] as const)('目标被删除或被同 ID 新对象替换后，旧确认失效：%s', (operation) => {
  const dock = createDock();
  dock.open();
  const label = operation === 'clear' ? '清空' : '删除';
  clickAction(dock, 3, label);
  const staleConfirm = document.querySelector<HTMLButtonElement>('[data-slot="alert-dialog-action"]')!;
  const mutation = operation === 'clear' ? vi.spyOn(dock.paper.layers.items[2], 'clear') : vi.spyOn(dock.paper.layers, 'remove');
  act(() => dock.paper.replaceLayers(['layer-1', 'layer-2', 'layer-3']));
  expect(document.querySelector('[role="alertdialog"][data-open]')).toBeNull();
  act(() => staleConfirm.click());
  expect(mutation).not.toHaveBeenCalled();
  clickAction(dock, 2, label);
  act(() => dock.paper.layers.remove(dock.paper.layers.items[1]));
  expect(document.querySelector('[role="alertdialog"][data-open]')).toBeNull();
});

test('切换 Paper 清除旧 Loading，旧复制失败不能覆盖新提示或清理新复制', async () => {
  const onLayerError = vi.fn();
  const dock = createDock(createPaper(), { onLayerError });
  let fail!: (error: Error) => void;
  vi.spyOn(dock.paper.layers, 'duplicate').mockImplementation(() => new Promise((_, reject) => { fail = reject; }));
  dock.open();
  clickAction(dock, 2, '复制');
  const next = createPaper();
  const duplicateNext = next.layers.duplicate.bind(next.layers);
  let finishNext!: () => void;
  vi.spyOn(next.layers, 'duplicate').mockImplementation(async (layer) => {
    await new Promise<void>((resolve) => { finishNext = resolve; });
    return duplicateNext(layer);
  });
  dock.rerender(next);
  dock.open();
  expect(dock.sidebar()!.querySelector('.lucide-loader-circle')).toBeNull();
  expect(actionButton(dock, 3, '复制').disabled).toBe(false);
  vi.spyOn(next.layers, 'add').mockImplementation(() => { throw new Error('new Paper failure'); });
  act(() => dock.sidebar()!.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!.click());
  expect(onLayerError).toHaveBeenCalledExactlyOnceWith('new Paper failure');
  clickAction(dock, 3, '复制');
  await act(async () => fail(new Error('stale copy failed')));
  expect(onLayerError).toHaveBeenCalledTimes(1);
  expect(actionButton(dock, 3, '复制').getAttribute('aria-busy')).toBe('true');
  expect(actionButton(dock, 2, '复制').getAttribute('aria-busy')).toBe('false');
  expect(dock.sidebar()!.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!.disabled).toBe(true);
  await act(async () => finishNext());
  expect(dock.sidebar()!.querySelector('.lucide-loader-circle')).toBeNull();
  expect(actionButton(dock, 3, '复制').disabled).toBe(false);
  expect(onLayerError).toHaveBeenCalledTimes(1);
  expect(next.layers.items).toHaveLength(4);
});

test.each(['remove', 'replace'] as const)('复制源 Layer 失效后不报告延迟异常：%s', async (change) => {
  const onLayerError = vi.fn();
  const dock = createDock(createPaper(), { onLayerError });
  let fail!: (error: Error) => void;
  vi.spyOn(dock.paper.layers, 'duplicate').mockImplementation(() => new Promise((_, reject) => { fail = reject; }));
  dock.open();
  clickAction(dock, 2, '复制');
  act(() => {
    if (change === 'remove') dock.paper.layers.remove(dock.paper.layers.items[1]);
    else dock.paper.replaceLayers(['layer-1', 'layer-2', 'layer-3']);
  });
  await act(async () => fail(new Error('detached Layer failure')));
  expect(onLayerError).not.toHaveBeenCalled();
  expect(dock.sidebar()!.querySelector('.lucide-loader-circle')).toBeNull();
  expect(actionButton(dock, 1, '复制').disabled).toBe(false);
});

test('Dock 中 Rail 的添加错误交给顶部回调，不在 Rail 重复显示', () => {
  const onLayerError = vi.fn();
  const dock = createDock(createPaper(), { onLayerError });
  vi.spyOn(dock.paper.layers, 'add').mockImplementation(() => { throw new Error('Rail failure'); });
  act(() => dock.rail()!.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!.click());
  expect(onLayerError).toHaveBeenCalledExactlyOnceWith('Rail failure');
  expect(document.querySelector('[role="alert"]')).toBeNull();
});

test('操作前收尾若移除目标，后续动作不访问失效 Layer', () => {
  const paper = createPaper();
  const target = paper.layers.items[2];
  const toggle = vi.spyOn(target, 'setEnabled');
  const dock = createDock(paper, { beforeMutation: () => paper.layers.remove(target) });
  dock.open();
  clickAction(dock, 3, '禁用');
  expect(toggle).not.toHaveBeenCalled();
  expect(dock.sections()).toHaveLength(2);
});

test.each([320, 360].flatMap((width) => ['清空', '删除'].map((action) => ({ width, action }))))('$width px 视口内联操作不溢出或重叠，$action 确认取消返回入口且不关闭 Sidebar', async ({ width, action }) => {
  await page.viewport(width, 800);
  const dock = createDock(createPaper(2));
  dock.open();
  const received = vi.fn();
  dock.canvas.addEventListener('pointerdown', received);
  const section = dock.section(1);
  const header = section.querySelector<HTMLElement>('.layer-section-header')!;
  const actions = section.querySelector<HTMLElement>('.layer-section-actions')!;
  expect(header.getBoundingClientRect().bottom).toBeLessThanOrEqual(actions.getBoundingClientRect().top);
  const shaderHeader = section.querySelector<HTMLElement>('.layer-section-shader-header')!;
  expect(actions.getBoundingClientRect().bottom).toBeLessThanOrEqual(shaderHeader.getBoundingClientRect().top);
  expect(shaderHeader.scrollWidth).toBeLessThanOrEqual(shaderHeader.clientWidth);
  for (const row of [header, actions, shaderHeader]) {
    let previousRight = 0;
    for (const button of row.querySelectorAll<HTMLButtonElement>('button')) {
      const rect = button.getBoundingClientRect();
      expect(rect.width).toBeGreaterThanOrEqual(32);
      expect(rect.height).toBeGreaterThanOrEqual(32);
      expect(rect.left).toBeGreaterThanOrEqual(previousRight);
      expect(rect.right).toBeLessThanOrEqual(width);
      expect(getComputedStyle(button).visibility).toBe('visible');
      expect(Number(getComputedStyle(button).opacity)).toBeGreaterThan(0);
      if (row === shaderHeader) expect(['打开图层 0 模板库', '编辑图层 0 Shader']).toContain(button.getAttribute('aria-label'));
      else if (button.classList.contains('layer-section-activate')) expect(button.textContent).toBe('图层 0');
      else expect(button.textContent).toBe('');
      expect(button.title).not.toBe('');
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      expect(hit === button || button.contains(hit)).toBe(true);
      previousRight = rect.right;
    }
  }
  const trigger = actionButton(dock, 1, action);
  await page.getByRole('button', { name: `${action}图层 0`, exact: true }).click();
  const dialog = document.querySelector<HTMLElement>('[role="alertdialog"]')!;
  await vi.waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
  pressKey(document.activeElement!, 'Escape');
  await vi.waitFor(() => expect(document.activeElement).toBe(trigger));
  expect(dock.sidebar()).not.toBeNull();
  pointerDown(dock.canvas);
  expect(dock.sidebar()).toBeNull();
  expect(received).not.toHaveBeenCalled();
});

test('每层模板与编辑入口始终随参数区域展开，并显式传入非激活 Layer', async () => {
  const onEditShader = vi.fn();
  const onOpenTemplateLibrary = vi.fn();
  const dock = createDock(createPaper(), { onEditShader, onOpenTemplateLibrary });
  const target = dock.paper.layers.items[2];
  vi.spyOn(target.getBrushMaterial(), 'getParameterDefinitions').mockReturnValue([]);
  dock.open();
  const edit = () => dock.section(3).querySelector<HTMLButtonElement>('[aria-label="编辑图层 2 Shader"]')!;
  const library = () => dock.section(3).querySelector<HTMLButtonElement>('[aria-label="打开图层 2 模板库"]')!;
  expect(edit()).not.toBeNull();
  expect(library()).not.toBeNull();
  act(() => { edit().click(); library().click(); });
  expect(onEditShader).toHaveBeenCalledExactlyOnceWith(target);
  expect(onOpenTemplateLibrary).toHaveBeenCalledExactlyOnceWith(target);
  expect(dock.paper.layers.active.id).toBe('layer-1');
  act(() => dock.section(3).querySelector<HTMLButtonElement>('[aria-label="折叠图层 2"]')!.click());
  await settleLayerPanels(dock);
  expect(edit()).toBeNull();
  expect(library()).toBeNull();
  expect(dock.section(3).querySelector('.layer-section-body')).toBeNull();
});

test.each(['remove', 'paper', 'disabled'] as const)('过期 Shader 入口不能重新打开或回退到 Active Layer：%s', (change) => {
  let ready = true;
  const onEditShader = vi.fn();
  const onOpenTemplateLibrary = vi.fn();
  const dock = createDock(createPaper(), { onEditShader, onOpenTemplateLibrary, canInteract: () => ready });
  dock.open();
  const edit = dock.section(3).querySelector<HTMLButtonElement>('[aria-label="编辑图层 2 Shader"]')!;
  const library = dock.section(3).querySelector<HTMLButtonElement>('[aria-label="打开图层 2 模板库"]')!;
  act(() => {
    if (change === 'remove') dock.paper.layers.remove(dock.paper.layers.items[2]);
    else if (change === 'disabled') ready = false;
  });
  if (change === 'paper') dock.rerender(createPaper());
  act(() => { edit.click(); library.click(); });
  expect(onEditShader).not.toHaveBeenCalled();
  expect(onOpenTemplateLibrary).not.toHaveBeenCalled();
});

test('同 ID Layer 替换后，当前入口显式传入新对象', () => {
  const onEditShader = vi.fn();
  const dock = createDock(createPaper(), { onEditShader });
  dock.open();
  const previous = dock.paper.layers.items[2];
  act(() => dock.paper.replaceLayers(['layer-1', 'layer-2', 'layer-3']));
  const replacement = dock.paper.layers.items[2];
  act(() => dock.section(3).querySelector<HTMLButtonElement>('[aria-label="编辑图层 2 Shader"]')!.click());
  expect(replacement).not.toBe(previous);
  expect(onEditShader).toHaveBeenCalledExactlyOnceWith(replacement);
  expect(dock.paper.layers.active.id).toBe('layer-1');
});

test('Rail 只列出使用本层笔画的图层，序号仍来自完整集合', () => {
  const paper = createPaper(3);
  const [first] = paper.layers.items as FakeLayer[];
  first.setAcceptsStrokes(false);
  const dock = createDock(paper);
  expect([...dock.rail()!.querySelectorAll<HTMLButtonElement>('[role="radio"]')].map((button) => button.textContent))
    .toEqual(['1', '2']);
  // The hidden active Layer keeps its SDK state without a checked radio here.
  expect(dock.paper.layers.active).toBe(first);
  expect(dock.rail()!.querySelector('[role="radio"][aria-checked="true"]')).toBeNull();
});

test('Sidebar 保留全部图层，不使用本层笔画的层使用禁用的同款标题按钮', async () => {
  const dock = createDock(createPaper(3));
  const [, , third] = dock.paper.layers.items as FakeLayer[];
  third.setAcceptsStrokes(false);
  act(() => dock.paper.layers.activate(third));
  dock.open();
  expect(dock.sections()).toHaveLength(3);
  expect(dock.sections().map((section) => section.getAttribute('aria-label'))).toEqual(['图层 0', '图层 1', '图层 2']);
  const hidden = dock.section(3);
  expect(hidden.querySelector('.layer-section-rail')).toBeNull();
  expect(hidden.querySelector('.layer-section-rail-placeholder')).not.toBeNull();
  expect(hidden.dataset.active).toBe('false');
  expect(dock.section(1).querySelector('.layer-section-rail')).not.toBeNull();
  const acceptingActivate = dock.section(1).querySelector<HTMLButtonElement>('.layer-section-activate')!;
  const hiddenActivate = hidden.querySelector<HTMLButtonElement>('.layer-section-activate')!;
  expect(acceptingActivate.disabled).toBe(false);
  expect(acceptingActivate.getAttribute('aria-label')).toBe('激活图层 0');
  expect(hiddenActivate.disabled).toBe(true);
  expect(hiddenActivate.getAttribute('aria-pressed')).toBe('false');
  expect(hiddenActivate.getAttribute('aria-label')).toBe('图层 2');
  expect(hiddenActivate.getAttribute('aria-description')).toBe('该图层不使用本层笔画，无法激活');
  expect(hiddenActivate.title).toBe('该图层不使用本层笔画，无法激活');
  expect(hidden.querySelector('.layer-section-activate-static')).toBeNull();
  // Both branches share the same typography; the disabled row dims as a whole.
  const acceptingStyle = getComputedStyle(acceptingActivate.querySelector('.layer-section-label')!);
  const hiddenStyle = getComputedStyle(hiddenActivate.querySelector('.layer-section-label')!);
  expect(hiddenStyle.fontSize).toBe(acceptingStyle.fontSize);
  expect(hiddenStyle.fontWeight).toBe(acceptingStyle.fontWeight);
  expect(hiddenStyle.fontFamily).toBe(acceptingStyle.fontFamily);
  expect(hiddenStyle.lineHeight).toBe(acceptingStyle.lineHeight);
  expect(getComputedStyle(acceptingActivate).opacity).toBe('1');
  expect(getComputedStyle(hiddenActivate).opacity).toBe('0.5');
  expect(hiddenActivate.getBoundingClientRect().height).toBe(acceptingActivate.getBoundingClientRect().height);
  const activate = vi.spyOn(dock.paper.layers, 'activate');
  act(() => hiddenActivate.click());
  expect(activate).not.toHaveBeenCalled();
  expect(dock.paper.layers.active).toBe(third);
  // The disabled title button stays out of the Tab order.
  act(() => hidden.querySelector<HTMLButtonElement>('.layer-section-toggle')!.focus());
  await userEvent.keyboard('{Tab}');
  expect(document.activeElement).toBe(hidden.querySelector('.layer-section-eye'));
  const cardLeft = (position: number) => dock.section(position).querySelector('.layer-section-card')!.getBoundingClientRect().left;
  expect(cardLeft(3)).toBe(cardLeft(1));
  expect(cardLeft(3)).toBe(cardLeft(2));
  // Management stays available on the Layer's own target, without activating it.
  stepSlider(hidden.querySelector<HTMLElement>('[role="slider"][aria-label="opacity"]')!);
  expect(third.material.writes).toHaveLength(1);
  expect(dock.paper.layers.active).toBe(third);
  clickAction(dock, 3, '删除');
  expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain('删除当前图层？');
});

test('Shader 元数据单独变化立即更新 Sidebar 的激活入口状态，不切换激活层', () => {
  const dock = createDock(createPaper(2));
  const [, second] = dock.paper.layers.items as FakeLayer[];
  dock.open();
  const entry = () => dock.section(2).querySelector<HTMLButtonElement>('.layer-section-activate')!;
  expect(entry()).not.toBeNull();
  expect(entry().disabled).toBe(false);
  expect(entry().getAttribute('aria-label')).toBe('激活图层 1');
  act(() => second.setAcceptsStrokes(false));
  expect(entry().disabled).toBe(true);
  expect(entry().getAttribute('aria-label')).toBe('图层 1');
  expect(entry().title).toBe('该图层不使用本层笔画，无法激活');
  expect(dock.section(2).querySelector('.layer-section-activate-static')).toBeNull();
  expect(dock.section(2).querySelector('.layer-section-rail-placeholder')).not.toBeNull();
  act(() => second.setAcceptsStrokes(true));
  expect(entry().disabled).toBe(false);
  expect(entry().getAttribute('aria-label')).toBe('激活图层 1');
  expect(dock.paper.layers.active).toBe(dock.paper.layers.items[0]);
});

test.each([
  { name: '向后优先', accepting: [false, true, true], activeIndex: 0, removeIndex: 0, expectedIndex: 0 },
  { name: '向后没有笔画层时向前', accepting: [true, true, false], activeIndex: 2, removeIndex: 2, expectedIndex: 1 },
  { name: '全部不使用笔画时保留 SDK 回落', accepting: [false, false], activeIndex: 0, removeIndex: 0, expectedIndex: 0 },
])('删除不使用笔画的激活层：$name', ({ accepting, activeIndex, removeIndex, expectedIndex }) => {
  const paper = createPaper(accepting.length);
  const layers = paper.layers.items as FakeLayer[];
  layers.forEach((layer, index) => { if (!accepting[index]) layer.setAcceptsStrokes(false); });
  act(() => paper.layers.activate(layers[activeIndex]));
  const dock = createDock(paper);
  dock.open();
  clickAction(dock, removeIndex + 1, '删除');
  confirmDelete();
  expect(dock.paper.layers.active).toBe(dock.paper.layers.items[expectedIndex]);
});

test.each([
  { name: '恢复复制前的笔画层', accepting: [true, false], activeIndex: 0, duplicateIndex: 1, expectedIndex: 0 },
  { name: '复制前激活层也不使用笔画时向后寻找', accepting: [false, false, true], activeIndex: 0, duplicateIndex: 0, expectedIndex: 3 },
  { name: '没有笔画层时保留副本激活', accepting: [false, false], activeIndex: 0, duplicateIndex: 0, expectedIndex: 1 },
])('复制不使用笔画的图层：$name', async ({ accepting, activeIndex, duplicateIndex, expectedIndex }) => {
  const paper = createPaper(accepting.length);
  const layers = paper.layers.items as FakeLayer[];
  layers.forEach((layer, index) => { if (!accepting[index]) layer.setAcceptsStrokes(false); });
  act(() => paper.layers.activate(layers[activeIndex]));
  const dock = createDock(paper);
  dock.open();
  await act(async () => actionButton(dock, duplicateIndex + 1, '复制').click());
  expect(dock.paper.layers.active).toBe(dock.paper.layers.items[expectedIndex]);
  expect(dock.paper.layers.items).toHaveLength(accepting.length + 1);
});

test('英文界面下侧栏按英文取词', () => {
  try {
    // The language is a startup parameter: fixing it here is the same path a reload takes.
    initLocale(null, ['en-US']);
    const dock = createDock(createPaper());
    dock.open();
    const sidebar = dock.sidebar()!;
    expect(sidebar.getAttribute('aria-label')).toBe('Layer sidebar');
    expect(sidebar.querySelector('h2')?.textContent).toBe('Layers');
    expect(sidebar.querySelector<HTMLButtonElement>('.layer-sidebar-footer button')?.textContent).toBe('Add layer');
    const link = sidebar.querySelector<HTMLButtonElement>('.layer-sidebar-link')!;
    expect(link.getAttribute('aria-label')).toBe('Link');
    expect(link.getAttribute('title')).toBe('Link');
    expect(dock.sections().map((section) => section.getAttribute('aria-label'))).toEqual(['Layer 0', 'Layer 1', 'Layer 2']);
    const first = dock.sections()[0];
    expect(first.querySelector<HTMLButtonElement>('.layer-section-eye')!.getAttribute('title')).toBe('Disable layer');
    expect(first.querySelector<HTMLButtonElement>('.layer-section-eye')!.getAttribute('aria-label')).toBe('Disable layer 0');
    expect(first.querySelector<HTMLButtonElement>('.layer-section-toggle')!.getAttribute('aria-label')).toBe('Collapse Layer 0');
    expect(first.querySelector<HTMLButtonElement>('.layer-section-clear')!.getAttribute('title')).toBe('Clear layer');
    // A sentence with a number in it keeps the number at the call site, the words in the table.
    act(() => first.querySelector<HTMLButtonElement>('.layer-section-clear')!.click());
    expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain(t('layer.clearConfirmTitle', 0));
    expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain('Clear layer 0?');

    // The parameter panel is shared with the Shader editor; the sidebar is its second render site.
    const panel = first.querySelector<HTMLElement>('[role="group"][aria-label="Shader parameters"]')!;
    expect(panel).not.toBeNull();
    expect(panel.querySelector<HTMLElement>('[aria-label="Edit color"]')!.getAttribute('aria-description'))
      .toBe('Current color #FFFFFFFF');
  } finally {
    initLocale(null, ['zh-CN']);
  }
});
