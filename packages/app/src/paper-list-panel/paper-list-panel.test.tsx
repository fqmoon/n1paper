// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import '../style.css';
import { OverlayStackProvider } from '@/components/overlay/OverlayStack';
import { initLocale } from '@/i18n/i18n';
import { PaperListPanel } from './paper-list-panel';
import type { PaperListEntry } from '../paper-workspace/contracts';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let reactRoot: Root | undefined;
let renderList: ((papers: PaperListEntry[], currentPaperId: string | null, options?: {
  actionsDisabled?: boolean;
  navigationDisabled?: boolean;
}) => void) | undefined;

afterEach(async () => {
  if (reactRoot) act(() => reactRoot?.unmount());
  reactRoot = undefined;
  renderList = undefined;
  vi.restoreAllMocks();
  document.body.replaceChildren();
  await page.viewport(414, 896);
});

function createList(inSidebar = false) {
  let root: HTMLElement;
  if (inSidebar) {
    document.body.innerHTML = `
      <div id="app-shell" class="app-shell sidebar-open">
        <aside class="sidebar" data-mode="overlay" aria-label="工作区侧栏">
          <div class="sidebar-header"><h2>-1paper</h2><button type="button" aria-label="关闭侧栏"></button></div>
          <div class="sidebar-content"><div class="paper-list-panel" id="paper-list-root"></div></div>
          <div class="sidebar-footer"><a href="https://github.com/fqmoon/n1paper" aria-label="仓库"></a><button type="button" aria-label="设置"></button></div>
        </aside>
        <main class="main"><header class="topbar"></header><div class="canvas-area"></div></main>
      </div>
    `;
    root = document.querySelector<HTMLElement>('#paper-list-root')!;
  } else {
    root = document.createElement('div');
    document.body.append(root);
  }
  const onSelect = vi.fn();
  const onCreate = vi.fn();
  const onImport = vi.fn();
  const onClearWorkspace = vi.fn();
  const onRename = vi.fn();
  const onDuplicate = vi.fn();
  const onMoveToTop = vi.fn();
  const onCreateLogoPaper = vi.fn();
  const onExport = vi.fn();
  const onExportWorkspace = vi.fn(async () => {});
  const onDelete = vi.fn();
  reactRoot = createRoot(root);
  renderList = (papers, currentPaperId, options = {}) => {
    reactRoot?.render(
      <OverlayStackProvider>
        <PaperListPanel
          {...options}
          papers={papers}
          currentPaperId={currentPaperId}
          onSelect={onSelect}
          onCreate={onCreate}
          onCreateLogoPaper={onCreateLogoPaper}
          onImport={onImport}
          onClearWorkspace={onClearWorkspace}
          onRename={onRename}
          onDuplicate={onDuplicate}
          onMoveToTop={onMoveToTop}
          onExport={onExport}
          onExportWorkspace={onExportWorkspace}
          onDelete={onDelete}
        />
      </OverlayStackProvider>,
    );
  };
  return { root, onSelect, onCreate, onCreateLogoPaper, onImport, onClearWorkspace, onRename, onDuplicate, onMoveToTop, onExport, onExportWorkspace, onDelete };
}

function expectWithinViewport(element: HTMLElement) {
  const rect = element.getBoundingClientRect();
  expect(rect.width).toBeGreaterThan(0);
  expect(rect.height).toBeGreaterThan(0);
  expect(rect.left).toBeGreaterThanOrEqual(0);
  expect(rect.right).toBeLessThanOrEqual(window.innerWidth);
  expect(rect.top).toBeGreaterThanOrEqual(0);
  expect(rect.bottom).toBeLessThanOrEqual(window.innerHeight);
}

function expectHitTarget(element: HTMLElement) {
  expectWithinViewport(element);
  const rect = element.getBoundingClientRect();
  const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
  expect(hit && (hit === element || element.contains(hit))).toBe(true);
}

test('renders papers and marks the current paper', () => {
  const { root } = createList();
  act(() => renderList?.([
    { id: 'one', name: 'Paper <one>' },
    { id: 'two', name: 'Paper two' },
  ], 'two'));

  const buttons = root.querySelectorAll<HTMLButtonElement>('[data-paper-id]');
  expect(buttons).toHaveLength(2);
  expect(buttons[0].textContent).toBe('Paper <one>');
  expect(buttons[0].querySelector('script')).toBeNull();
  expect(buttons[1].getAttribute('aria-current')).toBe('true');
});

