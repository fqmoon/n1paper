// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type {} from '@vitest/browser-playwright';
import { act } from 'react';
import { expect } from 'vitest';
import { cdp, userEvent } from 'vitest/browser';

export const hasMouseHover = () => matchMedia('(hover: hover) and (pointer: fine)').matches;

export function feedbackColors(element: Element) {
  const style = getComputedStyle(element);
  return [style.backgroundColor, style.color, style.borderColor, style.boxShadow];
}

export async function settleFeedback(element: Element) {
  // Hover/focus changes can replace a transition while it is settling. A cancelled
  // animation is expected; wait for its replacement rather than surfacing AbortError.
  let animations = element.getAnimations();
  while (animations.length > 0) {
    await Promise.allSettled(animations.map(animation => animation.finished));
    animations = element.getAnimations().filter(animation => animation.playState === 'running' || animation.pending);
  }
}

/** Run this in both desktop and isolated touch-capability browser contexts. */
export async function expectInputHover(element: HTMLElement, changes = true) {
  await cdp().send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 0, y: 0 });
  await settleFeedback(element);
  const before = feedbackColors(element);
  await userEvent.hover(element);
  await settleFeedback(element);
  if (hasMouseHover() && changes) expect(feedbackColors(element)).not.toEqual(before);
  else expect(feedbackColors(element)).toEqual(before);
  return before;
}

export async function tap(element: HTMLElement) {
  const rect = element.getBoundingClientRect();
  await act(async () => {
    await cdp().send('Input.dispatchTouchEvent', {
      type: 'touchStart', touchPoints: [{ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }],
    });
    await cdp().send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  });
  await settleFeedback(element);
}

/** Keep native touch down across a paint so tests can inspect the held state. */
export async function startTouch(element: HTMLElement) {
  element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  const rect = element.getBoundingClientRect();
  await act(async () => {
    await cdp().send('Input.dispatchTouchEvent', {
      type: 'touchStart', touchPoints: [{ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }],
    });
  });
  await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
}

export async function endTouch(cancel = false) {
  await act(async () => {
    await cdp().send('Input.dispatchTouchEvent', { type: cancel ? 'touchCancel' : 'touchEnd', touchPoints: [] });
  });
}
