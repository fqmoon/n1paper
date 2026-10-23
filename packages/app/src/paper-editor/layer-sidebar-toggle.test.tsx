// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type {} from '@vitest/browser-playwright';
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { cdp, page, userEvent } from 'vitest/browser';

import '../style.css';

import { endTouch, hasMouseHover, settleFeedback, startTouch } from '@/test-support/input-feedback.helpers';
import { LayerSidebarToggle } from './layer-sidebar-toggle';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Changing the presented mode moves the Toggle's edge, like the real Dock does.
// The body stays narrow while closed and grows over the Canvas when expanded.
const CLOSED_BODY_WIDTH = 120;
const OPEN_BODY_WIDTH = 240;
const initialViewport = { width: window.innerWidth, height: window.innerHeight };

function Harness({ paper, initialExpanded = false, onAnchor }: {
  paper: object;
  initialExpanded?: boolean;
  onAnchor?(): void;
}) {
  const [expanded, setExpanded] = useState(initialExpanded);
  return <div className="layer-dock" data-open={String(expanded)} style={{ position: 'absolute', top: 120, right: 16, height: 240 }}>
    <LayerSidebarToggle expanded={expanded} onToggle={() => setExpanded((current) => !current)} scope={paper} />
    <div className="layer-dock-body" style={{ width: expanded ? OPEN_BODY_WIDTH : CLOSED_BODY_WIDTH, height: '100%' }}>
      <button
        type="button"
        className="anchor-control"
        onClick={() => onAnchor?.()}
        style={{ position: 'absolute', left: 0, top: '50%', width: 44, height: 44, transform: 'translateY(-50%)' }}
      >
        锚点
      </button>
      <div
        id={expanded ? 'layer-sidebar' : undefined}
        style={{ position: 'absolute', top: 0, bottom: 0, right: 0, left: 44, background: '#e8e8e8' }}
      />
    </div>
  </div>;
}

let root: Root | undefined;
let host: HTMLDivElement | undefined;

async function mount(options: { initialExpanded?: boolean; onAnchor?(): void } = {}) {
  await page.viewport(520, 480);
  document.body.replaceChildren();
  host = document.createElement('div');
  host.className = 'app-shell';
  host.style.cssText = 'position:relative;width:480px;height:480px';
  document.body.append(host);
  let paper: object = {};
  const render = () => act(() => root!.render(
    <Harness paper={paper} initialExpanded={options.initialExpanded} onAnchor={options.onAnchor} />,
  ));
  act(() => { root = createRoot(host!); });
  render();
  const toggle = () => host!.querySelector<HTMLButtonElement>('.layer-dock-toggle')!;
  return {
    host,
    toggle,
    surface: () => toggle().querySelector<HTMLElement>('[data-slot="button-indicator"]')!,
    anchor: () => host!.querySelector<HTMLButtonElement>('.anchor-control')!,
    rerender: () => { paper = {}; render(); },
  };
}

/** Horizontal displacement actually painted by the decorative slot. */
function shiftOf(element: Element) {
  const transform = getComputedStyle(element).transform;
  return transform === 'none' ? 0 : new DOMMatrix(transform).m41;
}

// The slot carries one transition list, so read the duration that applies to
// transform instead of a single merged value.
function transformDurationOf(element: Element) {
  const style = getComputedStyle(element);
  const properties = style.transitionProperty.split(',').map((value) => value.trim());
  const durations = style.transitionDuration.split(',').map((value) => value.trim());
  const index = properties.indexOf('transform');
  return index < 0 ? Number.NaN : parseFloat(durations[index % durations.length]);
}

/** Keyframe animations (not color/transform CSSTransitions) that still drive the slot. */
function keyframeAnimations(element: Element) {
  return element.getAnimations().filter((animation) => !(animation instanceof CSSTransition)
    && animation.playState !== 'finished' && animation.playState !== 'idle');
}

function centerOf(element: Element) {
  const rect = element.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

async function moveMouse(point: { x: number; y: number }) {
  await act(async () => {
    await cdp().send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y });
  });
}

