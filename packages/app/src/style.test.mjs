// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { page } from 'vitest/browser';
import { afterEach, expect, test } from 'vitest';
import './style.css';
import './components/feedback/Feedback.css';

afterEach(async () => {
  document.body.innerHTML = '';
  await page.viewport(414, 896);
});

test('keeps an open narrow sidebar and its close button inside an extremely narrow viewport', async () => {
  await page.viewport(240, 800);
  document.body.innerHTML = `
    <div class="app-shell sidebar-open">
      <aside class="sidebar" data-mode="overlay">
        <div class="sidebar-header">
          <h2>工作区</h2>
          <button type="button">关闭</button>
        </div>
      </aside>
      <main class="main">
        <div class="canvas-area"><canvas id="webgpu-canvas"></canvas></div>
      </main>
    </div>
  `;

  const sidebarRect = document.querySelector('.sidebar').getBoundingClientRect();
  const closeButtonRect = document.querySelector('.sidebar-header button').getBoundingClientRect();

  expect(sidebarRect.right).toBeLessThanOrEqual(window.innerWidth);
  expect(sidebarRect.right).toBeLessThan(window.innerWidth);
  expect(closeButtonRect.right).toBeLessThanOrEqual(window.innerWidth);
  expect(document.elementFromPoint(Math.ceil(sidebarRect.right) + 1, 100)?.id).toBe('webgpu-canvas');
});

test('shows a white paper backdrop through transparent canvas pixels', () => {
  document.body.innerHTML = '<div class="canvas-area"><canvas id="webgpu-canvas"></canvas></div>';
  expect(getComputedStyle(document.querySelector('.canvas-area')).backgroundColor).toBe('rgb(255, 255, 255)');
  expect(getComputedStyle(document.querySelector('#webgpu-canvas')).backgroundColor).toBe('rgba(0, 0, 0, 0)');
});

test('keeps the recovery error and narrow sidebar trigger above the failed Paper overlay', () => {
  document.body.innerHTML = `
    <main class="main" style="width: 100%; height: 100%;">
      <div class="topbar"><button class="sidebar-toggle" type="button">打开侧栏</button></div>
      <div class="canvas-area">
        <div class="paper-load-failure-overlay">当前 Paper 无法加载</div>
        <div class="ui-notice-region" role="region" aria-label="画布提示">
          <div id="error-message" class="ui-notice ui-notice--error" role="alert">Paper 数据损坏</div>
        </div>
      </div>
    </main>
  `;

  const toggle = document.querySelector('.sidebar-toggle');
  const error = document.querySelector('#error-message');
  const center = (element) => {
    const rect = element.getBoundingClientRect();
    return document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
  };

  expect(toggle.contains(center(toggle))).toBe(true);
  expect(error.contains(center(error))).toBe(true);
});
