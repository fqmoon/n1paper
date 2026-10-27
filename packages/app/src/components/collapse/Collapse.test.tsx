// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { Button } from '../button/Button';
import { CollapsePanel, CollapseRoot, CollapseToggle } from './Collapse';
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
  vi.restoreAllMocks();
});

function Section({ render }: { render?: boolean } = {}) {
  return <CollapseRoot>
    <CollapseToggle render={render ? <Button variant="disclosure" size="stretch" className="custom-heading" /> : undefined}>
      图层效果
    </CollapseToggle>
    <CollapsePanel>
      <p>面板内容</p>
    </CollapsePanel>
  </CollapseRoot>;
}

function toggle() {
  return host.querySelector<HTMLElement>('[aria-expanded]')!;
}

test('收起时不渲染面板，标题报告展开状态并可切换', async () => {
  act(() => root.render(<Section />));
  expect(toggle().getAttribute('aria-expanded')).toBe('false');
  expect(host.textContent).not.toContain('面板内容');
  // An unmounted panel has nothing to point at, so the association only exists
  // while the content does. The expanded state alone still describes the button.
  expect(toggle().getAttribute('aria-controls')).toBeNull();

  await page.getByRole('button', { name: '图层效果', exact: true }).click();
  await vi.waitFor(() => expect(toggle().getAttribute('aria-expanded')).toBe('true'));
  const controls = toggle().getAttribute('aria-controls');
  expect(controls).toBeTruthy();
  expect(document.getElementById(controls!)).not.toBeNull();
  expect(host.textContent).toContain('面板内容');

  await page.getByRole('button', { name: '图层效果', exact: true }).click();
  await vi.waitFor(() => expect(toggle().getAttribute('aria-expanded')).toBe('false'));
  expect(host.textContent).not.toContain('面板内容');
});

test('键盘 Enter 与 Space 都能切换展开状态', async () => {
  act(() => root.render(<Section />));
  await userEvent.keyboard('{Tab}');
  expect(document.activeElement).toBe(toggle());

  await userEvent.keyboard('{Enter}');
  await vi.waitFor(() => expect(toggle().getAttribute('aria-expanded')).toBe('true'));

  await userEvent.keyboard('[Space]');
  await vi.waitFor(() => expect(toggle().getAttribute('aria-expanded')).toBe('false'));
});

test('展开不改变标题底色，悬停才出现整行静默底色', async () => {
  act(() => root.render(<Section />));
  await page.getByRole('button', { name: '图层效果', exact: true }).click();
  await vi.waitFor(() => expect(toggle().getAttribute('aria-expanded')).toBe('true'));

  // Move the pointer away so the reading is the resting expanded state.
  await page.getByText('面板内容', { exact: true }).hover();
  await vi.waitFor(() => expect(getComputedStyle(toggle()).backgroundColor).toBe('rgba(0, 0, 0, 0)'));

  await page.getByRole('button', { name: '图层效果', exact: true }).hover();
  await vi.waitFor(() => expect(getComputedStyle(toggle()).backgroundColor).toBe('rgb(238, 240, 250)'));
  expect(toggle().getBoundingClientRect().width).toBeGreaterThan(0);
});

test('自定义标题元素接收调用方类名，不附加默认标题样式', () => {
  act(() => root.render(<Section render />));
  const custom = host.querySelector<HTMLElement>('.custom-heading')!;

  expect(custom).toBe(toggle());
  expect(custom.className).not.toContain('toggle');
});