async function pressMouse(point: { x: number; y: number }) {
  await act(async () => {
    await cdp().send('Input.dispatchMouseEvent', {
      type: 'mousePressed', x: point.x, y: point.y, button: 'left', buttons: 1, clickCount: 1,
    });
  });
}

async function releaseMouse(point: { x: number; y: number }) {
  await act(async () => {
    await cdp().send('Input.dispatchMouseEvent', {
      type: 'mouseReleased', x: point.x, y: point.y, button: 'left', buttons: 0, clickCount: 1,
    });
  });
}

async function emulateReducedMotion(reduce: boolean) {
  await act(async () => {
    await cdp().send('Emulation.setEmulatedMedia', {
      features: reduce ? [{ name: 'prefers-reduced-motion', value: 'reduce' }] : [],
    });
  });
}

/** Freeze the full-click sequence at a chosen time so the painted peak is observable. */
function seek(animation: Animation, time: number) {
  animation.pause();
  animation.currentTime = time;
  const effect = animation.effect;
  const target = effect instanceof KeyframeEffect ? effect.target : null;
  return target ? shiftOf(target) : 0;
}

afterEach(async () => {
  if (root) act(() => root?.unmount());
  root = undefined;
  host = undefined;
  vi.restoreAllMocks();
  document.body.replaceChildren();
  await act(async () => {
    await cdp().send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 0, y: 0 });
    await cdp().send('Emulation.setEmulatedMedia', { features: [] });
  });
  await page.viewport(initialViewport.width, initialViewport.height);
});

test('结构与语义：稳定根命中、内部 indicator 插槽与可访问状态随切换更新', async () => {
  const ui = await mount();
  const button = ui.toggle();
  const surface = ui.surface();
  const rect = button.getBoundingClientRect();

  expect(rect.width).toBe(24);
  expect(rect.height).toBe(44);
  expect(button.type).toBe('button');
  expect(button.getAttribute('aria-label')).toBe('打开图层侧栏');
  expect(button.title).toBe('打开图层侧栏');
  expect(button.getAttribute('aria-expanded')).toBe('false');
  expect(button.hasAttribute('aria-controls')).toBe(false);
  expect(surface.parentElement).toBe(button);
  expect(surface.getAttribute('data-slot')).toBe('button-indicator');
  expect(surface.querySelector('.lucide-grip-vertical')).not.toBeNull();
  // Color and motion are painted by the slot; the hit surface stays transparent.
  expect(getComputedStyle(button).backgroundColor).toBe('rgba(0, 0, 0, 0)');
  expect(getComputedStyle(surface).pointerEvents).toBe('none');
  // The decorative tail reaches behind the neighbouring body without moving the hit box.
  expect(surface.getBoundingClientRect().right).toBeGreaterThan(rect.right);

  // A click without a pointer source still plays the full click sequence.
  act(() => button.click());
  expect(button.getAttribute('aria-expanded')).toBe('true');
  expect(button.getAttribute('aria-label')).toBe('关闭图层侧栏');
  expect(button.getAttribute('aria-controls')).toBe('layer-sidebar');
  expect(document.getElementById('layer-sidebar')).not.toBeNull();
  expect(keyframeAnimations(surface)).toHaveLength(1);
  expect(ui.toggle()).toBe(button);
  expect(ui.surface()).toBe(surface);
  await settleFeedback(surface);
  expect(shiftOf(surface)).toBe(0);
  expect(button.hasAttribute('data-animating')).toBe(false);
});

