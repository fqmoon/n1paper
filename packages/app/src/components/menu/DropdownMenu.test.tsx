// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { UploadIcon } from 'lucide-react';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { cdp, page, userEvent } from 'vitest/browser';

import '../../style.css';
import { ExternalLinkMark } from '@/components/external-link/ExternalLinkMark';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './DropdownMenu';
import { endTouch, settleFeedback, startTouch } from '@/test-support/input-feedback.helpers';
import { PaperListItemMenu } from '@/paper-list-panel/paper-list-item-menu';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let host: HTMLDivElement | undefined;

async function renderMenu(children: ReactNode, triggerWidth = 32) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(
    <DropdownMenu open modal={false}>
      <DropdownMenuTrigger style={{ width: triggerWidth }}>⋯</DropdownMenuTrigger>
      <DropdownMenuContent aria-label="测试菜单" style={{ transition: 'none' }}>
        {children}
      </DropdownMenuContent>
    </DropdownMenu>,
  ));
  await document.fonts.ready;
  await vi.waitFor(() => expect(document.querySelector('[role="menu"][data-open]')).not.toBeNull());
  const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
  await vi.waitFor(() => expect(getComputedStyle(menu.parentElement!).opacity).toBe('1'));
  return menu;
}

function expectSingleTextLine(element: HTMLElement) {
  const range = document.createRange();
  range.selectNodeContents(element);
  const rects = Array.from(range.getClientRects());
  expect(rects.length).toBeGreaterThan(0);
  // Ellipsis can produce multiple fragments on the same line; wrapping changes their vertical bounds.
  for (const rect of rects) {
    expect(rect.top).toBeCloseTo(rects[0].top, 0);
    expect(rect.bottom).toBeCloseTo(rects[0].bottom, 0);
  }
  return rects[0];
}

test('菜单图标网格只约束行首图标，行尾标记保留自己的尺寸', async () => {
  const menu = await renderMenu(
    <DropdownMenuItem>
      <UploadIcon />
      导入
      <ExternalLinkMark />
    </DropdownMenuItem>,
  );

  const item = menu.querySelector<HTMLElement>('[role="menuitem"]')!;
  const [leading, trailing] = Array.from(item.querySelectorAll('svg'));
  // The leading icon is the row's icon: it takes the menu's own grid size.
  expect(leading!.getBoundingClientRect().width).toBeCloseTo(16, 0);
  // The trailing mark belongs to the label's line, not to that grid: 0.875em of
  // the row's 14px font.
  expect(trailing!.getBoundingClientRect().width).toBeCloseTo(12.25, 1);
});

afterEach(async () => {
  if (root) act(() => root?.unmount());
  root = undefined;
  host?.remove();
  host = undefined;
  await page.viewport(800, 600);
});

test.each(['default', 'destructive'] as const)('%s 菜单项触摸按住立即反馈，取消和松手后恢复且只在点击时执行', async variant => {
  const clicked = vi.fn();
  const menu = await renderMenu(<DropdownMenuItem variant={variant} closeOnClick={false} onClick={clicked}>操作</DropdownMenuItem>);
  const item = menu.querySelector<HTMLElement>('[role="menuitem"]')!;
  await settleFeedback(item);
  const idle = getComputedStyle(item).backgroundColor;
  const textColor = getComputedStyle(item).color;
  for (const cancel of [true, false]) {
    await startTouch(item);
    const held = getComputedStyle(item).backgroundColor;
    try {
      expect(held).not.toBe(idle);
      expect(getComputedStyle(item).color).toBe(textColor);
      expect(parseFloat(getComputedStyle(item).transitionDuration)).toBe(0);
      expect(clicked).not.toHaveBeenCalled();
    } finally { await endTouch(cancel); }
    await settleFeedback(item);
    expect(item.hasAttribute('data-pressing')).toBe(false);
    if (cancel) expect(getComputedStyle(item).backgroundColor).toBe(idle);
    // A completed click may retain Base UI's focus/highlight; only the press shade must clear.
    else expect(getComputedStyle(item).backgroundColor).not.toBe(held);
    expect(clicked).toHaveBeenCalledTimes(cancel ? 0 : 1);
  }
});

test('禁用菜单项没有触摸按下反馈，也不触发动作', async () => {
  const clicked = vi.fn();
  const menu = await renderMenu(<DropdownMenuItem disabled onClick={clicked}>不可用操作</DropdownMenuItem>);
  const item = menu.querySelector<HTMLElement>('[role="menuitem"]')!;
  await settleFeedback(item);
  const idle = getComputedStyle(item).backgroundColor;
  await startTouch(item);
  try { expect(getComputedStyle(item).backgroundColor).toBe(idle); }
  finally { await endTouch(); }
  await settleFeedback(item);
  expect(getComputedStyle(item).backgroundColor).toBe(idle);
  expect(clicked).not.toHaveBeenCalled();
});

