// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { mountPaperListPanel } from './paper-list-panel';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let list: ReturnType<typeof mountPaperListPanel> | undefined;

afterEach(() => {
  if (list) act(() => list?.destroy());
  list = undefined;
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

function createList() {
  const root = document.createElement('div');
  document.body.append(root);
  const onSelect = vi.fn();
  const onCreate = vi.fn();
  const onRename = vi.fn();
  const onDelete = vi.fn();
  list = mountPaperListPanel(root, { onSelect, onCreate, onRename, onDelete });
  return { root, onSelect, onCreate, onRename, onDelete };
}

test('renders papers and marks the current paper', () => {
  const { root } = createList();
  act(() => list?.render([
    { id: 'one', name: 'Paper <one>' },
    { id: 'two', name: 'Paper two' },
  ], 'two'));

  const buttons = root.querySelectorAll<HTMLButtonElement>('.paper-list-item');
  expect(buttons).toHaveLength(2);
  expect(buttons[0].textContent).toBe('Paper <one>');
  expect(buttons[0].querySelector('script')).toBeNull();
  expect(buttons[1].closest('.paper-list-row')?.classList.contains('active')).toBe(true);
  expect(buttons[1].getAttribute('aria-current')).toBe('true');
});

test('dispatches select and create actions without accumulating render listeners', () => {
  const { root, onSelect, onCreate } = createList();
  act(() => list?.render([{ id: 'one', name: 'One' }], 'one'));
  act(() => list?.render([{ id: 'two', name: 'Two' }], 'two'));

  root.querySelector<HTMLButtonElement>('.paper-list-item')?.click();
  root.querySelector<HTMLButtonElement>('.create-paper-btn')?.click();

  expect(onSelect).toHaveBeenCalledOnce();
  expect(onSelect).toHaveBeenCalledWith('two');
  expect(onCreate).toHaveBeenCalledOnce();
});

test('opens only one item menu and closes it with Escape or an outside pointer', async () => {
  const { root, onSelect } = createList();
  act(() => list?.render([
    { id: 'one', name: 'One' },
    { id: 'two', name: 'Two' },
  ], 'one'));

  const menuButtons = root.querySelectorAll<HTMLButtonElement>('.paper-list-menu-button');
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

test('renames inline, trims the name, rejects an empty name, and supports cancel', () => {
  const { root, onRename } = createList();
  act(() => list?.render([{ id: 'one', name: 'One' }], 'one'));

  const openRenameEditor = () => {
    act(() => root.querySelector<HTMLButtonElement>('.paper-list-menu-button')?.click());
    const renameButton = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]'))
      .find((button) => button.textContent === '重命名');
    act(() => renameButton?.click());
    return root.querySelector<HTMLInputElement>('.paper-list-name-input');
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
  expect(root.querySelector('.paper-list-name-input')?.getAttribute('aria-invalid')).toBe('true');

  act(() => input?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  expect(root.querySelector('.paper-list-name-input')).toBeNull();
});

test('confirms deletion with an alert dialog before dispatching it', () => {
  const { root, onDelete } = createList();
  act(() => list?.render([{ id: 'one', name: 'One' }], 'one'));

  const clickDelete = () => {
    act(() => root.querySelector<HTMLButtonElement>('.paper-list-menu-button')?.click());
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
