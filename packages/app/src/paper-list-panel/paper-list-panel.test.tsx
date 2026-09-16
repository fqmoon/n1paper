// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { PaperListPanel, type PaperListEntry } from './paper-list-panel';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let reactRoot: Root | undefined;
let renderList: ((papers: PaperListEntry[], currentPaperId: string | null, options?: {
  actionsDisabled?: boolean;
  navigationDisabled?: boolean;
}) => void) | undefined;

afterEach(() => {
  if (reactRoot) act(() => reactRoot?.unmount());
  reactRoot = undefined;
  renderList = undefined;
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

function createList() {
  const root = document.createElement('div');
  document.body.append(root);
  const onSelect = vi.fn();
  const onCreate = vi.fn();
  const onImport = vi.fn();
  const onClearWorkspace = vi.fn();
  const onRename = vi.fn();
  const onMoveToTop = vi.fn();
  const onExport = vi.fn();
  const onExportWorkspace = vi.fn(async () => {});
  const onDelete = vi.fn();
  reactRoot = createRoot(root);
  renderList = (papers, currentPaperId, options = {}) => {
    reactRoot?.render(
      <PaperListPanel
        {...options}
        papers={papers}
        currentPaperId={currentPaperId}
        onSelect={onSelect}
        onCreate={onCreate}
        onImport={onImport}
        onClearWorkspace={onClearWorkspace}
        onRename={onRename}
        onMoveToTop={onMoveToTop}
        onExport={onExport}
        onExportWorkspace={onExportWorkspace}
        onDelete={onDelete}
      />,
    );
  };
  return { root, onSelect, onCreate, onImport, onClearWorkspace, onRename, onMoveToTop, onExport, onExportWorkspace, onDelete };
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

test('imports a selected file from the Workspace menu and ignores a cancelled selection', () => {
  const { root, onImport } = createList();
  act(() => renderList?.([], null));

  const menuButton = root.querySelector<HTMLButtonElement>('[aria-label="Workspace 菜单"]');
  expect(menuButton).not.toBeNull();
  act(() => menuButton?.click());
  const importButton = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]'))
    .find((item) => item.textContent === '导入 Paper...');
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
    .find((button) => button.textContent === '清空工作区' && button.closest('[role="alertdialog"]'))!;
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
    .find((button) => button.textContent === '删除' && button.closest('[role="alertdialog"]'));
  act(() => confirmButton?.click());
  expect(onDelete).toHaveBeenCalledWith('one');
  expect(document.querySelector('[role="alertdialog"]')?.hasAttribute('data-closed')).toBe(true);
});