test.each([false, true])('热区：展开状态 %s 时只向左扩成 44×44 正方形，上下不扩展，右侧保留给主体，布局仍为 24×44', async (initialExpanded) => {
  const ui = await mount({ initialExpanded });
  const button = ui.toggle();
  const surface = ui.surface();
  const rect = button.getBoundingClientRect();
  const center = centerOf(button);
  const extendInlineStart = parseFloat(getComputedStyle(button).getPropertyValue('--tab-hit-extend-inline-start'));

  expect(extendInlineStart).toBe(20);
  expect(rect.width).toBe(24);
  expect(rect.height).toBe(44);
  expect(rect.width + extendInlineStart, '热区宽度必须等于高度，保持正方形').toBe(rect.height);
  const leftHit = { x: rect.left - extendInlineStart + 1, y: center.y };
  expect(document.elementFromPoint(leftHit.x, leftHit.y)).toBe(button);
  for (const point of [
    { x: rect.left - extendInlineStart - 1, y: center.y },
    { x: center.x, y: rect.top - 1 },
    { x: center.x, y: rect.bottom + 1 },
  ]) {
    expect(button.contains(document.elementFromPoint(point.x, point.y))).toBe(false);
  }
  const tailHit = document.elementFromPoint(rect.right + 2, center.y);
  expect(tailHit).toBe(ui.anchor());
  expect(button.contains(tailHit)).toBe(false);

  // A native click in the transparent extension keeps the shared press and
  // business click semantics, without moving or resizing the root surface.
  await moveMouse(leftHit);
  await pressMouse(leftHit);
  expect(button.hasAttribute('data-pressing')).toBe(true);
  await settleFeedback(surface);
  expect(shiftOf(surface)).toBeCloseTo(initialExpanded ? 12 : -14, 1);
  expect(button.getBoundingClientRect().toJSON()).toEqual(rect.toJSON());
  await releaseMouse(leftHit);
  expect(button.hasAttribute('data-pressing')).toBe(false);
  expect(button.getAttribute('aria-expanded')).toBe(String(!initialExpanded));
  await settleFeedback(surface);
  expect(button.getBoundingClientRect().width).toBe(24);
  expect(button.getBoundingClientRect().height).toBe(44);
  expect(shiftOf(surface)).toBe(0);
});

test('鼠标：Hover 沿打开方向拉出、按下继续位移，命中区域与主体控件不受视觉位移影响', async () => {
  const onAnchor = vi.fn();
  const ui = await mount({ onAnchor });
  const button = ui.toggle();
  const surface = ui.surface();
  const rect = button.getBoundingClientRect();
  const center = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };

  await moveMouse({ x: 4, y: 4 });
  await settleFeedback(surface);
  expect(shiftOf(surface)).toBe(0);
  expect(button.hasAttribute('data-hover')).toBe(false);

  await moveMouse(center);
  await settleFeedback(surface);
  if (hasMouseHover()) {
    expect(button.dataset.input).toBe('mouse');
    expect(button.hasAttribute('data-hover')).toBe(true);
    expect(shiftOf(surface)).toBeCloseTo(-10, 1);
  } else {
    // Without precise hover the slot stays put; the shared color feedback still applies.
    expect(button.hasAttribute('data-input')).toBe(false);
    expect(shiftOf(surface)).toBe(0);
  }

  await pressMouse(center);
  expect(button.hasAttribute('data-pressing')).toBe(true);
  expect(transformDurationOf(surface)).toBeCloseTo(0.08, 2);
  await settleFeedback(surface);
  expect(shiftOf(surface)).toBeCloseTo(-14, 1);
  expect(button.getBoundingClientRect().toJSON()).toEqual(rect.toJSON());

  // The painted slot moved, the root hit box did not. Probe the original
  // layout bounds as well as the transparent left extension covered separately.
  for (const point of [
    { x: rect.left + rect.width / 2, y: rect.top + 1 },
    { x: rect.left + 1, y: rect.top + rect.height / 2 },
    { x: center.x, y: center.y },
    { x: rect.right - 1, y: rect.top + rect.height / 2 },
    { x: rect.left + rect.width / 2, y: rect.bottom - 1 },
  ]) {
    expect(document.elementFromPoint(point.x, point.y)).toBe(button);
  }
  const anchorRect = ui.anchor().getBoundingClientRect();
  const overTail = document.elementFromPoint(anchorRect.left + 2, anchorRect.top + anchorRect.height / 2);
  expect(button.contains(overTail)).toBe(false);
  expect(overTail).toBe(ui.anchor());

  // Releasing outside neither commits the Sidebar nor leaves press displacement.
  await releaseMouse({ x: 4, y: 4 });
  await moveMouse({ x: 4, y: 4 });
  await settleFeedback(surface);
  expect(button.getAttribute('aria-expanded')).toBe('false');
  expect(shiftOf(surface)).toBe(0);

  // A real click on the body control overlapping the tail still reaches that control.
  await act(async () => { await userEvent.click(ui.anchor()); });
  expect(onAnchor).toHaveBeenCalledOnce();
  expect(button.getAttribute('aria-expanded')).toBe('false');
});

