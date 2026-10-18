// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { page } from 'vitest/browser';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test } from 'vitest';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from './AlertDialog';
import { OverlayStackProvider } from '../overlay/OverlayStack';
import '../../style.css';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

test('keeps a complete confirmation dialog within 360px and 390px viewports', async () => {
  const originalViewport = { width: window.innerWidth, height: window.innerHeight };
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);

  try {
    act(() => root.render(
      <OverlayStackProvider>
        <AlertDialog open>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>删除“{'超长模板名称'.repeat(16)}”？</AlertDialogTitle>
              <AlertDialogDescription>删除后将无法恢复。请确认是否删除这份草稿。</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>取消</AlertDialogCancel>
              <AlertDialogAction variant="destructive">删除草稿</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </OverlayStackProvider>,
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

      const header = dialog.querySelector<HTMLElement>('[data-slot="alert-dialog-header"]')!;
      const footer = dialog.querySelector<HTMLElement>('[data-slot="alert-dialog-footer"]')!;
      const buttons = Array.from(footer.querySelectorAll<HTMLButtonElement>('button'));
      const cancel = buttons.find((button) => button.textContent?.trim() === '取消')!;
      const confirm = buttons.find((button) => button.textContent?.trim() === '删除草稿')!;
      const title = header.querySelector<HTMLElement>('[data-slot="alert-dialog-title"]')!;
      const description = header.querySelector<HTMLElement>('[data-slot="alert-dialog-description"]')!;
      const contentLeft = rect.left + Number.parseFloat(style.borderLeftWidth) + Number.parseFloat(style.paddingLeft);
      const contentRight = rect.right - Number.parseFloat(style.borderRightWidth) - Number.parseFloat(style.paddingRight);

      for (const element of [header, title, description, footer, cancel, confirm]) {
        const bounds = element.getBoundingClientRect();
        expect(bounds.width).toBeGreaterThan(0);
        expect(bounds.left).toBeGreaterThanOrEqual(contentLeft - 1);
        expect(bounds.right).toBeLessThanOrEqual(contentRight + 1);
        expect(bounds.top).toBeGreaterThanOrEqual(0);
        expect(bounds.bottom).toBeLessThanOrEqual(800);
      }
      expect(title.scrollWidth).toBeLessThanOrEqual(title.clientWidth);
      for (const button of buttons) {
        const bounds = button.getBoundingClientRect();
        expect(button.contains(document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2))).toBe(true);
      }
    }
  } finally {
    act(() => root.unmount());
    container.remove();
    await page.viewport(originalViewport.width, originalViewport.height);
  }
});
