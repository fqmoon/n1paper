// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { cdp, userEvent } from 'vitest/browser';

import '../../style.css';
import { Button, type ButtonProps } from './Button';
import { ListItemRow, ListItemRowButton } from '../list-item-row/ListItemRow';
import { PopoverClose, PopoverContent, PopoverRoot, PopoverTitle, PopoverTrigger } from '../popover/Popover';
import { Notice } from '../feedback/Feedback';
import { DropdownMenu, DropdownMenuTrigger } from '../menu/DropdownMenu';
import { endTouch, hasMouseHover, settleFeedback, startTouch } from '@/test-support/input-feedback.helpers';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | undefined;
let host: HTMLDivElement | undefined;
const variants: NonNullable<ButtonProps['variant']>[] = ['default', 'ghost', 'outline', 'destructive', 'action', 'neutral', 'card'];

function mount(children: React.ReactNode) {
  host = document.createElement('div');
  host.style.cssText = 'display:grid;gap:8px;padding:12px;max-width:280px';
  document.body.append(host);
  act(() => { root = createRoot(host!); root.render(children); });
}

const background = (element: Element) => getComputedStyle(element).backgroundColor;

// Button transitions cover several properties at once, so a single parsed value
// cannot describe one property. Read the duration that applies to that property.
function transitionDurationOf(element: Element, property: 'background-color' | 'transform') {
  const style = getComputedStyle(element);
  const properties = style.transitionProperty.split(',').map(value => value.trim());
  const durations = style.transitionDuration.split(',').map(value => value.trim());
  const index = properties.indexOf(property);
  return index < 0 ? Number.NaN : parseFloat(durations[index % durations.length]);
}

afterEach(() => {
  if (root) act(() => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
});

test.each(variants)('按压反馈：%s 按住立即变色，取消不提交，短按松手后恢复', async variant => {
  const clicked = vi.fn();
  const down = vi.fn();
  const up = vi.fn();
  const cancelled = vi.fn();
  mount(<Button onPointerDown={down} onPointerUp={up} onPointerCancel={cancelled} variant={variant} style={{ '--button-press-offset': '0px' } as React.CSSProperties} onClick={clicked}>按压操作</Button>);
  const target = host!.querySelector('button')!;
  for (const cancel of [true, false]) {
    await settleFeedback(target);
    const before = background(target);
    const rect = target.getBoundingClientRect();
    await startTouch(target);
    try {
      // Sample while the finger is down, rather than only comparing before/after click.
      expect(background(target)).not.toBe(before);
      expect(target.getBoundingClientRect().top).toBe(rect.top);
      expect(clicked).not.toHaveBeenCalled();
      expect(transitionDurationOf(target, 'background-color')).toBe(0);
      expect(transitionDurationOf(target, 'transform')).toBe(0);
    } finally {
      await endTouch(cancel);
    }
    if (!cancel) {
      // A short tap gets a release fade instead of disappearing within one paint.
      expect(transitionDurationOf(target, 'background-color')).toBeGreaterThan(0);
      expect(target.getAnimations().some(animation => animation instanceof CSSTransition && animation.transitionProperty === 'background-color')).toBe(true);
    }
    await settleFeedback(target);
    if (!hasMouseHover()) expect(background(target)).toBe(before);
    expect(clicked).toHaveBeenCalledTimes(cancel ? 0 : 1);
    expect(down).toHaveBeenCalledTimes(cancel ? 1 : 2);
    expect(cancelled).toHaveBeenCalledOnce();
    expect(up).toHaveBeenCalledTimes(cancel ? 0 : 1);
  }
});

test('细条按钮把按下反馈限制在指示条，支持键盘、禁用和取消', async () => {
  const clicked = vi.fn();
  const render = (disabled = false) => <Button variant="indicator" size="stretch" disabled={disabled} onClick={clicked}
    style={{ width: 40, height: 64, '--button-press-offset': '0px', '--button-bg': 'rgb(80, 100, 160)' } as React.CSSProperties}>
    <span data-slot="button-indicator" style={{ width: 5, height: 56 }} />
  </Button>;
  mount(render());
  const target = host!.querySelector('button')!;
  const indicator = target.querySelector<HTMLElement>('[data-slot="button-indicator"]')!;
  await cdp().send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 0, y: 0 });
  await settleFeedback(indicator);
  const idle = background(indicator);
  expect(idle).toBe('rgb(80, 100, 160)');
  expect(background(target)).toBe('rgba(0, 0, 0, 0)');
  await startTouch(target);
  try {
    expect(background(indicator)).not.toBe(idle);
    expect(background(target)).toBe('rgba(0, 0, 0, 0)');
    expect(clicked).not.toHaveBeenCalled();
  } finally { await endTouch(true); }
  await settleFeedback(indicator);
  expect(background(indicator)).toBe(idle);

  target.focus();
  await userEvent.keyboard('[Space>]');
  expect(background(indicator)).not.toBe(idle);
  expect(background(target)).toBe('rgba(0, 0, 0, 0)');
  expect(clicked).not.toHaveBeenCalled();
  await userEvent.keyboard('[/Space]');
  expect(transitionDurationOf(indicator, 'background-color')).toBeGreaterThan(0);
  expect(indicator.getAnimations().some(animation => animation instanceof CSSTransition && animation.transitionProperty === 'background-color')).toBe(true);
  await settleFeedback(indicator);
  expect(background(indicator)).toBe(idle);
  expect(clicked).toHaveBeenCalledOnce();
  expect(target.matches(':focus-visible')).toBe(true);

  act(() => root!.render(render(true)));
  await userEvent.hover(target);
  await settleFeedback(indicator);
  expect(background(indicator)).toBe(idle);
  await startTouch(target);
  try {
    expect(background(indicator)).toBe(idle);
    expect(background(target)).toBe('rgba(0, 0, 0, 0)');
  } finally { await endTouch(); }
  expect(clicked).toHaveBeenCalledOnce();
  await act(async () => {
    await cdp().send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 0, y: 0 });
  });
});