test('dispatches select and create actions without accumulating render listeners', () => {
  const { root, onSelect, onCreate } = createList();
  act(() => renderList?.([{ id: 'one', name: 'One' }], 'one'));
  act(() => renderList?.([{ id: 'two', name: 'Two' }], 'two'));

  root.querySelector<HTMLButtonElement>('[data-paper-id]')?.click();
  Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === '新建')?.click();

  expect(onSelect).toHaveBeenCalledOnce();
  expect(onSelect).toHaveBeenCalledWith('two');
  expect(onCreate).toHaveBeenCalledOnce();
});

test('disables all Paper operations while loading', () => {
  const { root, onSelect, onCreate } = createList();
  act(() => renderList?.([
    { id: 'one', name: 'One' },
    { id: 'two', name: 'Two' },
  ], 'one', { actionsDisabled: true, navigationDisabled: true }));

  const create = Array.from(root.querySelectorAll<HTMLButtonElement>('button'))
    .find((button) => button.textContent === '新建')!;
  expect(create.disabled).toBe(true);
  expect(Array.from(root.querySelectorAll<HTMLButtonElement>('[data-paper-id]')).every((button) => button.disabled)).toBe(true);
  expect(Array.from(root.querySelectorAll<HTMLButtonElement>('[aria-label$="的菜单"]')).every((button) => button.disabled)).toBe(true);
  expect(root.querySelector<HTMLButtonElement>('[aria-label="Workspace 菜单"]')?.disabled).toBe(true);

  root.querySelector<HTMLButtonElement>('[data-paper-id="two"]')?.click();
  create.click();
  expect(onSelect).not.toHaveBeenCalled();
  expect(onCreate).not.toHaveBeenCalled();
});

test('keeps only Paper selection and creation available in recovery mode', () => {
  const { root, onSelect, onCreate } = createList();
  act(() => renderList?.([
    { id: 'one', name: 'One' },
    { id: 'two', name: 'Two' },
  ], 'one', { actionsDisabled: true }));

  const create = Array.from(root.querySelectorAll<HTMLButtonElement>('button'))
    .find((button) => button.textContent === '新建')!;
  expect(create.disabled).toBe(false);
  expect(Array.from(root.querySelectorAll<HTMLButtonElement>('[data-paper-id]')).every((button) => !button.disabled)).toBe(true);
  expect(Array.from(root.querySelectorAll<HTMLButtonElement>('[aria-label$="的菜单"]')).every((button) => button.disabled)).toBe(true);
  expect(root.querySelector<HTMLButtonElement>('[aria-label="Workspace 菜单"]')?.disabled).toBe(true);

  root.querySelector<HTMLButtonElement>('[data-paper-id="two"]')?.click();
  create.click();
  expect(onSelect).toHaveBeenCalledWith('two');
  expect(onCreate).toHaveBeenCalledOnce();
});

test('creates a Logo Paper from the Workspace menu', () => {
  const { root, onCreateLogoPaper } = createList();
  act(() => renderList?.([], null));

  act(() => root.querySelector<HTMLButtonElement>('[aria-label="Workspace 菜单"]')?.click());
  const logoItem = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]'))
    .find((item) => item.textContent === '新建 Logo Paper');
  expect(logoItem).toBeDefined();
  act(() => logoItem?.click());

  expect(onCreateLogoPaper).toHaveBeenCalledOnce();
});

