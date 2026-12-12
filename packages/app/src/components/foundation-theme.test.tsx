// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';

import { Button } from './button/Button';
import { Input } from './input/Input';
import { NumericControl } from './numeric-control/NumericControl';
import { Switch } from './switch/Switch';
import { SelectionGroup, SelectionGroupItem } from './selection-group/SelectionGroup';
import { DialogRoot, DialogContent, DialogTitle } from './dialog/Dialog';
import { AlertDialog, AlertDialogContent, AlertDialogTitle } from './dialog/AlertDialog';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from './menu/DropdownMenu';
import { PopoverRoot, PopoverTrigger, PopoverContent, PopoverTitle } from './popover/Popover';
import { InlineFeedback, Notice, Status } from './feedback/Feedback';
import { OverlayStackProvider } from './overlay/OverlayStack';
import toolbarStyles from '../toolbar/toolbar.module.css';
import '../style.css';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let host: HTMLDivElement | undefined;
let previousTheme: string | null;

function theme() {
  previousTheme = document.documentElement.getAttribute('style');
  const tokens: Record<string, string> = {
    '--surface-bg': 'rgb(21, 31, 41)',
    '--surface-bg-solid': 'rgb(21, 31, 41)',
    '--surface-border': 'rgb(81, 91, 101)',
    '--text-primary': 'rgb(201, 211, 221)',
    '--text-secondary': 'rgb(151, 161, 171)',
    '--control-bg': 'rgb(41, 51, 61)',
    '--control-fg': 'rgb(231, 241, 251)',
    '--control-selected-bg': 'rgb(101, 111, 121)',
    '--danger-fg': 'rgb(221, 81, 91)',
    '--warning-bg': 'rgb(61, 51, 21)',
    '--warning-fg': 'rgb(241, 211, 141)',
    '--radius-control': '13px',
    '--radius-panel': '19px',
    '--shadow-popover': 'rgb(1, 2, 3) 0px 7px 17px 0px',
  };
  for (const [name, value] of Object.entries(tokens)) document.documentElement.style.setProperty(name, value);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
}

function css(selector: string) {
  const element = document.querySelector(selector);
  expect(element, selector).not.toBeNull();
  return getComputedStyle(element!);
}

