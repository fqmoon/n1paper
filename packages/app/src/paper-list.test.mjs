// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { afterEach, expect, test, vi } from 'vitest';
import { PaperList } from './paper-list.js';

let list;

afterEach(() => {
  list?.destroy();
  document.body.replaceChildren();
});

function createList() {
  const root = document.createElement('div');
  const createButton = document.createElement('button');
  document.body.append(root, createButton);
  const onSelect = vi.fn();
  const onCreate = vi.fn();
  list = new PaperList({ root, createButton, onSelect, onCreate });
  return { root, createButton, onSelect, onCreate };
}

test('renders papers and marks the current paper', () => {
  const { root } = createList();
  list.render([
    { id: 'one', name: 'Paper <one>' },
    { id: 'two', name: 'Paper two' },
  ], 'two');

  const buttons = root.querySelectorAll('button');
  expect(buttons).toHaveLength(2);
  expect(buttons[0].textContent).toBe('Paper <one>');
  expect(buttons[0].querySelector('*')).toBeNull();
  expect(buttons[1].classList.contains('active')).toBe(true);
  expect(buttons[1].getAttribute('aria-current')).toBe('true');
});

test('dispatches select and create actions without accumulating render listeners', () => {
  const { root, createButton, onSelect, onCreate } = createList();
  list.render([{ id: 'one', name: 'One' }], 'one');
  list.render([{ id: 'two', name: 'Two' }], 'two');

  root.querySelector('button').click();
  createButton.click();

  expect(onSelect).toHaveBeenCalledOnce();
  expect(onSelect).toHaveBeenCalledWith('two');
  expect(onCreate).toHaveBeenCalledOnce();
});
