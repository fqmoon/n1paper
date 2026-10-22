// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cdp } from 'vitest/browser';

import { SelectionGroup, SelectionGroupItem } from './SelectionGroup';
import '../../style.css';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  host = document.createElement('div');
  host.style.cssText = 'position:fixed;top:20px;left:20px;width:320px;';
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function render(value: string, orientation: 'horizontal' | 'vertical' = 'horizontal', width = 64) {
  act(() => root.render(<SelectionGroup
    aria-label="动画选择"
    value={value}
    onValueChange={() => {}}
    orientation={orientation}
    style={{ display: 'flex', flexDirection: orientation === 'vertical' ? 'column' : 'row', gap: 4,
      width: 'max-content', maxHeight: 100, overflowY: 'auto', padding: 6, border: '1px solid black' }}
  >
    {['a', 'b', 'c'].map((item) => <div key={item} style={{ display: 'flex', flex: 'none' }}>
      <SelectionGroupItem value={item} style={{ width, height: 36 }}>{item}</SelectionGroupItem>
    </div>)}
  </SelectionGroup>));
}

function indicator() {
  return host.querySelector<HTMLElement>('[data-slot="selection-indicator"]')!;
}

function selected() {
  return host.querySelector<HTMLButtonElement>('[role="radio"][aria-checked="true"]')!;
}

function expectAligned() {
  const actual = indicator().getBoundingClientRect();
  const expected = selected().getBoundingClientRect();
  for (const key of ['left', 'top', 'width', 'height'] as const) expect(actual[key], key).toBeCloseTo(expected[key], 1);
}

test.each(['horizontal', 'vertical'] as const)('%s selection slides a single indicator between the actual wrapped items', (orientation) => {
  render('a', orientation);
  const slider = indicator();
  expect(slider.hidden).toBe(false);
  expect(slider.getAnimations()).toHaveLength(0);
  expectAligned();
  render('b', orientation);
  expect(indicator()).toBe(slider);
  const animation = slider.getAnimations()[0];
  expect(animation).toBeDefined();
  animation.pause();
  animation.currentTime = Number(animation.effect!.getTiming().duration) / 2;
  const axis = orientation === 'vertical' ? 'top' : 'left';
  const first = host.querySelector<HTMLElement>('[data-value="a"]')!.getBoundingClientRect()[axis];
  const destination = selected().getBoundingClientRect()[axis];
  const halfway = slider.getBoundingClientRect()[axis];
  expect(halfway).toBeGreaterThan(first);
  expect(halfway).toBeLessThan(destination);
  animation.finish();
  expectAligned();
  expect(slider.getAttribute('aria-hidden')).toBe('true');
  expect(getComputedStyle(slider).pointerEvents).toBe('none');
});

test('rapid selection interrupts the move at its painted position and ends at the latest selection', () => {
  render('a');
  render('b');
  const first = indicator().getAnimations()[0];
  first.pause();
  first.currentTime = Number(first.effect!.getTiming().duration) / 3;
  const before = indicator().getBoundingClientRect().left;
  render('c');
  const second = indicator().getAnimations()[0];
  expect(second).not.toBe(first);
  expect(first.playState).toBe('idle');
  second.pause();
  second.currentTime = 0;
  expect(indicator().getBoundingClientRect().left).toBeCloseTo(before, 1);
  second.finish();
  expectAligned();
  expect(host.querySelectorAll('[data-slot="selection-indicator"]')).toHaveLength(1);
  expect(host.querySelectorAll('[role="radio"][aria-checked="true"]')).toHaveLength(1);
});

test('missing selection hides and cancels the indicator; its next appearance starts at the selected item', () => {
  render('a');
  render('b');
  render('missing');
  expect(indicator().hidden).toBe(true);
  expect(indicator().getAnimations()).toHaveLength(0);
  expect(host.querySelector('[role="radio"][aria-checked="true"]')).toBeNull();
  render('c');
  expect(indicator().hidden).toBe(false);
  expect(indicator().getAnimations()).toHaveLength(0);
  expectAligned();
});

test('resizing cancels an ongoing slide and recalibrates, including size changes outside React', async () => {
  render('a');
  render('b');
  const animation = indicator().getAnimations()[0];
  animation.pause();
  animation.currentTime = Number(animation.effect!.getTiming().duration) / 3;
  render('b', 'horizontal', 88);
  expect(animation.playState).toBe('idle');
  expectAligned();
  expect(indicator().getAnimations()).toHaveLength(0);
  for (const item of host.querySelectorAll<HTMLElement>('[role="radio"]')) item.style.width = '96px';
  await vi.waitFor(expectAligned);
  expect(indicator().getAnimations()).toHaveLength(0);
});

test('the indicator shares the scroll content coordinates and introduces no extra horizontal overflow', () => {
  render('c', 'vertical');
  const group = host.querySelector<HTMLElement>('[role="radiogroup"]')!;
  expect(group.scrollTop).toBeGreaterThan(0);
  expectAligned();
  group.scrollTop = 0;
  expectAligned();
  expect(group.scrollWidth).toBe(group.clientWidth);
  expect(selected().dataset.value).toBe('c');
});

test.each([
  { border: '1px solid black', padding: '0px' },
  { border: '0px solid transparent', padding: '2px' },
])('border=$border and padding=$padding keep the indicator size stable throughout a move', ({ border, padding }) => {
  host.style.setProperty('--selection-indicator-border', border);
  host.style.setProperty('--selection-indicator-padding', padding);
  render('a');
  render('b');
  const slider = indicator();
  const animation = slider.getAnimations()[0];
  animation.pause();
  for (const progress of [0, 0.5, 1]) {
    animation.currentTime = Number(animation.effect!.getTiming().duration) * progress;
    const actual = slider.getBoundingClientRect();
    const expected = selected().getBoundingClientRect();
    expect(actual.width).toBeCloseTo(expected.width, 1);
    expect(actual.height).toBeCloseTo(expected.height, 1);
  }
});

test('reduced motion cancels an ongoing slide and makes later selections immediate', async () => {
  try {
    render('a');
    render('b');
    const animation = indicator().getAnimations()[0];
    animation.pause();
    animation.currentTime = Number(animation.effect!.getTiming().duration) / 3;
    await cdp().send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await vi.waitFor(() => expect(indicator().getAnimations()).toHaveLength(0));
    expectAligned();
    render('c');
    expect(indicator().getAnimations()).toHaveLength(0);
    expectAligned();
  } finally {
    await cdp().send('Emulation.setEmulatedMedia', { features: [] });
  }
});
