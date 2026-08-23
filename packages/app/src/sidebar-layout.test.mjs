// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { afterEach, expect, test, vi } from 'vitest';
import { SIDEBAR_STATE_STORAGE_KEY, SidebarLayout } from './sidebar-layout.js';

let layout;

function createMediaQueryList(matches) {
  const listeners = new Set();
  return {
    matches,
    addEventListener: (type, listener) => { if (type === 'change') listeners.add(listener); },
    removeEventListener: (type, listener) => { if (type === 'change') listeners.delete(listener); },
    setMatches(nextMatches) {
      this.matches = nextMatches;
      for (const listener of listeners) listener({ matches: nextMatches });
    },
  };
}

function createStorage(initialValue = null) {
  const values = new Map();
  if (initialValue !== null) values.set(SIDEBAR_STATE_STORAGE_KEY, initialValue);
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
}

function createLayout({ narrow = false, storage = createStorage() } = {}) {
  document.body.innerHTML = `
    <div id="root">
      <aside id="sidebar"><button id="close">关闭</button></aside>
      <button id="toggle">侧栏</button>
      <canvas id="canvas"></canvas>
    </div>
  `;
  const mediaQueryList = createMediaQueryList(narrow);
  layout = new SidebarLayout({
    root: document.querySelector('#root'),
    sidebar: document.querySelector('#sidebar'),
    toggle: document.querySelector('#toggle'),
    closeButton: document.querySelector('#close'),
    canvas: document.querySelector('#canvas'),
    mediaQueryList,
    storage,
  });
  return {
    root: document.querySelector('#root'),
    sidebar: document.querySelector('#sidebar'),
    toggle: document.querySelector('#toggle'),
    close: document.querySelector('#close'),
    canvas: document.querySelector('#canvas'),
    mediaQueryList,
    storage,
  };
}

afterEach(() => {
  layout?.destroy();
  layout = null;
  document.body.innerHTML = '';
});

test('starts open on wide screens and toggles the docked layout', () => {
  const { root, sidebar, toggle, close, storage } = createLayout();

  expect(layout.mode).toBe('wide');
  expect(layout.isOpen).toBe(true);
  expect(root.classList.contains('sidebar-open')).toBe(true);
  expect(root.classList.contains('sidebar-collapsed')).toBe(false);
  expect(toggle.hidden).toBe(true);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  expect(toggle.getAttribute('aria-label')).toBe('收起侧栏');
  expect(sidebar.getAttribute('aria-hidden')).toBe('false');
  expect(close.disabled).toBe(false);
  expect(storage.getItem(SIDEBAR_STATE_STORAGE_KEY)).toBe(null);

  toggle.click();

  expect(layout.isOpen).toBe(false);
  expect(root.classList.contains('sidebar-collapsed')).toBe(true);
  expect(toggle.hidden).toBe(false);
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(sidebar.getAttribute('aria-hidden')).toBe('true');
  expect(close.disabled).toBe(true);
  expect(storage.getItem(SIDEBAR_STATE_STORAGE_KEY)).toBe('false');
});

test('opens and closes the overlay with the toggle, close button, and Escape', () => {
  const { root, toggle, close } = createLayout({ narrow: true });

  expect(layout.mode).toBe('narrow');
  expect(layout.isOpen).toBe(false);
  expect(toggle.hidden).toBe(false);
  expect(root.classList.contains('sidebar-collapsed')).toBe(true);

  toggle.click();
  expect(layout.isOpen).toBe(true);
  expect(toggle.hidden).toBe(true);
  expect(document.activeElement).toBe(close);

  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
  expect(layout.isOpen).toBe(false);
  expect(toggle.hidden).toBe(false);
  expect(document.activeElement).toBe(toggle);

  toggle.click();
  close.click();
  expect(layout.isOpen).toBe(false);
  expect(toggle.hidden).toBe(false);
  expect(document.activeElement).toBe(toggle);
});

