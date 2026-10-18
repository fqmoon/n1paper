// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act, type CSSProperties } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import '../../style.css';
import { Button } from '../button/Button';
import { PopoverContent, PopoverRoot, PopoverTrigger } from '../popover/Popover';
import { ListItemRow, ListItemRowButton, ListItemRowLabel } from './ListItemRow';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;

function createRow(disabled = false) {
  const host = document.createElement('div');
  document.body.append(host);
  const select = vi.fn();
  const collapse = vi.fn();
  act(() => {
    root = createRoot(host);
    root.render(<>
      <p>行外区域</p>
      <PopoverRoot>
        <ListItemRow
          id="test-row"
          style={{ width: 280, '--control-quiet-bg': 'rgb(20, 30, 40)', '--motion-fast': '0ms' } as CSSProperties}
          menu={<PopoverTrigger aria-label="条目菜单" disabled={disabled} render={<Button variant="ghost" size="icon" />}>⋯</PopoverTrigger>}
          actions={<Button variant="ghost" size="icon" aria-label="折叠条目" onClick={collapse}>⌄</Button>}
        >
          <ListItemRowButton onClick={select}><ListItemRowLabel>条目标题</ListItemRowLabel></ListItemRowButton>
        </ListItemRow>
        <PopoverContent aria-label="条目面板">菜单内容</PopoverContent>
      </PopoverRoot>
    </>);
  });
  const row = host.querySelector<HTMLElement>('#test-row')!;
  const menu = row.querySelector<HTMLButtonElement>('[aria-label="条目菜单"]')!;
  const main = row.querySelector<HTMLButtonElement>('button')!;
  const action = row.querySelector<HTMLButtonElement>('[aria-label="折叠条目"]')!;
  return { row, main, menu, action, select, collapse, menuSlot: menu.parentElement! };
}

afterEach(() => {
  if (root) act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
});

test('整行共享 Hover 底色，桌面菜单按悬停、键盘焦点和浮层打开状态显示', async () => {
  const { row, main, menu, action, menuSlot, select, collapse } = createRow();
  await page.getByText('行外区域', { exact: true }).hover();
  expect(getComputedStyle(menuSlot).opacity).toBe('0');

  for (const name of ['条目标题', '条目菜单', '折叠条目']) {
    await page.getByRole('button', { name, exact: true }).hover();
    expect(getComputedStyle(row).backgroundColor).toBe('rgb(20, 30, 40)');
    expect(getComputedStyle(menuSlot).opacity).toBe('1');
    for (const button of [main, menu, action]) {
      expect(getComputedStyle(button).backgroundColor).toBe('rgba(0, 0, 0, 0)');
    }
  }

  await page.getByText('行外区域', { exact: true }).hover();
  expect(getComputedStyle(menuSlot).opacity).toBe('0');
  await userEvent.keyboard('{Tab}');
  expect(document.activeElement).toBe(main);
  expect(getComputedStyle(menuSlot).opacity).toBe('1');
  await userEvent.keyboard('{Tab}{Enter}');
  await vi.waitFor(() => expect(menu.getAttribute('aria-expanded')).toBe('true'));
  expect(getComputedStyle(menuSlot).opacity).toBe('1');
  expect(select).not.toHaveBeenCalled();
  expect(collapse).not.toHaveBeenCalled();
});

test('禁用菜单也遵循行的显隐规则，并保留独立操作的禁用与焦点反馈', async () => {
  const { main, menu, menuSlot, select, collapse } = createRow(true);
  await page.getByText('行外区域', { exact: true }).hover();
  expect(menu.disabled).toBe(true);
  expect(getComputedStyle(menuSlot).opacity).toBe('0');
  await page.getByRole('button', { name: '条目标题', exact: true }).hover();
  expect(getComputedStyle(menuSlot).opacity).toBe('1');
  expect(getComputedStyle(menu).opacity).toBe('0.5');
  await userEvent.keyboard('{Tab}');
  expect(document.activeElement).toBe(main);
  expect(main.matches(':focus-visible')).toBe(true);
  expect(getComputedStyle(main).outlineStyle).toBe('solid');
  await userEvent.keyboard('{Tab}{Enter}');
  expect(collapse).toHaveBeenCalledOnce();
  expect(select).not.toHaveBeenCalled();
});
