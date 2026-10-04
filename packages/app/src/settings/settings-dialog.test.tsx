// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import '../style.css';
import { act } from 'react';
import { page } from 'vitest/browser';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';

import { OverlayStackProvider } from '@/components/dialog/OverlayStack';
import { SettingsDialog } from './settings-dialog';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

test('fits setting selects and the close control inside a 360px dialog', async () => {
  const originalViewport = { width: window.innerWidth, height: window.innerHeight };
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);

  try {
    await page.viewport(360, 800);
    await document.fonts.ready;
    act(() => root.render(
      <OverlayStackProvider>
        <SettingsDialog
          open
          value="30"
          onValueChange={vi.fn()}
          renderResolution="auto"
          onRenderResolutionChange={vi.fn()}
          devicePixelRatio={2}
          onOpenChange={vi.fn()}
        />
      </OverlayStackProvider>,
    ));

    const dialog = document.querySelector<HTMLElement>('[role="dialog"][aria-label="设置"]')!;
    const bounds = dialog.getBoundingClientRect();
    expect(bounds.left).toBeGreaterThanOrEqual(0);
    expect(bounds.right).toBeLessThanOrEqual(360);
    expect(bounds.top).toBeGreaterThanOrEqual(0);
    expect(bounds.bottom).toBeLessThanOrEqual(800);
    expect(dialog.scrollWidth).toBeLessThanOrEqual(dialog.clientWidth + 1);
    const controls = dialog.querySelectorAll<HTMLElement>('select, button');
    expect(controls).toHaveLength(3);
    for (const control of controls) {
      const rect = control.getBoundingClientRect();
      expect(rect.width).toBeGreaterThan(0);
      expect(rect.height).toBeGreaterThan(0);
      expect(rect.left).toBeGreaterThanOrEqual(bounds.left);
      expect(rect.right).toBeLessThanOrEqual(bounds.right);
      expect(control.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2))).toBe(true);
    }
  } finally {
    act(() => root.unmount());
    container.remove();
    await page.viewport(originalViewport.width, originalViewport.height);
  }
});