test('菜单触摸滚动会清除按下反馈，不执行菜单动作', async () => {
  const clicked = vi.fn();
  const menu = await renderMenu(Array.from({ length: 20 }, (_, index) => (
    <DropdownMenuItem key={index} onClick={clicked}>操作 {index}</DropdownMenuItem>
  )));
  menu.style.maxHeight = '120px';
  const item = menu.querySelectorAll<HTMLElement>('[role="menuitem"]')[2];
  await settleFeedback(item);
  const idle = getComputedStyle(item).backgroundColor;
  const rect = item.getBoundingClientRect();
  await startTouch(item);
  try {
    expect(getComputedStyle(item).backgroundColor).not.toBe(idle);
    await act(async () => {
      for (const offset of [30, 60]) {
        await cdp().send('Input.dispatchTouchEvent', {
          type: 'touchMove', touchPoints: [{ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 - offset }],
        });
      }
    });
    await vi.waitFor(() => expect(menu.scrollTop).toBeGreaterThan(0));
    await settleFeedback(item);
    expect(getComputedStyle(item).backgroundColor).toBe(idle);
    expect(clicked).not.toHaveBeenCalled();
  } finally { await endTouch(); }
  expect(clicked).not.toHaveBeenCalled();
});

test('菜单保留键盘导航、高亮和 Enter/Space 激活', async () => {
  const clicked = vi.fn();
  const menu = await renderMenu(<>
    <DropdownMenuItem closeOnClick={false}>首项</DropdownMenuItem>
    <DropdownMenuItem closeOnClick={false} onClick={clicked}>目标操作</DropdownMenuItem>
  </>);
  const [first, target] = menu.querySelectorAll<HTMLElement>('[role="menuitem"]');
  act(() => first.focus());
  await userEvent.keyboard('[ArrowDown]');
  expect(document.activeElement).toBe(target);
  expect(target.hasAttribute('data-highlighted')).toBe(true);
  await settleFeedback(target);
  expect(getComputedStyle(target).backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
  await userEvent.keyboard('[Enter]');
  await userEvent.keyboard('[Space]');
  expect(clicked).toHaveBeenCalledTimes(2);
});

test('Paper 菜单的普通与删除操作共用触摸反馈，取消不会执行动作', async () => {
  const action = vi.fn();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<PaperListItemMenu paperName="测试文稿" open onOpenChange={action}
    onRename={action} onDuplicate={action} onMoveToTop={action} onExport={action} onDelete={action} />));
  await vi.waitFor(() => expect(document.querySelector('[role="menu"][data-open]')).not.toBeNull());
  const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
  await vi.waitFor(() => expect(getComputedStyle(menu.parentElement!).opacity).toBe('1'));
  await settleFeedback(menu);
  const items = menu.querySelectorAll<HTMLElement>('[role="menuitem"]');
  for (const item of [items[0], items[items.length - 1]]) {
    await settleFeedback(item);
    const idle = getComputedStyle(item).backgroundColor;
    await startTouch(item);
    try {
      expect(getComputedStyle(item).backgroundColor).not.toBe(idle);
      expect(action).not.toHaveBeenCalled();
    } finally { await endTouch(true); }
    await settleFeedback(item);
    expect(getComputedStyle(item).backgroundColor).toBe(idle);
  }
  expect(action).not.toHaveBeenCalled();
  await act(async () => { await cdp().send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 0, y: 0 }); });
});

test.each([800, 180])('菜单项在 %ipx 视口下保持单行，长文字显示省略号且图标完整', async (viewportWidth) => {
  await page.viewport(viewportWidth, 600);
  const longChinese = '这是必须保持在同一行并在空间不足时显示省略号的菜单文字'.repeat(4);
  const longEnglish = 'A long menu label with spaces that must stay on one line '.repeat(4);
  const menu = await renderMenu(<>
    <DropdownMenuItem>应用</DropdownMenuItem>
    <DropdownMenuItem><UploadIcon />{longChinese}</DropdownMenuItem>
    <DropdownMenuItem>{longChinese}</DropdownMenuItem>
    <DropdownMenuItem><UploadIcon />{longEnglish}</DropdownMenuItem>
    <DropdownMenuItem>{longEnglish}</DropdownMenuItem>
  </>);
  const items = Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitem"]'));
  expectSingleTextLine(items[0].querySelector<HTMLElement>('span')!);

  for (const item of items.slice(1)) {
    const label = item.querySelector<HTMLElement>('span')!;
    expectSingleTextLine(label);
    expect(label.scrollHeight).toBeLessThanOrEqual(label.clientHeight);
    expect(label.scrollWidth).toBeGreaterThan(label.clientWidth);
    expect(getComputedStyle(label).textOverflow).toBe('ellipsis');
    expect(getComputedStyle(label).overflowX).toBe('hidden');

    const icon = item.querySelector('svg');
    if (icon) {
      const iconRect = icon.getBoundingClientRect();
      const itemRect = item.getBoundingClientRect();
      expect(iconRect.width).toBeCloseTo(16, 0);
      expect(iconRect.left).toBeGreaterThanOrEqual(itemRect.left);
      expect(iconRect.right).toBeLessThanOrEqual(label.getBoundingClientRect().left);
      expect(iconRect.top).toBeGreaterThanOrEqual(itemRect.top);
      expect(iconRect.bottom).toBeLessThanOrEqual(itemRect.bottom);
    }
  }

  const menuRect = menu.getBoundingClientRect();
  expect(menuRect.width).toBeGreaterThanOrEqual(86);
  expect(menuRect.width).toBeLessThanOrEqual(Math.min(320, viewportWidth));
  expect(menuRect.left).toBeGreaterThanOrEqual(0);
  expect(menuRect.right).toBeLessThanOrEqual(viewportWidth);
});

