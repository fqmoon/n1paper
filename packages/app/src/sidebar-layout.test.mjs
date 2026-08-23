// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { afterEach, expect, test, vi } from 'vitest';
import { SidebarLayout } from './sidebar-layout.js';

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

function createLayout({ narrow = false } = {}) {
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
  });
  return {
    root: document.querySelector('#root'),
    sidebar: document.querySelector('#sidebar'),
    toggle: document.querySelector('#toggle'),
    close: document.querySelector('#close'),
    canvas: document.querySelector('#canvas'),
    mediaQueryList,
  };
}

afterEach(() => {
  layout?.destroy();
  layout = null;
  document.body.innerHTML = '';
});

test('starts open on wide screens and toggles the docked layout', () => {
  const { root, sidebar, toggle, close } = createLayout();

  expect(layout.mode).toBe('wide');
  expect(layout.isOpen).toBe(true);
  expect(root.classList.contains('sidebar-open')).toBe(true);
  expect(root.classList.contains('sidebar-collapsed')).toBe(false);
  expect(toggle.hidden).toBe(true);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  expect(toggle.getAttribute('aria-label')).toBe('收起侧栏');
  expect(sidebar.getAttribute('aria-hidden')).toBe('false');
  expect(close.disabled).toBe(false);

  toggle.click();

  expect(layout.isOpen).toBe(false);
  expect(root.classList.contains('sidebar-collapsed')).toBe(true);
  expect(toggle.hidden).toBe(false);
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(sidebar.getAttribute('aria-hidden')).toBe('true');
  expect(close.disabled).toBe(true);
});

test('opens and closes the overlay with the toggle, close button, and Escape', () => {
  const { root, toggle, close } = createLayout({ narrow: true });

  expect(layout.mode).toBe('narrow');
  expect(layout.isOpen).toBe(false);
  expect(toggle.hidden).toBe(false);
  expect(root.classList.contains('sidebar-collapsed')).toBe(false);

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

test('swallows the first Canvas pointerdown when the narrow overlay is open', () => {
  const { canvas, toggle } = createLayout({ narrow: true });
  const canvasInputListener = vi.fn();
  canvas.addEventListener('pointerdown', canvasInputListener);
  toggle.click();

  const event = new PointerEvent('pointerdown', { bubbles: true, cancelable: true });
  canvas.dispatchEvent(event);

  expect(event.defaultPrevented).toBe(true);
  expect(canvasInputListener).not.toHaveBeenCalled();
  expect(layout.isOpen).toBe(false);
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

test('resets the overlay at the narrow boundary and restores the wide session state', () => {
  const { mediaQueryList, toggle } = createLayout();

  toggle.click();
  expect(layout.isOpen).toBe(false);

  mediaQueryList.setMatches(true);
  expect(layout.mode).toBe('narrow');
  expect(layout.isOpen).toBe(false);

  toggle.click();
  expect(layout.isOpen).toBe(true);

  mediaQueryList.setMatches(false);
  expect(layout.mode).toBe('wide');
  expect(layout.isOpen).toBe(false);

  toggle.click();
  mediaQueryList.setMatches(true);
  mediaQueryList.setMatches(false);
  expect(layout.isOpen).toBe(true);
});
