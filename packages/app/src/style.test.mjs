// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { page } from '@vitest/browser/context';
import { afterEach, expect, test } from 'vitest';
import './style.css';

afterEach(async () => {
  document.body.innerHTML = '';
  await page.viewport(414, 896);
});

test('keeps an open narrow sidebar and its close button inside an extremely narrow viewport', async () => {
  await page.viewport(240, 800);
  document.body.innerHTML = `
    <div class="app-shell sidebar-open">
      <aside class="sidebar">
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
