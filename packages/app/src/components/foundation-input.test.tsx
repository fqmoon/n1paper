// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type {} from '@vitest/browser-playwright';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, expect, test, vi } from 'vitest';
import { cdp, page, userEvent } from 'vitest/browser';

import '../style.css';
import { Button, type ButtonProps } from './button/Button';
import { Notice } from './feedback/Feedback';
import { ListItemRow, ListItemRowButton } from './list-item-row/ListItemRow';
import { NumericControl } from './numeric-control/NumericControl';
import { PopoverClose, PopoverContent, PopoverRoot, PopoverTitle } from './popover/Popover';
import { Switch } from './switch/Switch';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let host: HTMLDivElement | undefined;
const mouseHover = () => matchMedia('(hover: hover) and (pointer: fine)').matches;

beforeAll(() => {
  console.info('[foundation-input]', JSON.stringify({ mouseHover: mouseHover(), maxTouchPoints: navigator.maxTouchPoints, userAgent: navigator.userAgent }));
});

function mount(children: React.ReactNode) {
  host = document.createElement('div');
  host.style.cssText = 'display:grid;gap:8px;padding:8px;max-width:280px';
  document.body.append(host);
  act(() => { root = createRoot(host!); root.render(<><p>行外区域</p>{children}</>); });
}

function colors(element: Element) {
  const style = getComputedStyle(element);
  return [style.backgroundColor, style.color, style.borderColor];
}

async function settleColors(element: Element) {
  await Promise.all(element.getAnimations().map(animation => animation.finished));
}

afterEach(() => {
  if (root) act(() => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
  vi.restoreAllMocks();
});

test.each<ButtonProps['variant']>(['default', 'ghost', 'outline', 'destructive', 'action', 'neutral', 'card'])('%s 的 Hover 颜色只响应精确悬停输入，触摸点击不残留底色', async (variant) => {
  const clicked = vi.fn();
  mount(<Button variant={variant} onClick={clicked}>测试操作</Button>);
  const target = host!.querySelector('button')!;
  await page.getByText('行外区域', { exact: true }).hover();
  await settleColors(target);
  const before = colors(target);
  // A mouse move can still latch :hover in a touch-capability context.
  await page.getByRole('button', { name: '测试操作', exact: true }).hover();
  await settleColors(target);
  if (mouseHover()) expect(colors(target)).not.toEqual(before);
  else expect(colors(target)).toEqual(before);

  const rect = target.getBoundingClientRect();
  await act(async () => {
    await cdp().send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: rect.left + 10, y: rect.top + 10 }] });
    await cdp().send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  });
  await vi.waitFor(() => expect(clicked).toHaveBeenCalledOnce());
  await settleColors(target);
  if (!mouseHover()) expect(colors(target)).toEqual(before);
});

test('危险动作、数值控件、Switch 和关闭按钮共享相同的输入能力边界', async () => {
  mount(<>
    <Button variant="ghost" data-tone="danger">危险操作</Button>
    <NumericControl label="测试数值" value={1} min={0} max={2} normalize={value => value} normalizeInput={value => value}
      dragMode="linear" dragSensitivity={100} step={1} editTitle="输入数值" readTitle={() => '数值提示'} getCurrentValue={() => 1} onChange={() => {}} />
    <Switch aria-label="测试开关" checked onChange={() => {}} />
    <Notice onDismiss={() => {}} dismissLabel="关闭" dismissAriaLabel="关闭通知">测试通知</Notice>
    <PopoverRoot open>
      <PopoverContent layer="local" initialFocus={false} finalFocus={false}>
        <PopoverTitle>测试浮层</PopoverTitle>
        <PopoverClose aria-label="关闭浮层" />
      </PopoverContent>
    </PopoverRoot>
  </>);
  const targets = [
    page.getByRole('button', { name: '危险操作', exact: true }),
    page.getByRole('slider', { name: '测试数值', exact: true }),
    page.getByRole('switch', { name: '测试开关', exact: true }),
    page.getByRole('button', { name: '关闭通知', exact: true }),
    page.getByRole('button', { name: '关闭浮层', exact: true }),
  ];
  for (const target of targets) {
    const element = target.element();
    await page.getByText('行外区域', { exact: true }).hover();
    await settleColors(element);
    const before = colors(element);
    await target.hover();
    await settleColors(element);
    if (mouseHover()) expect(colors(element)).not.toEqual(before);
    else expect(colors(element)).toEqual(before);
  }
  expect(host!.querySelector<HTMLInputElement>('[role="switch"]')!.checked).toBe(true);
});

test('列表触摸入口常显，桌面 Hover、键盘焦点及受控状态保持各自语义', async () => {
  mount(<>
    <ListItemRow menu={<Button size="icon" aria-label="附加菜单">⋯</Button>}>
      <ListItemRowButton>列表标题</ListItemRowButton>
    </ListItemRow>
    <Button variant="ghost" aria-expanded="true">已展开</Button>
    <Button variant="ghost" aria-pressed="true">已选择</Button>
  </>);
  const main = page.getByRole('button', { name: '列表标题', exact: true }).element();
  const row = main.parentElement!;
  const menu = page.getByRole('button', { name: '附加菜单', exact: true }).element().parentElement!;
  await page.getByText('行外区域', { exact: true }).hover();
  await settleColors(row);
  const before = colors(row);
  expect(getComputedStyle(menu).opacity).toBe(mouseHover() ? '0' : '1');
  await page.getByRole('button', { name: '列表标题', exact: true }).hover();
  await settleColors(row);
  if (mouseHover()) expect(colors(row)).not.toEqual(before);
  else expect(colors(row)).toEqual(before);
  expect(getComputedStyle(menu).opacity).toBe('1');
  expect(getComputedStyle(main).backgroundColor).toBe('rgba(0, 0, 0, 0)');
  await page.getByText('行外区域', { exact: true }).hover();
  main.focus();
  await userEvent.keyboard('{Tab}');
  expect(document.activeElement).toBe(menu.firstElementChild);
  expect(document.activeElement!.matches(':focus-visible')).toBe(true);
  expect(getComputedStyle(menu).opacity).toBe('1');
  const expanded = page.getByRole('button', { name: '已展开', exact: true }).element();
  expect(getComputedStyle(expanded).backgroundColor).toBe('rgb(238, 240, 250)');
  expect(page.getByRole('button', { name: '已选择', exact: true }).element().getAttribute('aria-pressed')).toBe('true');
});
