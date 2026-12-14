// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import indexHtml from '../index.html?raw';
import { AppErrorBoundary } from './app-error-boundary';
import { finishBoot } from './boot';
import { initLocale } from './i18n/i18n';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;

function installBootMarkup() {
  const parsed = new DOMParser().parseFromString(indexHtml, 'text/html');
  document.body.innerHTML = parsed.body.innerHTML;
}

beforeEach(() => {
  installBootMarkup();
});

afterEach(() => {
  if (root) act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

function ThrowingChild(): never {
  throw new Error('render exploded');
}

async function renderFailingApp() {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const container = document.createElement('div');
  document.body.append(container);
  await act(async () => {
    root = createRoot(container);
    root.render(<AppErrorBoundary><ThrowingChild /></AppErrorBoundary>);
  });
  return container;
}

test('renders children until one of them fails', () => {
  const container = document.createElement('div');
  document.body.append(container);
  act(() => {
    root = createRoot(container);
    root.render(<AppErrorBoundary><span>ok</span></AppErrorBoundary>);
  });
  expect(container.textContent).toBe('ok');
});

test('keeps the static startup exit while the boot overlay is still present', async () => {
  const container = await renderFailingApp();

  await vi.waitFor(() => expect(document.querySelector('#boot-overlay')?.getAttribute('data-state')).toBe('error'));
  expect(document.querySelector('#boot-status-text')?.textContent).toBe('render exploded');
  expect(container.querySelector('[data-slot="app-render-failure"]')).toBeNull();
});

test('falls back to the shared blocking feedback after boot has finished', async () => {
  finishBoot();
  expect(document.querySelector('#boot-overlay')).toBeNull();

  const container = await renderFailingApp();

  await vi.waitFor(() => expect(container.querySelector('[data-slot="app-render-failure"]')).not.toBeNull());
  const fallback = container.querySelector<HTMLElement>('[data-slot="app-render-failure"]')!;
  expect(fallback.classList.contains('ui-blocking-feedback')).toBe(true);
  expect(fallback.getAttribute('role')).toBe('alert');
  expect(fallback.textContent).toContain('render exploded');
  expect(fallback.textContent).toContain('请刷新页面后重试');
  // The fallback must stay usable without the removed boot screen.
  expect(getComputedStyle(fallback).position).toBe('fixed');
});

test('英文界面下错误边界仍能捕获并渲染，退出口按英文取词', async () => {
  try {
    // The boundary cannot read component state: the language is the one step
    // before render, which is why this is a startup parameter too.
    initLocale(null, ['en-US']);
    finishBoot();
    expect(document.querySelector('#boot-overlay')).toBeNull();

    const container = await renderFailingApp();

    await vi.waitFor(() => expect(container.querySelector('[data-slot="app-render-failure"]')).not.toBeNull());
    const fallback = container.querySelector<HTMLElement>('[data-slot="app-render-failure"]')!;
    expect(fallback.textContent).toContain('render exploded');
    expect(fallback.textContent).toContain('Reload the page and try again');
    expect(fallback.textContent).not.toMatch(/[\u3400-\u9fff]/);
  } finally {
    initLocale(null, ['zh-CN']);
  }
});