afterEach(() => {
  if (root) act(() => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
  if (previousTheme == null) document.documentElement.removeAttribute('style');
  else document.documentElement.setAttribute('style', previousTheme);
  vi.restoreAllMocks();
});

test('temporary theme changes controls and feedback without feature CSS', () => {
  theme();
  act(() => root!.render(<>
    <Button id="theme-button">操作</Button>
    <Input id="theme-input" aria-label="文本" />
    <NumericControl id="theme-number" label="数值" value={1} min={0} max={2} normalize={(value) => value} normalizeInput={(value) => value} dragMode="linear" dragSensitivity={100} step={1} editTitle="输入数值" readTitle={() => '数值提示'} getCurrentValue={() => 1} onChange={() => {}} />
    <Switch id="theme-switch" aria-label="布尔" checked onChange={() => {}} />
    <InlineFeedback id="theme-feedback">局部失败</InlineFeedback>
    <Notice id="theme-notice">区域警告</Notice>
    <Notice id="theme-inline-notice" appearance="inline">内嵌警告</Notice>
    <Status id="theme-status" visible>已保存</Status>
    <Status id="theme-inline-status" appearance="inline" tone="error" visible>应用失败</Status>
    <div id="theme-tools" className={toolbarStyles.toolbar}>
      <SelectionGroup id="theme-tool-group" className={toolbarStyles.switchGroup} aria-label="工具" value="tool" onValueChange={() => {}}>
        <SelectionGroupItem value="tool" id="theme-selected-tool" className={toolbarStyles.switchButton}>工具</SelectionGroupItem>
      </SelectionGroup>
    </div>
  </>));
  expect(css('#theme-button').backgroundColor).toBe('rgb(41, 51, 61)');
  expect(css('#theme-button').color).toBe('rgb(231, 241, 251)');
  expect(css('#theme-button').borderRadius).toBe('13px');
  expect(css('#theme-input').backgroundColor).toBe('rgb(21, 31, 41)');
  expect(css('#theme-input').borderColor).toBe('rgb(81, 91, 101)');
  expect(css('#theme-number').color).toBe('rgb(151, 161, 171)');
  expect(css('#theme-number').borderRadius).toBe(css('#theme-button').borderRadius);
  expect(css('#theme-switch').backgroundColor).toBe('rgb(41, 51, 61)');
  expect(css('#theme-feedback').color).toBe('rgb(221, 81, 91)');
  expect(css('#theme-notice').backgroundColor).toBe('rgb(61, 51, 21)');
  expect(css('#theme-notice').color).toBe('rgb(241, 211, 141)');
  expect(css('#theme-notice').boxShadow).toContain('rgb(1, 2, 3)');
  expect(css('#theme-inline-notice').backgroundColor).toBe('rgb(61, 51, 21)');
  expect(css('#theme-inline-notice').color).toBe('rgb(241, 211, 141)');
  expect(css('#theme-inline-notice').boxShadow).toBe('none');
  expect(css('#theme-status').backgroundColor).toBe('rgb(21, 31, 41)');
  expect(css('#theme-status').padding).toBe('10px 14px');
  expect(css('#theme-status').boxShadow).toContain('rgb(1, 2, 3)');
  expect(css('#theme-inline-status').backgroundColor).toBe('rgba(0, 0, 0, 0)');
  expect(css('#theme-inline-status').color).toBe('rgb(221, 81, 91)');
  expect(css('#theme-tools').backgroundColor).toBe('rgb(21, 31, 41)');
  expect(css('#theme-tools').borderColor).toBe('rgb(81, 91, 101)');
  expect(css('#theme-tool-group [data-slot="selection-indicator"]').backgroundColor).toBe('rgb(101, 111, 121)');
  expect(css('#theme-selected-tool').backgroundColor).toBe('rgba(0, 0, 0, 0)');
  const group = document.querySelector<HTMLElement>('#theme-tool-group')!;
  const tool = document.querySelector<HTMLElement>('#theme-selected-tool')!;
  const inset = tool.getBoundingClientRect().left - group.getBoundingClientRect().left;
  expect(parseFloat(getComputedStyle(tool).borderTopLeftRadius) + inset)
    .toBeCloseTo(parseFloat(getComputedStyle(group).borderTopLeftRadius));
});

test('temporary theme reaches portal surfaces including nested menu and popover', async () => {
  theme();
  act(() => root!.render(<OverlayStackProvider>
    <DialogRoot open>
      <DialogContent initialFocus={false} finalFocus={false} id="theme-dialog">
        <DialogTitle>主题验证</DialogTitle>
        <PopoverRoot open>
          <PopoverTrigger>颜色</PopoverTrigger>
          <PopoverContent layer="stack" initialFocus={false} finalFocus={false} id="theme-popover">
            <PopoverTitle>颜色面板</PopoverTitle>
            <DropdownMenu open modal={false}>
              <DropdownMenuTrigger>菜单</DropdownMenuTrigger>
              <DropdownMenuContent finalFocus={false} id="theme-menu">
                <DropdownMenuItem id="theme-menu-item">操作</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </PopoverContent>
        </PopoverRoot>
      </DialogContent>
    </DialogRoot>
  </OverlayStackProvider>));
  await vi.waitFor(() => expect(document.querySelector('#theme-menu')).not.toBeNull());
  for (const selector of ['#theme-dialog', '#theme-popover', '#theme-menu']) {
    expect(css(selector).backgroundColor, selector).toBe('rgb(21, 31, 41)');
    expect(css(selector).borderColor, selector).toBe('rgb(81, 91, 101)');
    expect(css(selector).color, selector).toBe('rgb(201, 211, 221)');
  }
  expect(css('#theme-dialog').borderRadius).toBe('19px');
  expect(css('#theme-menu').borderRadius).toBe('19px');
  expect(css('#theme-popover').boxShadow).toContain('rgb(1, 2, 3)');

  // Portal items follow the surface geometry, independently of the control radius.
  const menu = document.querySelector<HTMLElement>('#theme-menu')!;
  const item = document.querySelector<HTMLElement>('#theme-menu-item')!;
  for (const [padding, border] of [[4, 1], [8, 3]]) {
    menu.style.setProperty('--menu-padding', `${padding}px`);
    menu.style.setProperty('--menu-border-width', `${border}px`);
    const inset = item.getBoundingClientRect().left - menu.getBoundingClientRect().left;
    expect(parseFloat(getComputedStyle(item).borderTopLeftRadius) + inset)
      .toBeCloseTo(parseFloat(getComputedStyle(menu).borderTopLeftRadius));
  }
  menu.style.setProperty('--radius-panel', '2px');
  expect(getComputedStyle(item).borderTopLeftRadius).toBe('0px');
});

test('confirmation surface consumes the same theme while retaining alert-dialog semantics', async () => {
  theme();
  act(() => root!.render(<OverlayStackProvider><AlertDialog open>
    <AlertDialogContent initialFocus={false} finalFocus={false} id="theme-confirmation">
      <AlertDialogTitle>确认操作</AlertDialogTitle>
    </AlertDialogContent>
  </AlertDialog></OverlayStackProvider>));
  await vi.waitFor(() => expect(document.querySelector('#theme-confirmation')).not.toBeNull());
  expect(document.querySelector('#theme-confirmation')?.getAttribute('role')).toBe('alertdialog');
  expect(css('#theme-confirmation').backgroundColor).toBe('rgb(21, 31, 41)');
  expect(css('#theme-confirmation').color).toBe('rgb(201, 211, 221)');
  expect(css('#theme-confirmation').borderRadius).toBe('19px');
});
