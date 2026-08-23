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
  document.body.replaceChildren();
});

function createList() {
  const root = document.createElement('div');
  document.body.append(root);
  const onSelect = vi.fn();
  const onCreate = vi.fn();
  list = mountPaperListPanel(root, { onSelect, onCreate });
  return { root, onSelect, onCreate };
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
  expect(buttons[1].classList.contains('active')).toBe(true);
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
