// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import { Button, type ButtonProps } from './Button';
import '../../style.css';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const variants: Array<{ variant: ButtonProps['variant']; hoverColor: string }> = [
  { variant: 'default', hoverColor: 'rgb(95, 111, 183)' },
  { variant: 'neutral', hoverColor: 'rgba(0, 0, 0, 0.1)' },
  { variant: 'ghost', hoverColor: 'rgb(238, 240, 250)' },
  { variant: 'outline', hoverColor: 'rgb(238, 240, 250)' },
  { variant: 'destructive', hoverColor: 'rgba(198, 50, 54, 0.22)' },
  { variant: 'action', hoverColor: 'rgb(238, 240, 250)' },
  { variant: 'disclosure', hoverColor: 'rgb(238, 240, 250)' },
];

test.each(variants)('$variant buttons show hover feedback only while enabled', async ({ variant, hoverColor }) => {
  act(() => root.render(<>
    <Button variant={variant} disabled>禁用操作</Button>
    <Button variant={variant}>可用操作</Button>
  </>));
  await page.getByRole('button', { name: '可用操作', exact: true }).hover();
  const enabled = host.querySelector('button:not(:disabled)')!;
  await vi.waitFor(() => expect(getComputedStyle(enabled).backgroundColor).toBe(hoverColor));

  const disabled = host.querySelector('button:disabled')!;
  expect(disabled.matches(':hover')).toBe(false);
  const before = getComputedStyle(disabled).backgroundColor;
  await page.getByRole('button', { name: '禁用操作', exact: true }).hover();
  expect(disabled.matches(':hover')).toBe(true);
  // Wait past the background transition so a forbidden hover color cannot pass
  // merely because the browser has not painted the transition yet.
  await Promise.all(disabled.getAnimations().map(animation => animation.finished));
  expect(getComputedStyle(disabled).backgroundColor).toBe(before);
});

test('ghost buttons retain transparent backgrounds and inherited text in both sizes', async () => {
  act(() => root.render(<div style={{ color: 'rgb(12, 34, 56)' }}>
    <p>按钮尺寸检查</p>
    <Button variant="ghost">文本操作</Button>
    <Button variant="ghost" size="icon" aria-label="图标操作">×</Button>
  </div>));
  await page.getByText('按钮尺寸检查', { exact: true }).hover();
  const [regular, icon] = host.querySelectorAll('button');
  await Promise.all([regular, icon].flatMap(button => button.getAnimations().map(animation => animation.finished)));
  for (const button of [regular, icon]) {
    expect(getComputedStyle(button).backgroundColor).toBe('rgba(0, 0, 0, 0)');
    expect(getComputedStyle(button).color).toBe('rgb(12, 34, 56)');
    expect(getComputedStyle(button).height).toBe('32px');
  }
  expect(getComputedStyle(regular).paddingInlineStart).toBe('10px');
  expect(getComputedStyle(icon).width).toBe('32px');
  expect(getComputedStyle(icon).paddingInlineStart).toBe('0px');
});

test('card hover preserves the preview surface and highlights only enabled cards', async () => {
  act(() => root.render(<>
    <p>卡片外区域</p>
    <Button variant="card" size="stretch">预览卡片</Button>
    <Button variant="card" size="stretch" disabled>禁用卡片</Button>
  </>));
  const [card, disabled] = host.querySelectorAll('button');
  await page.getByText('卡片外区域').hover();
  const surface = getComputedStyle(card).backgroundColor;
  const disabledBorder = getComputedStyle(disabled).borderColor;
  await page.getByRole('button', { name: '预览卡片', exact: true }).hover();
  await vi.waitFor(() => expect(getComputedStyle(card).borderColor).toBe('rgb(111, 127, 199)'));
  expect(getComputedStyle(card).backgroundColor).toBe(surface);
  await page.getByRole('button', { name: '禁用卡片', exact: true }).hover();
  await Promise.all(disabled.getAnimations().map(animation => animation.finished));
  expect(getComputedStyle(disabled).borderColor).toBe(disabledBorder);
  expect(getComputedStyle(disabled).boxShadow).toBe('none');
});
