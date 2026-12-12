// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import { DialogActionButton, DialogActions, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogRoot, DialogTitle } from './Dialog';
import { OverlayStackProvider } from '../overlay/OverlayStack';
import '../../style.css';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let host: HTMLDivElement | undefined;

afterEach(() => {
  if (root) act(() => root?.unmount());
  root = undefined;
  host?.remove();
  host = undefined;
});

function renderDialogs(childOpen: boolean, otherOpen = false) {
  if (!root) {
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  }
  act(() => root!.render(
    <StrictMode>
      <OverlayStackProvider>
        <DialogRoot open>
          <DialogContent centered id="parent-dialog" initialFocus={false} finalFocus={false}>
            <DialogTitle>父弹窗</DialogTitle>
            <DialogRoot open={childOpen}>
              <DialogContent centered id="child-dialog" backdropDataSlot="child-backdrop" initialFocus={false} finalFocus={false}>
                <DialogTitle>子弹窗</DialogTitle>
              </DialogContent>
            </DialogRoot>
            <DialogRoot open={otherOpen}>
              <DialogContent centered id="other-dialog" backdropDataSlot="other-backdrop" initialFocus={false} finalFocus={false}>
                <DialogTitle>其他弹窗</DialogTitle>
              </DialogContent>
            </DialogRoot>
          </DialogContent>
        </DialogRoot>
      </OverlayStackProvider>
    </StrictMode>,
  ));
}

function popup(id: string) {
  return document.getElementById(`${id}-dialog`)!;
}

function backdrop(id: string) {
  return document.querySelector<HTMLElement>(`[data-slot="${id}-backdrop"]`)!;
}

function zIndex(element: HTMLElement) {
  return Number(getComputedStyle(element).zIndex);
}

async function openChild() {
  renderDialogs(false);
  expect(popup('child')).toBeNull();
  expect(backdrop('child')).toBeNull();
  renderDialogs(true);
  await vi.waitFor(() => expect(getComputedStyle(popup('child')).opacity).toBe('1'));
}

function pauseExit() {
  renderDialogs(false);
  const animations = [...popup('child').getAnimations(), ...backdrop('child').getAnimations()];
  expect(animations.length).toBeGreaterThan(0);
  for (const animation of animations) animation.pause();
  return animations;
}

test('exposes dialog content without page-level header or footer landmarks', async () => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(
    <OverlayStackProvider>
      <DialogRoot open>
        <DialogContent initialFocus={false} finalFocus={false}>
          <DialogHeader>
            <DialogTitle>语义验证弹窗</DialogTitle>
            <DialogClose aria-label="关闭弹窗" />
          </DialogHeader>
          <DialogDescription>用于检查弹窗结构语义。</DialogDescription>
          <DialogFooter>
            <DialogActionButton kind="confirm" label="确认" />
          </DialogFooter>
        </DialogContent>
      </DialogRoot>
    </OverlayStackProvider>,
  ));

  await expect.element(page.getByRole('dialog', { name: '语义验证弹窗', exact: true }))
    .toHaveAccessibleDescription('用于检查弹窗结构语义。');
  await expect.element(page.getByRole('heading', { name: '语义验证弹窗', exact: true })).toBeVisible();
  await expect.element(page.getByRole('button', { name: '关闭弹窗', exact: true })).toBeVisible();
  await expect.element(page.getByRole('button', { name: '确认', exact: true })).toBeVisible();
  expect(page.getByRole('banner').elements()).toHaveLength(0);
  expect(page.getByRole('contentinfo').elements()).toHaveLength(0);
});

test.each(['busy', 'large text'] as const)('sizes shared dialog actions for %s and keeps the group right aligned', (mode) => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(
    <div style={{ width: '24rem' }}>
      <DialogActions>
        <DialogActionButton kind="cancel" label="取消" />
        <DialogActionButton kind="confirm" label="确认" busy={mode === 'busy'} style={mode === 'large text' ? { fontSize: '2rem' } : undefined} />
      </DialogActions>
    </div>,
  ));

  const group = host.querySelector<HTMLElement>('[data-slot="dialog-actions"]')!;
  const [cancel, confirm] = Array.from(group.querySelectorAll<HTMLButtonElement>('button'));
  const groupRect = group.getBoundingClientRect();
  const cancelRect = cancel.getBoundingClientRect();
  const confirmRect = confirm.getBoundingClientRect();
  const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
  expect([cancel.textContent?.trim(), confirm.textContent?.trim()]).toEqual(['取消', '确认']);
  expect(cancelRect.width).toBeCloseTo(confirmRect.width, 1);
  expect(cancelRect.width).toBeGreaterThanOrEqual(4.5 * rem - 1);
  const parentRect = group.parentElement!.getBoundingClientRect();
  expect(groupRect.width).toBeLessThan(parentRect.width);
  expect(groupRect.right).toBeCloseTo(parentRect.right, 1);
  expect(confirmRect.right).toBeCloseTo(groupRect.right, 1);
  if (mode === 'busy') {
    expect(confirm.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    expect(confirm.getAttribute('aria-busy')).toBe('true');
    expect(confirm.disabled).toBe(true);
  } else {
    expect(confirmRect.width).toBeGreaterThan(4.5 * rem);
    expect(confirm.disabled).toBe(false);
  }
});

