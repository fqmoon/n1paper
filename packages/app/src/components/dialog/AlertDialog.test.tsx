// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { page } from 'vitest/browser';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test } from 'vitest';

import { AlertDialog, AlertDialogContent, AlertDialogTitle } from './AlertDialog';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

test('preserves outer margins and inner padding on mobile screens', async () => {
  const originalViewport = { width: window.innerWidth, height: window.innerHeight };
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);

  try {
    act(() => root.render(
      <AlertDialog open>
        <AlertDialogContent>
          <AlertDialogTitle>确认操作</AlertDialogTitle>
        </AlertDialogContent>
      </AlertDialog>,
    ));

    const dialog = document.querySelector<HTMLElement>('[role="alertdialog"]')!;
    const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);

    for (const viewportWidth of [360, 390]) {
      await page.viewport(viewportWidth, 800);
      const rect = dialog.getBoundingClientRect();
      const style = getComputedStyle(dialog);
      expect(style.boxSizing).toBe('border-box');
      expect(rect.width).toBeCloseTo(viewportWidth - 2 * rem);
      expect(rect.left).toBeCloseTo(rem);
      expect(viewportWidth - rect.right).toBeCloseTo(rem);
      expect(Number.parseFloat(style.paddingLeft)).toBeCloseTo(rem);
      expect(Number.parseFloat(style.paddingRight)).toBeCloseTo(rem);
    }
  } finally {
    act(() => root.unmount());
    container.remove();
    await page.viewport(originalViewport.width, originalViewport.height);
  }
});