test('细条按钮：配置位移过渡后 transform 保留时长，按压底色仍立即变化', async () => {
  const clicked = vi.fn();
  const render = (className: string, motion: boolean) => <Button
    variant="indicator"
    size="stretch"
    className={className}
    onClick={clicked}
    style={{
      width: 40,
      height: 64,
      '--button-press-offset': '0px',
      '--button-bg': 'rgb(80, 100, 160)',
      ...(motion ? { '--button-indicator-motion-duration': '500ms', '--button-indicator-motion-easing': 'linear' } : {}),
    } as React.CSSProperties}
  >
    <span data-slot="button-indicator" style={{ width: 5, height: 56 }} />
  </Button>;
  mount(<>
    {/* Business styles supply the pressed displacement target; the shared layer owns its timing. */}
    <style>{'button[data-pressing] [data-slot="button-indicator"] { transform: translateX(-8px); }'}</style>
    {render('press-motion', true)}
    {render('press-plain', false)}
  </>);
  const target = host!.querySelector<HTMLButtonElement>('button.press-motion')!;
  const indicator = target.querySelector<HTMLElement>('[data-slot="button-indicator"]')!;
  const plainTarget = host!.querySelector<HTMLButtonElement>('button.press-plain')!;
  const plainIndicator = plainTarget.querySelector<HTMLElement>('[data-slot="button-indicator"]')!;
  await act(async () => { await cdp().send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 0, y: 0 }); });
  await settleFeedback(indicator);
  const idle = background(indicator);
  expect(transitionDurationOf(indicator, 'transform')).toBe(0.5);
  expect(getComputedStyle(indicator).transitionTimingFunction).toMatch('linear');
  // Existing indicator consumers without the variables keep the previous feedback.
  expect(transitionDurationOf(plainIndicator, 'transform')).toBe(0);
  expect(getComputedStyle(plainIndicator).transitionTimingFunction).toMatch('ease-out');
  expect(transitionDurationOf(plainIndicator, 'background-color')).toBeGreaterThan(0);

  await startTouch(target);
  try {
    const pressed = background(indicator);
    expect(pressed).not.toBe(idle);
    // The color only becomes instant; the displacement keeps the configured duration.
    expect(transitionDurationOf(indicator, 'background-color')).toBe(0);
    expect(transitionDurationOf(indicator, 'transform')).toBe(0.5);
    expect(indicator.getAnimations().find(animation => animation instanceof CSSTransition && animation.transitionProperty === 'transform')?.playState).toBe('running');
    // Sampled after one frame and again once the slot settles: the color never travelled with the displacement.
    await settleFeedback(indicator);
    expect(background(indicator)).toBe(pressed);
    expect(new DOMMatrix(getComputedStyle(indicator).transform).m41).toBeCloseTo(-8);
    expect(clicked).not.toHaveBeenCalled();
  } finally { await endTouch(); }
  await settleFeedback(indicator);
  expect(clicked).toHaveBeenCalledOnce();
  expect(transitionDurationOf(indicator, 'transform')).toBe(0.5);
  expect(getComputedStyle(indicator).transform).toBe('none');

  // Without the variables the slot still reacts instantly instead of animating.
  await startTouch(plainTarget);
  try {
    expect(transitionDurationOf(plainIndicator, 'transform')).toBe(0);
    expect(new DOMMatrix(getComputedStyle(plainIndicator).transform).m41).toBeCloseTo(-8);
  } finally { await endTouch(); }
});

test('按压反馈：禁用按钮不会变色或触发点击', async () => {
  const clicked = vi.fn();
  mount(<>{variants.map(variant => <Button key={variant} variant={variant} disabled onClick={clicked}>{variant}</Button>)}</>);
  for (const target of host!.querySelectorAll('button')) {
    const before = background(target);
    await startTouch(target);
    try { expect(background(target)).toBe(before); }
    finally { await endTouch(); }
    await settleFeedback(target);
    expect(background(target)).toBe(before);
  }
  expect(clicked).not.toHaveBeenCalled();
});