test.each(['left', 'top', 'bottom'] as const)('鼠标：点击立即切换并只回归，点击后抑制反向 Hover 直到从 %s 真实移出再进入', async (exitEdge) => {
  const ui = await mount();
  const button = ui.toggle();
  const surface = ui.surface();
  const closedRect = button.getBoundingClientRect();
  const closedCenter = centerOf(button);

  await moveMouse(closedCenter);
  await settleFeedback(surface);
  if (hasMouseHover()) expect(shiftOf(surface)).toBeCloseTo(-10, 1);
  await pressMouse(closedCenter);
  await settleFeedback(surface);
  expect(shiftOf(surface)).toBeCloseTo(-14, 1);

  await releaseMouse(closedCenter);
  // The business state changes before the decorative motion finishes.
  expect(button.getAttribute('aria-expanded')).toBe('true');
  expect(button.getAttribute('aria-label')).toBe('关闭图层侧栏');
  expect(button.hasAttribute('data-animating')).toBe(false);
  expect(keyframeAnimations(surface)).toHaveLength(0);
  // It returns from the painted position instead of replaying the outward stage.
  expect(shiftOf(surface)).toBeLessThan(-1);
  expect(surface.getAnimations().some((animation) => animation instanceof CSSTransition
    && animation.transitionProperty === 'transform')).toBe(true);
  expect(button.getBoundingClientRect().left).toBeLessThan(closedRect.left);
  await settleFeedback(surface);
  expect(shiftOf(surface)).toBe(0);

  // The click locks reverse hover; the mouse itself did not move.
  expect(button.hasAttribute('data-hover')).toBe(false);
  expect(button.hasAttribute('data-hover-blocked')).toBe(true);
  expect(button.contains(document.elementFromPoint(closedCenter.x, closedCenter.y))).toBe(false);

  // Boundary events produced by the relocation alone must not unlock it.
  act(() => {
    button.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
    button.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
  });
  await settleFeedback(surface);
  expect(button.hasAttribute('data-hover-blocked')).toBe(true);
  expect(shiftOf(surface)).toBe(0);

  // Physical moves within the left extension must keep the lock. Override the CSS
  // source after locking to verify the controller reads the current left extent.
  button.style.setProperty('--tab-hit-extend-inline-start', '32px');
  const openRect = button.getBoundingClientRect();
  const openCenter = centerOf(button);
  const extendInlineStart = parseFloat(getComputedStyle(button).getPropertyValue('--tab-hit-extend-inline-start'));
  for (const point of [
    openCenter,
    { x: openRect.left - extendInlineStart + 1, y: openCenter.y },
  ]) {
    expect(document.elementFromPoint(point.x, point.y)).toBe(button);
    await moveMouse(point);
    expect(button.hasAttribute('data-hover-blocked')).toBe(true);
    expect(button.hasAttribute('data-hover')).toBe(false);
    expect(shiftOf(surface)).toBe(0);
  }

  // Moving beyond the left extent or just outside the original height unlocks.
  const outside = {
    left: { x: openRect.left - extendInlineStart - 1, y: openCenter.y },
    top: { x: openCenter.x, y: openRect.top - 1 },
    bottom: { x: openCenter.x, y: openRect.bottom + 1 },
  }[exitEdge];
  expect(button.contains(document.elementFromPoint(outside.x, outside.y))).toBe(false);
  await moveMouse(outside);
  expect(button.hasAttribute('data-hover-blocked')).toBe(false);
  await moveMouse(centerOf(button));
  await settleFeedback(surface);
  if (hasMouseHover()) expect(shiftOf(surface)).toBeCloseTo(8, 1);
  await pressMouse(centerOf(button));
  await settleFeedback(surface);
  expect(shiftOf(surface)).toBeCloseTo(12, 1);

  await releaseMouse(centerOf(button));
  expect(button.getAttribute('aria-expanded')).toBe('false');
  expect(shiftOf(surface)).toBeGreaterThan(1);
  await settleFeedback(surface);
  expect(shiftOf(surface)).toBe(0);
  expect(ui.toggle()).toBe(button);
  expect(ui.surface()).toBe(surface);
});

