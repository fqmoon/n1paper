// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { AlertDialog as AlertDialogPrimitive } from '@base-ui/react/alert-dialog';
import { page } from 'vitest/browser';
import { act, createRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';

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

test('flashes on blocked backdrop clicks, restarts feedback, and still allows Escape', async () => {
  const container = document.createElement('div');
  const outside = document.createElement('button');
  outside.textContent = 'Outside action';
  const onOutsideClick = vi.fn();
  outside.addEventListener('click', onOutsideClick);
  const mount = document.createElement('div');
  container.append(outside, mount);
  document.body.append(container);
  const root = createRoot(mount);
  const popupRef = createRef<HTMLDivElement>();
  const onOpenChange = vi.fn();
  function Confirmation() {
    const [open, setOpen] = useState(true);
    return <OverlayStackProvider>
      <AlertDialog open={open} onOpenChange={(nextOpen) => { onOpenChange(nextOpen); setOpen(nextOpen); }}>
        <AlertDialogContent ref={popupRef}>
          <AlertDialogHeader>
            <AlertDialogTitle>确认删除？</AlertDialogTitle>
            <AlertDialogDescription>此操作无法撤销。</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel label="取消" />
            <AlertDialogAction label="确认" />
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </OverlayStackProvider>;
  }

  try {
    act(() => root.render(<Confirmation />));
    const dialog = document.querySelector<HTMLElement>('[role="alertdialog"]')!;
    const backdrop = document.querySelector<HTMLElement>('[data-slot="alert-dialog-overlay"]')!;
    expect(popupRef.current).toBe(dialog);
    const normalBorder = getComputedStyle(dialog).borderColor;
    expect(dialog.className).not.toContain('invalidDismissal');
    const rect = outside.getBoundingClientRect();
    const backdropRect = backdrop.getBoundingClientRect();
    const position = { x: rect.left + rect.width / 2 - backdropRect.left, y: rect.top + rect.height / 2 - backdropRect.top };
    expect(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)).toBe(backdrop);

    await act(async () => { await page.elementLocator(backdrop).click({ position }); });
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(onOutsideClick).not.toHaveBeenCalled();
    expect(dialog.isConnected).toBe(true);
    const feedback = dialog.getAnimations().find((animation) => animation instanceof CSSAnimation && animation.animationName.includes('invalid-dismissal'))!;
    expect(feedback).toBeDefined();
    expect(feedback.effect!.getTiming()).toMatchObject({ duration: 180, iterations: 2 });
    feedback.currentTime = 90;
    expect(getComputedStyle(dialog).borderColor).not.toBe(normalBorder);
    feedback.finish();

    await act(async () => { await page.elementLocator(backdrop).click({ position }); });
    const repeatedFeedback = dialog.getAnimations().find((animation) => animation instanceof CSSAnimation && animation.animationName.includes('invalid-dismissal'))!;
    expect(repeatedFeedback).toBeDefined();
    expect(repeatedFeedback).not.toBe(feedback);
    expect(onOpenChange).not.toHaveBeenCalled();
    act(() => dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
    await vi.waitFor(() => expect(dialog.isConnected).toBe(false));
    expect(popupRef.current).toBeNull();
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});

test.each([
  { defaultOpen: true, dismissal: 'Escape' },
  { defaultOpen: false, dismissal: 'cancel button' },
])('keeps uncontrolled backdrop feedback after rejecting $dismissal (defaultOpen=$defaultOpen)', async ({ defaultOpen, dismissal }) => {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const popupRef = createRef<HTMLDivElement>();
  let rejectClose = true;
  const onOpenChange = vi.fn<NonNullable<AlertDialogPrimitive.Root.Props['onOpenChange']>>((nextOpen, details) => {
    if (!nextOpen && rejectClose) details.cancel();
  });

  try {
    act(() => root.render(
      <OverlayStackProvider>
        <AlertDialog defaultOpen={defaultOpen} onOpenChange={onOpenChange}>
          <AlertDialogPrimitive.Trigger>打开确认弹窗</AlertDialogPrimitive.Trigger>
          <AlertDialogContent ref={popupRef}>
            <AlertDialogTitle>确认删除？</AlertDialogTitle>
            <AlertDialogCancel label="取消" />
          </AlertDialogContent>
        </AlertDialog>
      </OverlayStackProvider>,
    ));
    if (!defaultOpen) {
      expect(popupRef.current).toBeNull();
      await act(async () => { await page.getByRole('button', { name: '打开确认弹窗' }).click(); });
    }
    const dialog = popupRef.current!;
    const backdrop = document.querySelector<HTMLElement>('[data-slot="alert-dialog-overlay"]')!;
    await vi.waitFor(() => expect(getComputedStyle(dialog).opacity).toBe('1'));

    if (dismissal === 'Escape') {
      act(() => dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    } else {
      await act(async () => { await page.getByRole('button', { name: '取消', exact: true }).click(); });
    }
    expect(onOpenChange).toHaveBeenLastCalledWith(false, expect.objectContaining({ isCanceled: true }));
    expect(dialog.hasAttribute('data-open')).toBe(true);
    expect(backdrop.hasAttribute('data-open')).toBe(true);

    await act(async () => { await page.elementLocator(backdrop).click({ position: { x: 8, y: 8 } }); });
    const feedback = dialog.getAnimations().find((animation) => animation instanceof CSSAnimation && animation.animationName.includes('invalid-dismissal'));
    expect(feedback).toBeDefined();
    await act(async () => { feedback!.finish(); });

    rejectClose = false;
    act(() => dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    expect(onOpenChange).toHaveBeenLastCalledWith(false, expect.objectContaining({ isCanceled: false }));
    expect(dialog.hasAttribute('data-closed')).toBe(true);
    expect(backdrop.hasAttribute('data-closed')).toBe(true);
    const exitAnimations = [...dialog.getAnimations(), ...backdrop.getAnimations()];
    expect(exitAnimations.length).toBeGreaterThan(0);
    for (const animation of exitAnimations) animation.pause();
    expect(dialog.isConnected).toBe(true);

    // The backdrop remains mounted for exit, but must no longer signal a blocked dismissal.
    act(() => backdrop.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 })));
    expect(dialog.getAnimations().some((animation) => animation instanceof CSSAnimation && animation.animationName.includes('invalid-dismissal'))).toBe(false);
    await act(async () => {
      for (const animation of exitAnimations) animation.finish();
    });
    await vi.waitFor(() => expect(dialog.isConnected).toBe(false));
    expect(popupRef.current).toBeNull();
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});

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
              <AlertDialogCancel label="取消" />
              <AlertDialogAction label="确认" variant="destructive" />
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
      const confirm = buttons.find((button) => button.textContent?.trim() === '确认')!;
      expect(buttons.map((button) => button.textContent?.trim())).toEqual(['取消', '确认']);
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
      expect(cancel.getBoundingClientRect().width).toBeCloseTo(confirm.getBoundingClientRect().width, 1);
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