test('starts closed on narrow screens even when the wide preference is open', () => {
  const storage = createStorage('true');
  const { mediaQueryList } = createLayout({ narrow: true, storage });

  expect(layout.isOpen).toBe(false);

  mediaQueryList.setMatches(false);
  expect(layout.isOpen).toBe(true);
});

test('swallows the first Canvas pointerdown without persisting a narrow-screen close', () => {
  const storage = createStorage();
  const { canvas, toggle } = createLayout({ narrow: true, storage });
  const canvasInputListener = vi.fn();
  canvas.addEventListener('pointerdown', canvasInputListener);
  toggle.click();

  const event = new PointerEvent('pointerdown', { bubbles: true, cancelable: true });
  canvas.dispatchEvent(event);

  expect(event.defaultPrevented).toBe(true);
  expect(canvasInputListener).not.toHaveBeenCalled();
  expect(layout.isOpen).toBe(false);
  expect(storage.getItem(SIDEBAR_STATE_STORAGE_KEY)).toBe(null);

  layout.destroy();
  layout = null;
  createLayout({ storage });
  expect(layout.isOpen).toBe(true);
});

test('does not intercept Canvas input in the wide layout', () => {
  const { canvas, toggle } = createLayout();
  const canvasInputListener = vi.fn();
  canvas.addEventListener('pointerdown', canvasInputListener);
  toggle.click();

  const event = new PointerEvent('pointerdown', { bubbles: true, cancelable: true });
  canvas.dispatchEvent(event);

  expect(event.defaultPrevented).toBe(false);
  expect(canvasInputListener).toHaveBeenCalledOnce();
  expect(layout.isOpen).toBe(false);
});

test('restores the persisted wide preference after a narrow overlay is opened', () => {
  const { mediaQueryList, toggle, storage } = createLayout();

  toggle.click();
  expect(layout.isOpen).toBe(false);
  expect(storage.getItem(SIDEBAR_STATE_STORAGE_KEY)).toBe('false');

  mediaQueryList.setMatches(true);
  expect(layout.mode).toBe('narrow');
  expect(layout.isOpen).toBe(false);

  toggle.click();
  expect(layout.isOpen).toBe(true);
  expect(storage.getItem(SIDEBAR_STATE_STORAGE_KEY)).toBe('false');

  mediaQueryList.setMatches(false);
  expect(layout.mode).toBe('wide');
  expect(layout.isOpen).toBe(false);
  expect(storage.getItem(SIDEBAR_STATE_STORAGE_KEY)).toBe('false');
});

test('disables the sidebar transition while the responsive mode changes', () => {
  const { mediaQueryList, sidebar } = createLayout();
  let transitionDuringModeChange;
  Object.defineProperty(sidebar, 'offsetWidth', {
    configurable: true,
    get: () => {
      transitionDuringModeChange = sidebar.style.transition;
      return 0;
    },
  });

  mediaQueryList.setMatches(true);

  expect(transitionDuringModeChange).toBe('none');
  expect(sidebar.style.transition).toBe('');
});

test('restores the persisted state on the next controller instance', () => {
  const storage = createStorage();
  const first = createLayout({ storage });
  first.toggle.click();
  expect(storage.getItem(SIDEBAR_STATE_STORAGE_KEY)).toBe('false');

  layout.destroy();
  layout = null;
  createLayout({ storage });

  expect(layout.isOpen).toBe(false);
});

test('falls back safely when sidebar storage is invalid or unavailable', () => {
  const invalidStorage = createStorage('unexpected');
  createLayout({ storage: invalidStorage });
  expect(layout.isOpen).toBe(true);

  const failingStorage = {
    getItem: () => { throw new Error('storage unavailable'); },
    setItem: () => { throw new Error('storage unavailable'); },
  };
  layout.destroy();
  layout = null;
  const { toggle } = createLayout({ storage: failingStorage });

  expect(layout.isOpen).toBe(true);
  expect(() => toggle.click()).not.toThrow();
  expect(layout.isOpen).toBe(false);
});