test('imports a selected file from the Workspace menu and ignores a cancelled selection', () => {
  const { root, onImport } = createList();
  act(() => renderList?.([], null));

  const menuButton = root.querySelector<HTMLButtonElement>('[aria-label="Workspace 菜单"]');
  expect(menuButton).not.toBeNull();
  act(() => menuButton?.click());
  const importButton = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]'))
    .find((item) => item.textContent === '导入 Paper');
  expect(importButton).toBeDefined();

  const input = root.querySelector<HTMLInputElement>('input[type="file"]')!;
  const file = new File([new Uint8Array([1])], 'imported.n1paper');
  act(() => {
    Object.defineProperty(input, 'files', { configurable: true, value: [file] });
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(onImport).toHaveBeenCalledWith(file);
  expect(input.value).toBe('');

  act(() => {
    Object.defineProperty(input, 'files', { configurable: true, value: [] });
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(onImport).toHaveBeenCalledOnce();
});

test('requires an exact confirmation before clearing the Workspace', () => {
  const { root, onClearWorkspace } = createList();
  act(() => renderList?.([], null));

  act(() => root.querySelector<HTMLButtonElement>('[aria-label="Workspace 菜单"]')?.click());
  const clearItem = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]'))
    .find((item) => item.textContent === '清空工作区');
  act(() => clearItem?.click());

  const dialog = document.querySelector('[role="alertdialog"]');
  expect(dialog?.textContent).toContain('请输入“清空工作区”以确认。');
  const input = document.querySelector<HTMLInputElement>('[aria-label="确认清空工作区"]')!;
  const confirm = Array.from(document.querySelectorAll<HTMLButtonElement>('button'))
    .find((button) => button.textContent === '确认' && button.closest('[role="alertdialog"]'))!;
  expect(confirm.disabled).toBe(true);

  const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  act(() => {
    valueSetter?.call(input, ' 清空工作区');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(confirm.disabled).toBe(true);

  act(() => {
    valueSetter?.call(input, '清空工作区');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(confirm.disabled).toBe(false);
  act(() => confirm.click());
  expect(onClearWorkspace).toHaveBeenCalledOnce();
});

test('opens only one item menu and closes it with Escape or an outside pointer', async () => {
  const { root, onSelect } = createList();
  act(() => renderList?.([
    { id: 'one', name: 'One' },
    { id: 'two', name: 'Two' },
  ], 'one'));

  const menuButtons = root.querySelectorAll<HTMLButtonElement>('[aria-label$="的菜单"]');
  act(() => menuButtons[0].click());
  expect(document.querySelector('[role="menu"][data-open]')?.getAttribute('aria-label')).toBe('One 操作');
  expect(onSelect).not.toHaveBeenCalled();

  act(() => menuButtons[1].click());
  expect(document.querySelectorAll('[role="menu"][data-open]')).toHaveLength(1);
  expect(document.querySelector('[role="menu"][data-open]')?.getAttribute('aria-label')).toBe('Two 操作');

  act(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
  expect(document.querySelector('[role="menu"][data-open]')).toBeNull();
  await act(() => new Promise((resolve) => setTimeout(resolve, 150)));
  expect(document.activeElement).toBe(menuButtons[1]);

  act(() => menuButtons[0].click());
  act(() => document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
  expect(document.querySelector('[role="menu"][data-open]')).toBeNull();
});

test('exports the Paper represented by its menu item', () => {
  const { root, onExport } = createList();
  act(() => renderList?.([
    { id: 'one', name: 'One' },
    { id: 'two', name: 'Two' },
  ], 'one'));

  const menuButtons = root.querySelectorAll<HTMLButtonElement>('[aria-label$="的菜单"]');
  act(() => menuButtons[1].click());
  const exportButton = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]'))
    .find((button) => button.textContent === '导出');
  act(() => exportButton?.click());

  expect(onExport).toHaveBeenCalledWith('two', 'Two');
});

test('moves the Paper represented by its menu item to the top', () => {
  const { root, onMoveToTop } = createList();
  act(() => renderList?.([
    { id: 'one', name: 'One' },
    { id: 'two', name: 'Two' },
  ], 'one'));

  const menuButtons = root.querySelectorAll<HTMLButtonElement>('[aria-label$="的菜单"]');
  act(() => menuButtons[1].click());
  const moveToTopButton = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]'))
    .find((button) => button.textContent === '置顶');
  act(() => moveToTopButton?.click());

  expect(onMoveToTop).toHaveBeenCalledWith('two');
});

test('renders the updated Paper order', () => {
  const { root } = createList();
  act(() => renderList?.([
    { id: 'one', name: 'One' },
    { id: 'two', name: 'Two' },
  ], 'one'));
  act(() => renderList?.([
    { id: 'two', name: 'Two' },
    { id: 'one', name: 'One' },
  ], 'one'));

  expect(Array.from(root.querySelectorAll('[data-paper-id]')).map((element) => element.getAttribute('data-paper-id')))
    .toEqual(['two', 'one']);
});

test('renames inline, trims the name, rejects an empty name, and supports cancel', () => {
  const { root, onRename } = createList();
  act(() => renderList?.([{ id: 'one', name: 'One' }], 'one'));

  const openRenameEditor = () => {
    act(() => root.querySelector<HTMLButtonElement>('[aria-label$="的菜单"]')?.click());
    const renameButton = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]'))
      .find((button) => button.textContent === '重命名');
    act(() => renameButton?.click());
    return root.querySelector<HTMLInputElement>('[aria-label^="重命名 "]');
  };
  const setInputValue = (input: HTMLInputElement, value: string) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };

  let input = openRenameEditor();
  expect(input?.value).toBe('One');
  act(() => {
    setInputValue(input!, '  Revised  ');
    input?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
  expect(onRename).toHaveBeenCalledWith('one', 'Revised');

  input = openRenameEditor();
  act(() => {
    setInputValue(input!, '  Blurred  ');
    input?.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  });
  expect(onRename).toHaveBeenLastCalledWith('one', 'Blurred');

  input = openRenameEditor();
  act(() => {
    setInputValue(input!, '   ');
    input?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
  expect(onRename).toHaveBeenCalledTimes(2);
  expect(root.querySelector('[aria-label^="重命名 "]')?.getAttribute('aria-invalid')).toBe('true');

  act(() => input?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  expect(root.querySelector('[aria-label^="重命名 "]')).toBeNull();
});

test('confirms deletion with an alert dialog before dispatching it', () => {
  const { root, onDelete } = createList();
  act(() => renderList?.([{ id: 'one', name: 'One' }], 'one'));

  const clickDelete = () => {
    act(() => root.querySelector<HTMLButtonElement>('[aria-label$="的菜单"]')?.click());
    const deleteButton = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]'))
      .find((button) => button.textContent === '删除');
    act(() => deleteButton?.click());
  };
  clickDelete();
  expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain('删除“One”？');
  const cancelButton = Array.from(document.querySelectorAll<HTMLButtonElement>('button'))
    .find((button) => button.textContent === '取消');
  act(() => cancelButton?.click());
  expect(onDelete).not.toHaveBeenCalled();

  clickDelete();
  const confirmButton = Array.from(document.querySelectorAll<HTMLButtonElement>('button'))
    .find((button) => button.textContent === '确认' && button.closest('[role="alertdialog"]'));
  act(() => confirmButton?.click());
  expect(onDelete).toHaveBeenCalledWith('one');
  expect(document.querySelector('[role="alertdialog"]')?.hasAttribute('data-closed')).toBe(true);
});

test('fits Paper rows, item menu, and inline rename in a 360px sidebar', async () => {
  await page.viewport(360, 800);
  const { root } = createList(true);
  const sidebar = document.querySelector<HTMLElement>('.sidebar')!;
  const longName = 'A very long Paper name that must remain clipped within the narrow workspace sidebar';
  act(() => renderList?.([{ id: 'paper', name: longName }], 'paper'));

  const shell = document.querySelector<HTMLElement>('#app-shell')!;
  expect(shell.getBoundingClientRect().width).toBe(360);
  expect(sidebar.getBoundingClientRect().right).toBeLessThanOrEqual(360);
  const row = root.querySelector<HTMLElement>('[data-paper-id="paper"]')!.parentElement!;
  const paperButton = root.querySelector<HTMLButtonElement>('[data-paper-id="paper"]')!;
  const menuButton = root.querySelector<HTMLButtonElement>('[aria-label$="的菜单"]')!;
  [row, paperButton, menuButton].forEach(expectHitTarget);

  act(() => menuButton.click());
  const menu = document.querySelector<HTMLElement>('[role="menu"][data-open]')!;
  expectWithinViewport(menu);
  const menuItems = Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitem"]'));
  expect(menuItems.length).toBeGreaterThan(0);
  menuItems.forEach(expectHitTarget);
  const renameItem = menuItems.find((item) => item.textContent === '重命名')!;
  act(() => renameItem.click());

  const renameInput = root.querySelector<HTMLInputElement>('[aria-label^="重命名 "]')!;
  expectHitTarget(renameInput);
});

test('keeps the Workspace menu and clear confirmation usable in the 360px sidebar', async () => {
  await page.viewport(360, 800);
  const { root } = createList(true);
  act(() => renderList?.([], null));

  const create = Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent?.trim() === '新建')!;
  const workspaceButton = root.querySelector<HTMLButtonElement>('[aria-label="Workspace 菜单"]')!;
  [create, workspaceButton].forEach(expectHitTarget);
  act(() => workspaceButton.click());
  const menu = document.querySelector<HTMLElement>('[role="menu"][data-open]')!;
  expectWithinViewport(menu);
  const menuItems = Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitem"]'));
  menuItems.forEach(expectHitTarget);
  const clearItem = menuItems.find((item) => item.textContent === '清空工作区')!;
  act(() => clearItem.click());

  const dialog = document.querySelector<HTMLElement>('[role="alertdialog"]')!;
  expectWithinViewport(dialog);
  const input = dialog.querySelector<HTMLInputElement>('[aria-label="确认清空工作区"]')!;
  const confirm = Array.from(dialog.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === '确认')!;
  const cancel = Array.from(dialog.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === '取消')!;
  [input, confirm, cancel].forEach(expectHitTarget);
});


test('duplicates the Paper represented by its menu and closes the menu', () => {
  const { root, onDuplicate, onSelect } = createList();
  act(() => renderList?.([
    { id: 'one', name: 'One' },
    { id: 'two', name: 'Two' },
  ], 'one'));
  const menuButtons = root.querySelectorAll<HTMLButtonElement>('[aria-label$="的菜单"]');
  act(() => menuButtons[1].click());
  const duplicateButton = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]'))
    .find((button) => button.textContent === '创建副本');
  expect(duplicateButton).toBeDefined();
  act(() => duplicateButton!.click());
  expect(onDuplicate).toHaveBeenCalledWith('two');
  expect(onSelect).not.toHaveBeenCalled();
  expect(menuButtons[1].getAttribute('aria-expanded')).toBe('false');
});

test('英文界面下列表、条目菜单与删除确认按英文取词', () => {
  try {
    // The language is a startup parameter: setting it here is the path a reload takes.
    initLocale(null, ['en-US']);
    const { root, onDelete } = createList();
    act(() => renderList?.([{ id: 'one', name: 'One' }], 'one'));

    expect(root.querySelector('[aria-label="Paper list"]')).not.toBeNull();
    const create = Array.from(root.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent?.trim() === 'New');
    expect(create).toBeDefined();
    expect(root.querySelector('[aria-label="Workspace menu"]')).not.toBeNull();

    // The Paper's name is content: it is quoted by the labels around it, never translated.
    const menuButton = root.querySelector<HTMLButtonElement>('[aria-label="Menu for One"]')!;
    expect(menuButton).not.toBeNull();
    act(() => menuButton.click());
    expect(document.querySelector('[role="menu"][data-open]')?.getAttribute('aria-label')).toBe('One actions');
    const items = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]'))
      .map((item) => item.textContent);
    expect(items).toEqual(['Rename', 'Duplicate', 'Move to top', 'Export', 'Delete']);

    act(() => document.querySelector<HTMLElement>('[role="menuitem"]:last-child')?.click());
    const dialog = document.querySelector<HTMLElement>('[role="alertdialog"]')!;
    expect(dialog.textContent).toContain('Delete One?');
    expect(dialog.textContent).toContain('This cannot be undone.');
    expect(Array.from(dialog.querySelectorAll<HTMLButtonElement>('button')).map((button) => button.textContent))
      .toEqual(['Cancel', 'Confirm']);

    act(() => Array.from(dialog.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Confirm')?.click());
    expect(onDelete).toHaveBeenCalledWith('one');

    // Nothing in this face is left in the source language.
    expect(root.textContent).not.toMatch(/[\u3400-\u9fff]/);
  } finally {
    initLocale(null, ['zh-CN']);
  }
});

test('英文界面下清空确认要求输入英文词，提示与禁用条件同源', () => {
  try {
    initLocale(null, ['en-US']);
    const { root, onClearWorkspace } = createList();
    act(() => renderList?.([], null));

    act(() => root.querySelector<HTMLButtonElement>('[aria-label="Workspace menu"]')?.click());
    act(() => Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]'))
      .find((item) => item.textContent === 'Clear workspace')?.click());

    const dialog = document.querySelector<HTMLElement>('[role="alertdialog"]')!;
    expect(dialog.textContent).toContain('Clear workspace?');
    // The sentence quotes the word the button compares against; one key feeds both.
    expect(dialog.textContent).toContain('Every Paper will be permanently deleted. Type “Clear workspace” to confirm.');
    const input = dialog.querySelector<HTMLInputElement>('[aria-label="Confirm clearing the workspace"]')!;
    const confirm = Array.from(dialog.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Confirm')!;

    const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    act(() => {
      valueSetter?.call(input, '清空工作区');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(confirm.disabled).toBe(true);

    act(() => {
      valueSetter?.call(input, 'Clear workspace');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(confirm.disabled).toBe(false);
    act(() => confirm.click());
    expect(onClearWorkspace).toHaveBeenCalledOnce();
  } finally {
    initLocale(null, ['zh-CN']);
  }
});
