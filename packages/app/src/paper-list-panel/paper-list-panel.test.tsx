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
  expect(buttons[0].querySelector('*')).toBeNull();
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

test('opens only one item menu and closes it with Escape or an outside pointer', () => {
  const { root, onSelect } = createList();
  act(() => list?.render([
    { id: 'one', name: 'One' },
    { id: 'two', name: 'Two' },
  ], 'one'));

  const menuButtons = root.querySelectorAll<HTMLButtonElement>('.paper-list-menu-button');
  act(() => menuButtons[0].click());
  expect(root.querySelector('[role="menu"]')?.getAttribute('aria-label')).toBe('One 操作');
  expect(onSelect).not.toHaveBeenCalled();

  act(() => menuButtons[1].click());
  expect(root.querySelectorAll('[role="menu"]')).toHaveLength(1);
  expect(root.querySelector('[role="menu"]')?.getAttribute('aria-label')).toBe('Two 操作');

  act(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
  expect(root.querySelector('[role="menu"]')).toBeNull();
  expect(document.activeElement).toBe(menuButtons[1]);

  act(() => menuButtons[0].click());
  act(() => document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
  expect(root.querySelector('[role="menu"]')).toBeNull();
});

test('renames inline, trims the name, rejects an empty name, and supports cancel', () => {
  const { root, onRename } = createList();
  act(() => list?.render([{ id: 'one', name: 'One' }], 'one'));

  const openRenameEditor = () => {
    act(() => root.querySelector<HTMLButtonElement>('.paper-list-menu-button')?.click());
    const renameButton = Array.from(root.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'))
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

test('confirms deletion with the paper name before dispatching it', () => {
  const { root, onDelete } = createList();
  const confirmDelete = vi.spyOn(globalThis, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  act(() => list?.render([{ id: 'one', name: 'One' }], 'one'));

  const clickDelete = () => {
    act(() => root.querySelector<HTMLButtonElement>('.paper-list-menu-button')?.click());
    const deleteButton = Array.from(root.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'))
      .find((button) => button.textContent === '删除');
    act(() => deleteButton?.click());
  };
  clickDelete();
  expect(onDelete).not.toHaveBeenCalled();

  clickDelete();
  expect(confirmDelete).toHaveBeenLastCalledWith('确定删除“One”吗？此操作无法撤销。');
  expect(onDelete).toHaveBeenCalledWith('one');
});
