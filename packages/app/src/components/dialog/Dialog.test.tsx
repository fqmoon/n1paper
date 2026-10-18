// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';

import { DialogContent, DialogRoot, DialogTitle } from './Dialog';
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
          <DialogContent open centered id="parent-dialog" initialFocus={false} finalFocus={false}>
            <DialogTitle>父弹窗</DialogTitle>
            <DialogRoot open={childOpen}>
              <DialogContent open={childOpen} centered id="child-dialog" backdropDataSlot="child-backdrop" initialFocus={false} finalFocus={false}>
                <DialogTitle>子弹窗</DialogTitle>
              </DialogContent>
            </DialogRoot>
            <DialogRoot open={otherOpen}>
              <DialogContent open={otherOpen} centered id="other-dialog" backdropDataSlot="other-backdrop" initialFocus={false} finalFocus={false}>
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