test.each([16, 24].flatMap((iconSize) => ['删', '删除'].map((text) => ({ iconSize, text }))))('图标为 $iconSize px、文字为「$text」时，最小宽度和右侧半图标留白自动联动', async ({ iconSize, text }) => {
  await page.viewport(800, 600);
  const menu = await renderMenu(<DropdownMenuItem><UploadIcon />{text}</DropdownMenuItem>);
  const item = menu.querySelector<HTMLElement>('[role="menuitem"]')!;
  const icon = item.querySelector('svg')!;
  const initialWidth = menu.getBoundingClientRect().width;
  const initialIconSize = icon.getBoundingClientRect().width;
  menu.style.setProperty('--menu-icon-size', `${iconSize}px`);
  expect(icon.getBoundingClientRect().width).toBeCloseTo(iconSize, 0);
  expect(icon.getBoundingClientRect().height).toBeCloseTo(iconSize, 0);
  expect(menu.getBoundingClientRect().width - initialWidth).toBeCloseTo((iconSize - initialIconSize) * 1.5, 0);
  const itemStyle = getComputedStyle(item);
  const menuStyle = getComputedStyle(menu);
  const probe = document.createElement('span');
  probe.textContent = '删除';
  probe.style.cssText = 'position: fixed; visibility: hidden; white-space: nowrap;';
  probe.style.font = itemStyle.font;
  host!.append(probe);

  const minimumWidth = icon.getBoundingClientRect().width + probe.getBoundingClientRect().width
    + parseFloat(itemStyle.columnGap)
    + parseFloat(itemStyle.paddingLeft) + parseFloat(itemStyle.paddingRight)
    + parseFloat(menuStyle.paddingLeft) + parseFloat(menuStyle.paddingRight)
    + parseFloat(menuStyle.borderLeftWidth) + parseFloat(menuStyle.borderRightWidth);
  const menuRect = menu.getBoundingClientRect();
  expect(menuRect.width).toBeCloseTo(minimumWidth, 0);

  const label = item.querySelector<HTMLElement>('span')!;
  const textRect = expectSingleTextLine(label);
  expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
  const leftSpace = icon.getBoundingClientRect().left - menuRect.left;
  const rightSpace = menuRect.right - textRect.right;
  const extraRightSpace = icon.getBoundingClientRect().width / 2;
  expect(parseFloat(itemStyle.paddingRight) - parseFloat(itemStyle.paddingLeft)).toBeCloseTo(extraRightSpace, 0);
  if (text === '删除') {
    expect(rightSpace - leftSpace).toBeCloseTo(extraRightSpace, 0);
  } else {
    expect(rightSpace - leftSpace).toBeGreaterThan(extraRightSpace);
  }
});

test.each([32, 480])('菜单按内容撑开而不跟随 %ipx 触发元素，普通文字完整显示且不跨行', async (triggerWidth) => {
  await page.viewport(800, 600);
  const menu = await renderMenu(<>
    <DropdownMenuItem><UploadIcon />导入 Paper</DropdownMenuItem>
    <DropdownMenuItem><UploadIcon />导入 Paper 文件到当前工作区</DropdownMenuItem>
  </>, triggerWidth);
  const menuRect = menu.getBoundingClientRect();
  expect(menuRect.width).toBeGreaterThan(86);
  expect(menuRect.width).toBeLessThanOrEqual(320);
  expect(Math.abs(menuRect.width - triggerWidth)).toBeGreaterThan(1);

  for (const item of menu.querySelectorAll<HTMLElement>('[role="menuitem"]')) {
    const label = item.querySelector<HTMLElement>('span')!;
    expectSingleTextLine(label);
    expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
  }
});
