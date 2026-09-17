// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { beforeEach, expect, test } from 'vitest';
import indexHtml from '../index.html?raw';
import { finishBoot, setBootStatus, showBootError } from './boot';

function installBootMarkup() {
  const parsed = new DOMParser().parseFromString(indexHtml, 'text/html');
  document.body.innerHTML = parsed.body.innerHTML;
}

beforeEach(() => {
  installBootMarkup();
});

test('ships a static sibling overlay and keeps the root inert', () => {
  const root = document.querySelector('#root');
  const overlay = document.querySelector('#boot-overlay');
  const status = document.querySelector('#boot-status-text');
  const dots = document.querySelector('.boot-activity-dots');

  expect(root?.hasAttribute('inert')).toBe(true);
  expect(root?.nextElementSibling).toBe(overlay);
  expect(overlay?.getAttribute('role')).toBe('status');
  expect(overlay?.getAttribute('aria-live')).toBe('polite');
  expect(status?.textContent).toBe('Loading application');
  expect(dots?.getAttribute('aria-hidden')).toBe('true');
});

test('includes a static module-load failure fallback', () => {
  expect(indexHtml).toContain('window.__n1paperStaticBootError');
  expect(indexHtml).toContain("onerror=\"window.__n1paperStaticBootError('Failed to load application')\"");
});

test('updates the loading status until a terminal state is reached', () => {
  setBootStatus('Loading WASM');
  expect(document.querySelector('#boot-status-text')?.textContent).toBe('Loading WASM');

  finishBoot();
  setBootStatus('Late status');
  expect(document.querySelector('#boot-overlay')).toBeNull();
});

test('removes inert before removing the overlay on success and is idempotent', () => {
  const root = document.querySelector('#root');
  const overlay = document.querySelector('#boot-overlay');
  const removals = [];
  const originalRemove = overlay.remove.bind(overlay);
  overlay.remove = () => {
    removals.push(root.hasAttribute('inert'));
    originalRemove();
  };

  finishBoot();
  finishBoot();

  expect(removals).toEqual([false]);
  expect(root.hasAttribute('inert')).toBe(false);
});

test('keeps the root inert and exposes a terminal accessible error', () => {
  showBootError('WebGPU unavailable');
  setBootStatus('Late status');

  const root = document.querySelector('#root');
  const overlay = document.querySelector('#boot-overlay');
  expect(root?.hasAttribute('inert')).toBe(true);
  expect(overlay?.getAttribute('role')).toBe('alert');
  expect(overlay?.getAttribute('aria-live')).toBe('assertive');
  expect(overlay?.getAttribute('data-state')).toBe('error');
  expect(document.querySelector('#boot-status-text')?.textContent).toBe('WebGPU unavailable');

  finishBoot();
  expect(document.querySelector('#boot-overlay')).not.toBeNull();
});
