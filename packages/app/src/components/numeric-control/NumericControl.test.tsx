// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';

import { NumericControl, type NumericControlProps } from './NumericControl';
import '../../style.css';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface Store {
  value: number;
  calls: number[];
  /** Simulates an owner that ignores writes while interactions are blocked. */
  reject: boolean;
  /** Simulates an owner whose target is no longer valid. */
  stale: boolean;
  /** Turns the target invalid during the read-back that follows an accepted write. */
  invalidateAfterWrite: boolean;
}

type ControlConfig = Partial<Omit<NumericControlProps, 'value' | 'getCurrentValue' | 'onChange'>> & {
  /** Mirrors accepted writes into React state, like the real owner does. */
  sync?: boolean;
};

interface HarnessProps extends ControlConfig {
  store: Store;
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
// A stable rule keeps ordinary re-renders from looking like a configuration change.
const defaultNormalize = (candidate: number) => Math.round(clamp(candidate, 0, 100));

function Harness({ store, sync = true, ...props }: HarnessProps) {
  const [, forceRerender] = useState(0);
  return <NumericControl
    value={store.value}
    min={0}
    max={100}
    step={1}
    dragMode="linear"
    dragSensitivity={100}
    normalize={defaultNormalize}
    label="Value"
    getCurrentValue={() => (store.stale ? null : store.value)}
    onChange={(next) => {
      store.calls.push(next);
      if (store.reject) return;
      store.value = next;
      if (store.invalidateAfterWrite) store.stale = true;
      if (sync) forceRerender((count) => count + 1);
    }}
    {...props}
  />;
}

let reactRoot: Root | undefined;

function setup(initial: number, config: ControlConfig = {}) {
  const container = document.createElement('div');
  document.body.append(container);
  reactRoot = createRoot(container);
  const store: Store = { value: initial, calls: [], reject: false, stale: false, invalidateAfterWrite: false };
  const render = (next: ControlConfig = {}) => act(() => {
    reactRoot?.render(<Harness store={store} {...config} {...next} />);
  });
  render();
  return {
    store,
    render,
    control: () => container.querySelector<HTMLButtonElement>('button[role="slider"]')!,
    unmount: () => act(() => { reactRoot?.unmount(); reactRoot = undefined; }),
  };
}

function pointerEvent(type: string, options: PointerEventInit = {}) {
  return new PointerEvent(type, { bubbles: true, pointerId: 1, pointerType: 'mouse', button: 0, isPrimary: true, ...options });
}

function startPointer(control: HTMLButtonElement, x: number, pointerId = 1, pointerType = 'mouse') {
  const captured = new Set<number>();
  control.setPointerCapture = vi.fn((id: number) => { captured.add(id); });
  control.hasPointerCapture = vi.fn((id: number) => captured.has(id));
  control.releasePointerCapture = vi.fn((id: number) => { captured.delete(id); });
  control.dispatchEvent(pointerEvent('pointerdown', { pointerId, pointerType, clientX: x }));
  return captured;
}

function movePointer(control: HTMLButtonElement, x: number, pointerId = 1, pointerType = 'mouse') {
  control.dispatchEvent(pointerEvent('pointermove', { pointerId, pointerType, clientX: x }));
}

function endPointer(control: HTMLButtonElement, type: 'pointerup' | 'pointercancel' | 'lostpointercapture' = 'pointerup', pointerId = 1) {
  control.dispatchEvent(pointerEvent(type, { pointerId }));
}

function pressKey(control: HTMLButtonElement, key: string, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  act(() => control.dispatchEvent(event));
  return event;
}

function wheel(control: HTMLButtonElement, deltaY: number, deltaMode = 0, timeStamp?: number) {
  const event = new WheelEvent('wheel', { deltaY, deltaMode, bubbles: true, cancelable: true });
  if (timeStamp !== undefined) Object.defineProperty(event, 'timeStamp', { value: timeStamp });
  act(() => control.dispatchEvent(event));
  return event;
}

afterEach(() => {
  if (reactRoot) act(() => reactRoot?.unmount());
  reactRoot = undefined;
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

test('renders an accessible slider with the full value while the display may be formatted', () => {
  const { control } = setup(1.5, {
    label: 'Size',
    id: 'size-control',
    title: '自定义提示',
    className: 'custom',
    formatValue: (current) => current.toFixed(3),
  });
  const element = control();
  expect(element.getAttribute('role')).toBe('slider');
  expect(element.getAttribute('aria-label')).toBe('Size');
  expect(element.getAttribute('aria-orientation')).toBe('horizontal');
  expect(element.id).toBe('size-control');
  expect(element.title).toBe('自定义提示');
  expect(element.className).toContain('custom');
  expect(element.getAttribute('aria-valuemin')).toBe('0');
  expect(element.getAttribute('aria-valuemax')).toBe('100');
  expect(element.getAttribute('aria-valuenow')).toBe('1.5');
  expect(element.getAttribute('aria-valuetext')).toBe('1.5');
  expect(element.textContent).toContain('1.500');
  expect(element.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
});

test.each([
  [1.5, '1.50'],
  [-0.5, '-0.50'],
  [1.234, '1.23'],
  [1.236, '1.24'],
  [0.01, '0.01'],
  [0.001, '1.00e-3'],
  [Math.fround(1e-40), '1.00e-40'],
  [1e8, '1.00e+8'],
  [0, '0'],
  [5, '5'],
])('defaults the displayed value %s to %s without changing precision or writing', (value, displayed) => {
  const { control, store } = setup(value);
  expect(control().textContent).toBe(displayed);
  expect(control().getAttribute('aria-valuenow')).toBe(String(value));
  expect(control().getAttribute('aria-valuetext')).toBe(String(value));
  expect(control().title).toContain(String(value));
  expect(store.calls).toEqual([]);
});

test('defaults the title to the full value and the interaction hints', () => {
  const { control } = setup(1.5);
  expect(control().title).toBe('1.5（左右拖动调整，滚轮或方向键微调）');
});

test('maps the configured pixel span to the full linear range and discards boundary overshoot', () => {
  const { control, store } = setup(50, {
    min: 0,
    max: 200,
    dragSensitivity: 200,
    normalize: (candidate) => clamp(candidate, 0, 200),
  });
  const element = control();
  act(() => { startPointer(element, 0); movePointer(element, 50); });
  expect(store.value).toBe(100);
  act(() => movePointer(element, 25));
  expect(store.value).toBe(75);
  act(() => movePointer(element, 250));
  expect(store.value).toBe(200);
  act(() => movePointer(element, 240));
  expect(store.value).toBe(190);
  act(() => endPointer(element));
});

test('maps logarithmic drags to doublings and clamps at both ends', () => {
  const { control, store } = setup(5, {
    min: 1,
    max: 100,
    dragMode: 'logarithmic',
    dragSensitivity: 80,
    normalize: (candidate) => Math.round(clamp(candidate, 1, 100)),
  });
  const element = control();
  act(() => { startPointer(element, 0); movePointer(element, 80); });
  expect(store.value).toBe(10);
  act(() => movePointer(element, 160));
  expect(store.value).toBe(20);
  act(() => movePointer(element, 480));
  expect(store.value).toBe(100);
  act(() => movePointer(element, 464));
  expect(store.value).toBe(Math.round(100 * 2 ** (-16 / 80)));
  act(() => movePointer(element, -320));
  expect(store.value).toBe(1);
  act(() => movePointer(element, -240));
  expect(store.value).toBe(2);
  act(() => endPointer(element));
});

test('accumulates fractional travel for integer steps instead of dropping small moves', () => {
  const { control, store } = setup(3, {
    min: 0,
    max: 10,
    dragSensitivity: 100,
    normalize: (candidate) => Math.round(clamp(candidate, 0, 10)),
  });
  const element = control();
  act(() => { startPointer(element, 0); movePointer(element, 4); });
  expect(store.calls).toEqual([]);
  act(() => movePointer(element, 8));
  expect(store.calls).toEqual([4]);
  act(() => movePointer(element, 6));
  expect(store.calls).toEqual([4]);
  act(() => movePointer(element, 2));
  expect(store.calls).toEqual([4, 3]);
  act(() => endPointer(element));
});

test('writes the normalized f32 candidate and keeps dragging while the read-back matches it', () => {
  const { control, store } = setup(1, {
    min: 0,
    max: 10,
    step: 0.01,
    dragSensitivity: 1000,
    normalize: (candidate) => {
      const rounded = Math.fround(candidate);
      return Number.isFinite(rounded) && rounded >= 0 && rounded <= 10 ? rounded : null;
    },
  });
  const element = control();
  act(() => { startPointer(element, 0); movePointer(element, 3); });
  expect(store.calls).toHaveLength(1);
  expect(store.calls[0]).toBe(Math.fround(1.03));
  expect(store.calls[0]).not.toBe(1.03);
  act(() => movePointer(element, 6));
  act(() => movePointer(element, 9));
  expect(store.calls).toHaveLength(3);
  // A fourth move still changes the value, so the normalized read-back never ended the session.
  act(() => movePointer(element, 15));
  expect(store.calls).toHaveLength(4);
  expect(store.value).toBe(store.calls[3]);
  act(() => endPointer(element));
});

test('steps fractional f32 values by an integer step without rounding the current value', () => {
  const { control, store } = setup(0.5, {
    min: 0,
    max: 100,
    step: 1,
    normalize: (candidate) => {
      const rounded = Math.fround(candidate);
      return rounded >= 0 && rounded <= 100 ? rounded : null;
    },
  });
  const element = control();
  pressKey(element, 'ArrowRight');
  expect(store.value).toBe(1.5);
  pressKey(element, 'ArrowLeft');
  expect(store.value).toBe(0.5);
  expect(store.calls).toEqual([1.5, 0.5]);
});

test('skips unusable candidates without writing and resumes once they become usable', () => {
  const { control, store } = setup(1, {
    min: 0,
    max: 10,
    dragSensitivity: 100,
    normalize: (candidate) => (candidate > 8 ? null : candidate),
  });
  const element = control();
  act(() => { startPointer(element, 0); movePointer(element, 20); });
  expect(store.calls).toEqual([3]);
  act(() => movePointer(element, 100));
  expect(store.calls).toEqual([3]);
  act(() => movePointer(element, 60));
  expect(store.calls).toEqual([3, 6]);
  act(() => endPointer(element));
});

test('ends the drag when the owner rejects a write', () => {
  const { control, store } = setup(5, {
    min: 1,
    max: 100,
    dragMode: 'logarithmic',
    dragSensitivity: 80,
    normalize: (candidate) => Math.round(clamp(candidate, 1, 100)),
  });
  const element = control();
  store.reject = true;
  act(() => { startPointer(element, 0); movePointer(element, 40); });
  expect(store.calls).toEqual([7]);
  act(() => movePointer(element, 80));
  expect(store.calls).toEqual([7]);
  expect(store.value).toBe(5);
  act(() => endPointer(element));

  store.reject = false;
  act(() => { startPointer(element, 0); movePointer(element, 80); endPointer(element); });
  expect(store.calls).toEqual([7, 10]);
});

test('an external value change ends the drag', () => {
  const { control, store, render } = setup(5, {
    min: 1,
    max: 100,
    dragMode: 'logarithmic',
    dragSensitivity: 80,
    normalize: (candidate) => Math.round(clamp(candidate, 1, 100)),
  });
  const element = control();
  act(() => { startPointer(element, 0); movePointer(element, 80); });
  expect(store.value).toBe(10);
  store.value = 30;
  render();
  act(() => movePointer(element, 160));
  expect(store.calls).toEqual([10]);
  expect(store.value).toBe(30);
});

test('wheel accumulates 40px steps and honours pixel, line, and page deltas', () => {
  const { control, store } = setup(5);
  const element = control();
  expect(wheel(element, 39, 0, 1000).defaultPrevented).toBe(true);
  wheel(element, 1, 0, 1100);
  expect(store.value).toBe(4);
  wheel(element, -40, 0, 1200);
  expect(store.value).toBe(5);
  wheel(element, 3, 1, 1300);
  wheel(element, 1, 1, 1400);
  expect(store.value).toBe(4);
  Object.defineProperty(element, 'clientHeight', { configurable: true, value: 80 });
  wheel(element, -1, 2, 1500);
  expect(store.value).toBe(6);
  expect(store.calls).toEqual([4, 5, 4, 6]);
});

test('wheel accumulation resets after an idle gap', () => {
  const { control, store } = setup(5);
  const element = control();
  wheel(element, 39, 0, 1000);
  wheel(element, 39, 0, 1300);
  expect(store.calls).toEqual([]);
  wheel(element, 1, 0, 1400);
  expect(store.calls).toEqual([4]);
});

test('wheel accumulation restarts when the value changes externally', () => {
  const { control, store, render } = setup(20);
  const element = control();
  wheel(element, 30, 0, 1000);
  store.value = 40;
  render();
  wheel(element, 10, 0, 1100);
  expect(store.calls).toEqual([]);
  wheel(element, 30, 0, 1200);
  expect(store.calls).toEqual([39]);
});

test('wheel clears its accumulation when a step is rejected or the target turns invalid after a write', () => {
  const { control, store } = setup(5);
  const element = control();

  store.reject = true;
  wheel(element, -60, 0, 1000);
  expect(store.calls).toEqual([6]);
  wheel(element, -30, 0, 1100);
  expect(store.calls).toEqual([6]);
  wheel(element, -10, 0, 1200);
  // Rejection leaves the business value at 5, so the next fresh step requests 6 again.
  expect(store.calls).toEqual([6, 6]);

  store.reject = false;
  store.invalidateAfterWrite = true;
  wheel(element, -60, 0, 1300);
  expect(store.calls).toEqual([6, 6, 6]);
  expect(store.stale).toBe(true);
  store.invalidateAfterWrite = false;
  store.stale = false;
  wheel(element, -30, 0, 1400);
  expect(store.calls).toEqual([6, 6, 6]);
  wheel(element, -10, 0, 1500);
  expect(store.calls).toEqual([6, 6, 6, 7]);
});

test('leaves zoom gestures and empty wheel deltas to the browser', () => {
  const { control, store } = setup(5);
  const element = control();
  for (const init of [{ ctrlKey: true }, { metaKey: true }, { deltaY: 0 }]) {
    const event = new WheelEvent('wheel', { deltaY: 40, bubbles: true, cancelable: true, ...init });
    act(() => element.dispatchEvent(event));
    expect(event.defaultPrevented).toBe(false);
  }
  expect(store.calls).toEqual([]);
});

test('a fixed range never writes and leaves wheel gestures to the page', () => {
  const { control, store } = setup(5, {
    min: 5,
    max: 5,
    step: 0,
    normalize: (candidate) => candidate,
  });
  const element = control();
  expect(wheel(element, -40, 0, 1000).defaultPrevented).toBe(false);
  expect(pressKey(element, 'ArrowRight').defaultPrevented).toBe(false);
  const down = pointerEvent('pointerdown', { clientX: 0 });
  act(() => element.dispatchEvent(down));
  expect(down.defaultPrevented).toBe(false);
  act(() => { movePointer(element, 80); endPointer(element); });
  expect(store.calls).toEqual([]);
  expect(store.value).toBe(5);
});

test('clamps keyboard and wheel steps to the range before normalizing so endpoints stay reachable', () => {
  const rangeCheckedF32 = (candidate: number) => {
    const rounded = Math.fround(candidate);
    return rounded >= 0 && rounded <= 10 ? rounded : null;
  };
  const { control, store, render } = setup(9.95, { min: 0, max: 10, step: 0.1, normalize: rangeCheckedF32 });
  const element = control();
  pressKey(element, 'ArrowRight');
  expect(store.value).toBe(10);
  pressKey(element, 'ArrowRight');
  expect(store.calls).toEqual([10]);

  store.value = 9.95;
  render();
  wheel(element, -40, 0, 1000);
  expect(store.value).toBe(10);
  expect(store.calls).toEqual([10, 10]);
});

test('clamps an out-of-range keyboard step to the endpoint', () => {
  const { control, store } = setup(150, { normalize: defaultNormalize });
  pressKey(control(), 'ArrowRight');
  expect(store.calls).toEqual([100]);
});

test('accepts primary mouse, touch, and pen pointers and ignores non-primary or secondary presses', () => {
  const { control, store } = setup(0, {
    min: 0,
    max: 200,
    dragSensitivity: 200,
    normalize: (candidate) => clamp(candidate, 0, 200),
  });
  const element = control();
  act(() => {
    for (const [pointerId, pointerType] of [[1, 'mouse'], [2, 'touch'], [3, 'pen']] as const) {
      startPointer(element, 0, pointerId, pointerType);
      movePointer(element, 50, pointerId, pointerType);
      endPointer(element, 'pointerup', pointerId);
    }
  });
  expect(store.value).toBe(150);

  act(() => {
    element.dispatchEvent(pointerEvent('pointerdown', { button: 0, isPrimary: false, pointerId: 4, clientX: 0 }));
    movePointer(element, 50, 4);
    element.dispatchEvent(pointerEvent('pointerdown', { button: 2, pointerId: 5, clientX: 0 }));
    movePointer(element, 50, 5);
  });
  expect(store.value).toBe(150);
  expect(store.calls).toEqual([50, 100, 150]);
});

test.each(['pointerup', 'pointercancel', 'lostpointercapture'] as const)('%s ends the interaction', (endType) => {
  const { control, store } = setup(0, {
    min: 0,
    max: 200,
    dragSensitivity: 200,
    normalize: (candidate) => clamp(candidate, 0, 200),
  });
  const element = control();
  act(() => { startPointer(element, 0); movePointer(element, 50); });
  expect(store.value).toBe(50);
  act(() => { endPointer(element, endType); movePointer(element, 100); });
  expect(store.calls).toEqual([50]);
});

test('disabled ends a running interaction and ignores pointer, wheel, and keyboard input', () => {
  const { control, store, render } = setup(0, {
    min: 0,
    max: 200,
    dragSensitivity: 200,
    normalize: (candidate) => clamp(candidate, 0, 200),
  });
  const element = control();
  act(() => { startPointer(element, 0); movePointer(element, 50); });
  expect(store.value).toBe(50);

  render({ disabled: true });
  expect(element.disabled).toBe(true);
  act(() => movePointer(element, 100));
  expect(wheel(element, -40, 0, 1000).defaultPrevented).toBe(false);
  expect(pressKey(element, 'ArrowRight').defaultPrevented).toBe(false);
  expect(store.calls).toEqual([50]);

  render({ disabled: false });
  act(() => { startPointer(element, 0); movePointer(element, 20); endPointer(element); });
  expect(store.value).toBe(70);
});

test('unmount ends the interaction and removes the native wheel listener', () => {
  const { control, store, unmount } = setup(0, {
    min: 0,
    max: 200,
    dragSensitivity: 200,
    normalize: (candidate) => clamp(candidate, 0, 200),
  });
  const element = control();
  act(() => { startPointer(element, 0); movePointer(element, 50); });
  expect(store.value).toBe(50);
  unmount();
  act(() => movePointer(element, 100));
  expect(wheel(element, -40, 0, 1000).defaultPrevented).toBe(false);
  expect(store.calls).toEqual([50]);
});

test('numeric configuration changes end the interaction while a plain re-render does not', () => {
  const { control, store, render } = setup(0, {
    min: 0,
    max: 200,
    dragSensitivity: 200,
    normalize: (candidate) => clamp(candidate, 0, 200),
  });
  const element = control();
  act(() => { startPointer(element, 0); movePointer(element, 50); });
  expect(store.value).toBe(50);

  // New callback identities alone must not cancel the session.
  render();
  act(() => movePointer(element, 100));
  expect(store.value).toBe(100);

  render({ step: 5 });
  act(() => movePointer(element, 150));
  expect(store.value).toBe(100);

  render({ step: 1, max: 300 });
  act(() => movePointer(element, 200));
  expect(store.value).toBe(100);
});

test('a changed normalization rule ends the interaction', () => {
  const first = (candidate: number) => candidate;
  const second = (candidate: number) => clamp(candidate, 0, 200);
  const { control, store, render } = setup(0, { min: 0, max: 200, dragSensitivity: 200, normalize: first });
  const element = control();
  act(() => { startPointer(element, 0); movePointer(element, 50); });
  expect(store.value).toBe(50);
  render({ normalize: second });
  act(() => movePointer(element, 100));
  expect(store.calls).toEqual([50]);
});

test('accumulates synchronous moves without an optimistic business value', () => {
  const { control, store } = setup(0, {
    min: 0,
    max: 100,
    normalize: (candidate) => clamp(candidate, 0, 100),
    sync: false,
  });
  const element = control();
  act(() => {
    startPointer(element, 0);
    for (const x of [10, 20, 30, 40]) movePointer(element, x);
    endPointer(element);
  });
  expect(store.calls).toEqual([10, 20, 30, 40]);
  expect(store.value).toBe(40);
  // The rendered value still comes from the owner, so no write was produced by a read or a render.
  expect(element.getAttribute('aria-valuenow')).toBe('0');
});

test('renders an out-of-range value without writing it back on mount or read', () => {
  const { control, store } = setup(150, {
    min: 1,
    max: 100,
    dragMode: 'logarithmic',
    dragSensitivity: 80,
    normalize: (candidate) => Math.round(clamp(candidate, 1, 100)),
  });
  expect(store.calls).toEqual([]);
  expect(control().getAttribute('aria-valuenow')).toBe('150');
  act(() => { startPointer(control(), 0); movePointer(control(), 0); endPointer(control()); });
  expect(store.calls).toEqual([]);
});

test('stops interacting once the target becomes invalid', () => {
  const { control, store } = setup(5, {
    min: 1,
    max: 100,
    dragMode: 'logarithmic',
    dragSensitivity: 80,
    normalize: (candidate) => Math.round(clamp(candidate, 1, 100)),
  });
  const element = control();
  act(() => { startPointer(element, 0); movePointer(element, 80); });
  expect(store.value).toBe(10);
  store.stale = true;
  act(() => movePointer(element, 160));
  expect(store.calls).toEqual([10]);
  expect(wheel(element, 40, 0, 1000).defaultPrevented).toBe(false);
  const down = pointerEvent('pointerdown', { clientX: 0 });
  act(() => element.dispatchEvent(down));
  expect(down.defaultPrevented).toBe(false);
  expect(store.calls).toEqual([10]);
});

test('keyboard steps integer values from the rounded current value and respects bounds and modifiers', () => {
  const { control, store } = setup(2.4, {
    normalize: (candidate) => clamp(Math.round(candidate), 0, 100),
  });
  const element = control();
  expect(pressKey(element, 'ArrowRight').defaultPrevented).toBe(true);
  expect(store.value).toBe(3);
  pressKey(element, 'ArrowUp');
  expect(store.value).toBe(4);
  pressKey(element, 'ArrowLeft');
  expect(store.value).toBe(3);
  pressKey(element, 'ArrowDown');
  expect(store.value).toBe(2);
  pressKey(element, 'Home');
  expect(store.value).toBe(0);
  pressKey(element, 'ArrowLeft');
  pressKey(element, 'End');
  expect(store.value).toBe(100);
  pressKey(element, 'ArrowRight');
  expect(store.calls).toEqual([3, 4, 3, 2, 0, 100]);

  const modified = pressKey(element, 'ArrowRight', { ctrlKey: true });
  expect(modified.defaultPrevented).toBe(false);
  expect(store.calls).toEqual([3, 4, 3, 2, 0, 100]);
});

test('keyboard adds fractional steps without rounding the current value', () => {
  const { control, store } = setup(1.1, {
    min: 0,
    max: 10,
    step: 0.25,
    normalize: (candidate) => candidate,
  });
  const element = control();
  pressKey(element, 'ArrowRight');
  expect(store.calls).toHaveLength(1);
  expect(store.calls[0]).toBeCloseTo(1.35);
  pressKey(element, 'ArrowLeft');
  expect(store.calls).toHaveLength(2);
  expect(store.calls[1]).toBeCloseTo(1.1);
});

test('supports negative values, zero, and boundaries with integer steps', () => {
  const { control, store } = setup(-1, {
    min: -5,
    max: 5,
    normalize: (candidate) => clamp(Math.round(candidate), -5, 5),
  });
  const element = control();
  pressKey(element, 'ArrowLeft');
  expect(store.value).toBe(-2);
  pressKey(element, 'Home');
  expect(store.value).toBe(-5);
  pressKey(element, 'ArrowLeft');
  pressKey(element, 'ArrowRight');
  expect(store.value).toBe(-4);
  for (let step = 0; step < 4; step++) pressKey(element, 'ArrowRight');
  expect(store.value).toBe(0);
  pressKey(element, 'End');
  expect(store.value).toBe(5);
  expect(store.calls).toEqual([-2, -5, -4, -3, -2, -1, 0, 5]);
});