test('触摸：按住与取消不提交，完整点击播放 0 → 峰值 → 0 并立即切换', async () => {
  const ui = await mount();
  const button = ui.toggle();
  const surface = ui.surface();

  await startTouch(button);
  try {
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(button.dataset.input).toBe('touch');
    expect(button.hasAttribute('data-pressing')).toBe(true);
    // No hover displacement and no committed click while the finger is down.
    expect(shiftOf(surface)).toBe(0);
    expect(keyframeAnimations(surface)).toHaveLength(0);
  } finally {
    await endTouch(true);
  }
  await settleFeedback(surface);
  expect(button.getAttribute('aria-expanded')).toBe('false');
  expect(button.hasAttribute('data-input')).toBe(false);
  expect(button.hasAttribute('data-pressing')).toBe(false);
  expect(shiftOf(surface)).toBe(0);

  await startTouch(button);
  await endTouch(false);
  expect(button.getAttribute('aria-expanded')).toBe('true');
  expect(button.hasAttribute('data-animating')).toBe(true);
  const animations = keyframeAnimations(surface);
  expect(animations).toHaveLength(1);
  const animation = animations[0]!;
  expect(seek(animation, 0)).toBeCloseTo(0, 1);
  expect(seek(animation, 160)).toBeCloseTo(-14, 1);
  expect(Math.abs(seek(animation, 339))).toBeLessThan(1);
  await act(async () => { animation.finish(); });
  await act(async () => { await new Promise<void>((resolve) => requestAnimationFrame(() => resolve())); });
  expect(button.hasAttribute('data-animating')).toBe(false);
  expect(keyframeAnimations(surface)).toHaveLength(0);
  expect(shiftOf(surface)).toBe(0);
  expect(ui.toggle()).toBe(button);
});

test('键盘：Tab 焦点可见，Enter 与 Space 立即切换并各自播放完整序列，按住不位移', async () => {
  const ui = await mount();
  const button = ui.toggle();
  const surface = ui.surface();

  await act(async () => { await userEvent.keyboard('{Tab}'); });
  expect(document.activeElement).toBe(button);
  expect(button.matches(':focus-visible')).toBe(true);
  expect(getComputedStyle(button).outlineStyle).toBe('solid');

  await act(async () => { await userEvent.keyboard('[Space>]'); });
  try {
    // Keyboard feedback keeps the shared color but has no mouse displacement.
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(shiftOf(surface)).toBe(0);
  } finally {
    await act(async () => { await userEvent.keyboard('[/Space]'); });
  }
  expect(button.getAttribute('aria-expanded')).toBe('true');
  let animation = keyframeAnimations(surface);
  expect(animation).toHaveLength(1);
  expect(seek(animation[0]!, 160)).toBeCloseTo(-14, 1);
  await act(async () => { animation[0]!.finish(); });
  await act(async () => { await new Promise<void>((resolve) => requestAnimationFrame(() => resolve())); });

  await act(async () => { await userEvent.keyboard('{Enter}'); });
  expect(button.getAttribute('aria-expanded')).toBe('false');
  animation = keyframeAnimations(surface);
  expect(animation).toHaveLength(1);
  expect(seek(animation[0]!, 160)).toBeCloseTo(12, 1);
  await act(async () => { animation[0]!.finish(); });
  await settleFeedback(surface);
  expect(shiftOf(surface)).toBe(0);
  expect(button.hasAttribute('data-animating')).toBe(false);
  expect(document.activeElement).toBe(button);
});

test('触摸：取消后的下一次键盘激活仍走完整序列，不留下鼠标来源', async () => {
  const ui = await mount();
  const button = ui.toggle();
  const surface = ui.surface();

  await startTouch(button);
  await endTouch(true);
  await settleFeedback(surface);
  expect(button.getAttribute('aria-expanded')).toBe('false');
  expect(button.hasAttribute('data-input')).toBe(false);
  expect(keyframeAnimations(surface)).toHaveLength(0);

  act(() => button.focus());
  await act(async () => { await userEvent.keyboard('{Enter}'); });
  expect(button.getAttribute('aria-expanded')).toBe('true');
  const animation = keyframeAnimations(surface);
  expect(animation).toHaveLength(1);
  expect(seek(animation[0]!, 160)).toBeCloseTo(-14, 1);
  await act(async () => { animation[0]!.finish(); });
  await settleFeedback(surface);
  expect(shiftOf(surface)).toBe(0);
  expect(button.hasAttribute('data-animating')).toBe(false);
});