test.each(['popover', 'menu'] as const)('按压反馈：%s 入口按住有反馈且锚点不位移', async kind => {
  const clicked = vi.fn();
  const button = <Button variant="ghost" onClick={clicked} />;
  mount(kind === 'popover'
    ? <PopoverRoot open={false}><PopoverTrigger render={button}>浮层入口</PopoverTrigger></PopoverRoot>
    : <DropdownMenu open={false}><DropdownMenuTrigger render={button}>菜单入口</DropdownMenuTrigger></DropdownMenu>);
  const target = host!.querySelector('button')!;
  expect(target.hasAttribute('aria-haspopup')).toBe(true);
  const before = background(target);
  const rect = target.getBoundingClientRect();
  await startTouch(target);
  try {
    expect(background(target)).not.toBe(before);
    expect(target.getBoundingClientRect().toJSON()).toEqual(rect.toJSON());
    expect(clicked).not.toHaveBeenCalled();
  } finally { await endTouch(); }
  expect(clicked).toHaveBeenCalledOnce();
  await settleFeedback(target);
  if (!hasMouseHover()) expect(background(target)).toBe(before);
});

test('按压反馈：列表行的透明背景契约不掩盖主操作与危险操作的按下反馈', async () => {
  const clicked = vi.fn();
  mount(<ListItemRow actions={<Button variant="ghost" data-tone="danger" onClick={clicked}>删除</Button>}>
    <ListItemRowButton onClick={clicked}>列表标题</ListItemRowButton>
  </ListItemRow>);
  for (const target of host!.querySelectorAll('button')) {
    const before = background(target);
    const text = getComputedStyle(target).color;
    await startTouch(target);
    try {
      expect(background(target)).not.toBe(before);
      expect(getComputedStyle(target).color).toBe(text);
      expect(clicked).not.toHaveBeenCalled();
    } finally { await endTouch(true); }
    await settleFeedback(target);
    expect(background(target)).toBe(before);
  }
});

test('按压反馈：键盘 Space 按住变色，松开只提交一次并保留焦点', async () => {
  const clicked = vi.fn();
  mount(<Button variant="neutral" onClick={clicked}>键盘操作</Button>);
  const target = host!.querySelector('button')!;
  target.focus();
  const before = background(target);
  const key = { key: ' ', code: 'Space', windowsVirtualKeyCode: 32 };
  await act(async () => { await cdp().send('Input.dispatchKeyEvent', { type: 'keyDown', ...key }); });
  try {
    expect(background(target)).not.toBe(before);
    expect(clicked).not.toHaveBeenCalled();
  } finally {
    await act(async () => { await cdp().send('Input.dispatchKeyEvent', { type: 'keyUp', ...key }); });
  }
  await settleFeedback(target);
  expect(background(target)).toBe(before);
  expect(clicked).toHaveBeenCalledOnce();
  expect(document.activeElement).toBe(target);
  expect(target.matches(':focus-visible')).toBe(true);
});


test.each(['exit', 'blur', 'disable'] as const)('按压反馈：%s 清除按住反馈且不提前提交', async reason => {
  const clicked = vi.fn();
  const blurred = vi.fn();
  const render = (disabled = false) => <><Button variant="neutral" disabled={disabled} onBlur={blurred} onClick={clicked}>目标</Button><input aria-label="外部焦点" /></>;
  mount(render());
  const target = host!.querySelector('button')!;
  target.focus();
  const before = background(target);
  await startTouch(target);
  try {
    expect(background(target)).not.toBe(before);
    if (reason === 'exit') {
      const rect = target.getBoundingClientRect();
      await act(async () => {
        await cdp().send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: rect.right + 20, y: rect.top + rect.height / 2 }] });
      });
    } else if (reason === 'blur') {
      act(() => host!.querySelector('input')!.focus());
      expect(blurred).toHaveBeenCalledOnce();
    } else {
      act(() => root!.render(render(true)));
      act(() => root!.render(render(false)));
    }
    await settleFeedback(target);
    expect(background(target)).toBe(before);
    expect(clicked).not.toHaveBeenCalled();
  } finally { await endTouch(true); }
});


test.each(['popover', 'notice'] as const)('按压反馈：%s 关闭入口使用公共反馈，不在按下时关闭', async kind => {
  const close = vi.fn();
  mount(kind === 'popover'
    ? <PopoverRoot open onOpenChange={close}><PopoverContent layer="local" initialFocus={false} finalFocus={false}><PopoverTitle>测试浮层</PopoverTitle><PopoverClose aria-label="关闭操作" /></PopoverContent></PopoverRoot>
    : <Notice onDismiss={close} dismissLabel="关闭" dismissAriaLabel="关闭操作">测试通知</Notice>);
  const target = document.querySelector<HTMLButtonElement>('[aria-label="关闭操作"]')!;
  const popup = document.querySelector<HTMLElement>('[data-slot="popover-content"]');
  if (popup) await settleFeedback(popup);
  const before = background(target);
  await startTouch(target);
  try {
    expect(background(target)).not.toBe(before);
    expect(close).not.toHaveBeenCalled();
  } finally { await endTouch(); }
  expect(close).toHaveBeenCalledOnce();
  await settleFeedback(target);
  if (!hasMouseHover()) expect(background(target)).toBe(before);
});