test('fades the popup and backdrop in from transparent when opening', async () => {
  renderDialogs(false);
  renderDialogs(true);
  const child = popup('child');
  const childBackdrop = backdrop('child');
  expect(getComputedStyle(child).opacity).toBe('0');
  expect(getComputedStyle(childBackdrop).opacity).toBe('0');

  let animations: Animation[] = [];
  await vi.waitFor(() => {
    const popupAnimations = child.getAnimations();
    const backdropAnimations = childBackdrop.getAnimations();
    expect(popupAnimations.length).toBeGreaterThan(0);
    expect(backdropAnimations.length).toBeGreaterThan(0);
    animations = [...popupAnimations, ...backdropAnimations];
    for (const animation of animations) animation.pause();
  }, { interval: 5 });

  for (const animation of animations) animation.currentTime = Number(animation.effect!.getTiming().duration) / 2;
  for (const element of [child, childBackdrop]) {
    const opacity = Number(getComputedStyle(element).opacity);
    expect(opacity).toBeGreaterThan(0);
    expect(opacity).toBeLessThan(1);
  }
  await act(async () => {
    for (const animation of animations) animation.finish();
  });
  expect(getComputedStyle(child).opacity).toBe('1');
  expect(getComputedStyle(childBackdrop).opacity).toBe('1');
});

test('keeps the child popup and backdrop above the parent throughout exit, then releases their layers', async () => {
  await openChild();
  const child = popup('child');
  const childBackdrop = backdrop('child');
  const popupLayer = zIndex(child);
  const backdropLayer = zIndex(childBackdrop);
  expect(backdropLayer).toBeGreaterThan(zIndex(popup('parent')));
  expect(popupLayer).toBe(backdropLayer + 1);

  const animations = pauseExit();
  expect(child.hasAttribute('data-closed')).toBe(true);
  expect(childBackdrop.hasAttribute('data-closed')).toBe(true);
  expect(zIndex(child)).toBe(popupLayer);
  expect(zIndex(childBackdrop)).toBe(backdropLayer);

  // A new dialog cannot reuse the pair while the closing dialog is still visible.
  renderDialogs(false, true);
  expect(child.isConnected).toBe(true);
  expect(zIndex(child)).toBe(popupLayer);
  expect(zIndex(childBackdrop)).toBe(backdropLayer);
  expect(zIndex(backdrop('other'))).toBeGreaterThan(popupLayer);

  await act(async () => {
    for (const animation of animations) animation.finish();
  });
  await vi.waitFor(() => {
    expect(child.isConnected).toBe(false);
    expect(childBackdrop.isConnected).toBe(false);
    expect(zIndex(popup('other'))).toBe(popupLayer);
  });
  expect(popup('parent').hasAttribute('data-open')).toBe(true);
});

test('reopening during exit preserves the mounted layer pair and still cleans up on the next close', async () => {
  await openChild();
  const child = popup('child');
  const childBackdrop = backdrop('child');
  const popupLayer = zIndex(child);
  const backdropLayer = zIndex(childBackdrop);
  pauseExit();

  renderDialogs(true);
  expect(popup('child')).toBe(child);
  expect(backdrop('child')).toBe(childBackdrop);
  expect(child.hasAttribute('data-open')).toBe(true);
  expect(zIndex(child)).toBe(popupLayer);
  expect(zIndex(childBackdrop)).toBe(backdropLayer);
  await vi.waitFor(() => expect(getComputedStyle(child).opacity).toBe('1'));

  const animations = pauseExit();
  await act(async () => {
    for (const animation of animations) animation.finish();
  });
  await vi.waitFor(() => expect(child.isConnected).toBe(false));
  renderDialogs(false, true);
  expect(zIndex(popup('other'))).toBe(popupLayer);
});