test('触摸：快速连续激活逐次生效，旧序列不覆盖新方向且最终归零', async () => {
  const ui = await mount();
  const button = ui.toggle();
  const surface = ui.surface();
  const rejections: unknown[] = [];
  const onRejection = (event: PromiseRejectionEvent) => { rejections.push(event.reason); };
  window.addEventListener('unhandledrejection', onRejection);
  try {
    for (const expected of ['true', 'false', 'true'] as const) {
      await startTouch(button);
      await endTouch(false);
      expect(button.getAttribute('aria-expanded')).toBe(expected);
      const animations = keyframeAnimations(surface);
      expect(animations).toHaveLength(1);
      // Every activation captures its own direction before the Sidebar changes.
      expect(seek(animations[0]!, 160)).toBeCloseTo(expected === 'true' ? -14 : 12, 1);
    }
    const last = keyframeAnimations(surface)[0]!;
    await act(async () => { last.finish(); });
    await act(async () => { await new Promise<void>((resolve) => requestAnimationFrame(() => resolve())); });
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(button.hasAttribute('data-animating')).toBe(false);
    expect(keyframeAnimations(surface)).toHaveLength(0);
    expect(shiftOf(surface)).toBe(0);
    expect(rejections).toEqual([]);
  } finally {
    window.removeEventListener('unhandledrejection', onRejection);
  }
});

test('混合输入：鼠标打断触摸序列时保留当前绘制位置并只播放回归', async () => {
  const ui = await mount();
  const button = ui.toggle();
  const surface = ui.surface();
  await startTouch(button);
  await endTouch(false);
  const sequence = keyframeAnimations(surface)[0]!;
  expect(seek(sequence, 160)).toBeCloseTo(-14, 1);

  const center = centerOf(button);
  await moveMouse(center);
  await pressMouse(center);
  // A CSS press transition must not outrank the still active WAAPI effect.
  expect(surface.getAnimations().some((effect) => effect instanceof CSSTransition
    && effect.transitionProperty === 'transform')).toBe(false);
  expect(shiftOf(surface)).toBeCloseTo(-14, 1);
  await releaseMouse(center);
  expect(button.getAttribute('aria-expanded')).toBe('false');
  expect(sequence.playState).toBe('idle');
  expect(keyframeAnimations(surface)).toHaveLength(0);
  expect(shiftOf(surface)).toBeLessThan(-1);
  await settleFeedback(surface);
  expect(shiftOf(surface)).toBe(0);
});

test('容器缩放：运行中的完整点击序列被清理，保留业务状态与后续操作', async () => {
  const ui = await mount();
  const button = ui.toggle();
  const surface = ui.surface();
  await startTouch(button);
  await endTouch(false);
  const sequence = keyframeAnimations(surface)[0]!;
  expect(seek(sequence, 160)).toBeCloseTo(-14, 1);
  ui.host.style.width = '420px';
  await vi.waitFor(() => expect(sequence.playState).toBe('idle'));
  expect(button.getAttribute('aria-expanded')).toBe('true');
  expect(button.hasAttribute('data-animating')).toBe(false);
  expect(shiftOf(surface)).toBe(0);
  act(() => button.click());
  expect(button.getAttribute('aria-expanded')).toBe('false');
  await settleFeedback(surface);
  expect(shiftOf(surface)).toBe(0);
});

test('减少动态效果：Hover、按下与点击都不位移，切换照常且运行中的动画被清理', async () => {
  const ui = await mount();
  const button = ui.toggle();
  const surface = ui.surface();
  const center = centerOf(button);
  try {
    await emulateReducedMotion(true);
    expect(matchMedia('(prefers-reduced-motion: reduce)').matches).toBe(true);

    await moveMouse(center);
    await settleFeedback(surface);
    expect(shiftOf(surface)).toBe(0);
    await pressMouse(center);
    await settleFeedback(surface);
    expect(button.hasAttribute('data-pressing')).toBe(true);
    expect(shiftOf(surface)).toBe(0);
    expect(transformDurationOf(surface)).toBe(0);
    await releaseMouse(center);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(keyframeAnimations(surface)).toHaveLength(0);
    expect(shiftOf(surface)).toBe(0);

    await startTouch(button);
    await endTouch(false);
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(keyframeAnimations(surface)).toHaveLength(0);
    expect(shiftOf(surface)).toBe(0);

    // Turning the preference on during a running sequence cancels the decoration.
    await emulateReducedMotion(false);
    expect(matchMedia('(prefers-reduced-motion: reduce)').matches).toBe(false);
    await startTouch(button);
    await endTouch(false);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(keyframeAnimations(surface)).toHaveLength(1);
    await emulateReducedMotion(true);
    await vi.waitFor(() => expect(keyframeAnimations(surface)).toHaveLength(0));
    expect(button.hasAttribute('data-animating')).toBe(false);
    expect(shiftOf(surface)).toBe(0);
    expect(button.getAttribute('aria-expanded')).toBe('true');
  } finally {
    await emulateReducedMotion(false);
  }
});

test('清理：窗口失焦与卸载结束临时反馈并移除 document 监听', async () => {
  const ui = await mount();
  const button = ui.toggle();
  const surface = ui.surface();
  const center = centerOf(button);

  await moveMouse(center);
  await pressMouse(center);
  await settleFeedback(surface);
  expect(shiftOf(surface)).toBeCloseTo(-14, 1);
  act(() => window.dispatchEvent(new Event('blur')));
  expect(button.hasAttribute('data-input')).toBe(false);
  await settleFeedback(surface);
  expect(shiftOf(surface)).toBe(0);
  expect(button.getAttribute('aria-expanded')).toBe('false');

  // Release outside the hit area after the feedback was already withdrawn.
  await releaseMouse({ x: 4, y: 4 });
  await moveMouse({ x: 4, y: 4 });
  await settleFeedback(surface);
  expect(button.getAttribute('aria-expanded')).toBe('false');
  expect(button.hasAttribute('data-pressing')).toBe(false);
  expect(button.hasAttribute('data-input')).toBe(false);

  // A mouse click installs the temporary document listener; unmount must remove it.
  const add = vi.spyOn(document, 'addEventListener');
  const remove = vi.spyOn(document, 'removeEventListener');
  const point = centerOf(button);
  await moveMouse(point);
  await pressMouse(point);
  await releaseMouse(point);
  await settleFeedback(surface);
  expect(button.hasAttribute('data-hover-blocked')).toBe(true);
  const installed = add.mock.calls.filter(([type]) => type === 'pointermove');
  expect(installed).toHaveLength(1);
  const [, listener] = installed[0]!;
  act(() => root!.unmount());
  root = undefined;
  expect(remove.mock.calls.some(([type, candidate]) => type === 'pointermove' && candidate === listener)).toBe(true);
  expect(host!.querySelector('.layer-dock-toggle')).toBeNull();
});

test('清理：文稿切换取消运行中的动画，之后仍能继续切换', async () => {
  const ui = await mount();
  const button = ui.toggle();
  const surface = ui.surface();

  await startTouch(button);
  await endTouch(false);
  const running = keyframeAnimations(surface);
  expect(running).toHaveLength(1);

  act(() => ui.rerender());
  expect(running[0]!.playState).toBe('idle');
  expect(keyframeAnimations(surface)).toHaveLength(0);
  expect(button.hasAttribute('data-animating')).toBe(false);
  await vi.waitFor(() => expect(shiftOf(surface)).toBe(0));
  expect(button.hasAttribute('data-input')).toBe(false);

  await startTouch(button);
  await endTouch(false);
  const next = keyframeAnimations(surface);
  expect(next).toHaveLength(1);
  expect(seek(next[0]!, 160)).toBeCloseTo(12, 1);
  await act(async () => { next[0]!.finish(); });
  await settleFeedback(surface);
  expect(shiftOf(surface)).toBe(0);
});
