// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import '../../style.css';
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { cdp, userEvent } from 'vitest/browser';
import { expect, test, vi } from 'vitest';

import { Slider } from './Slider';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function setup() {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  return {
    container,
    root,
    unmount() {
      act(() => root.unmount());
      container.remove();
    },
  };
}

function centerX(element: Element): number {
  const rect = element.getBoundingClientRect();
  return rect.left + rect.width / 2;
}

test('supports Tab, keyboard steps and endpoints while keeping the accessible value in sync', async () => {
  const { container, root, unmount } = setup();
  const onValueChange = vi.fn();

  function Fixture() {
    const [value, setValue] = useState(10);
    return <Slider
      id="keyboard-slider" label="强度" value={value}
      min={10} max={40} step={10}
      formatValue={(next) => `${next}%`}
      onValueChange={(next) => { onValueChange(next); setValue(next); }}
    />;
  }

  try {
    act(() => root.render(<><button type="button">起点</button><Fixture /></>));
    const input = container.querySelector<HTMLInputElement>('input')!;
    const thumb = container.querySelector<HTMLElement>('[data-slot="slider-thumb"]')!;
    await expect.element(input).toHaveAccessibleName('强度');
    act(() => container.querySelector('button')!.focus());
    await act(async () => { await userEvent.keyboard('{Tab}'); });
    expect(document.activeElement).toBe(input);
    expect(input.matches(':focus-visible')).toBe(true);
    expect(getComputedStyle(thumb).outlineStyle).toBe('solid');
    expect(parseFloat(getComputedStyle(thumb).outlineWidth)).toBeGreaterThan(0);
    expect(container.querySelector('output')?.htmlFor.contains(input.id)).toBe(true);

    for (const [key, expected] of [['ArrowRight', 20], ['End', 40], ['Home', 10]] as const) {
      await act(async () => { await userEvent.keyboard(`{${key}}`); });
      expect(onValueChange).toHaveBeenLastCalledWith(expected);
      expect(input.value).toBe(String(expected));
      expect(input.getAttribute('aria-valuetext')).toBe(`${expected}%`);
      expect(container.querySelector('output')?.textContent).toBe(`${expected}%`);
    }
  } finally {
    unmount();
  }
});

test('aligns every value with its tick despite unequal label widths and different thumb sizes', () => {
  const { container, root, unmount } = setup();
  container.style.width = '240px';
  const labels = ['关闭', '15', '30', '60', '无限制'];

  try {
    for (const width of ['20px', '32px']) {
      for (let value = 0; value < labels.length; value += 1) {
        act(() => root.render(<Slider
          id="frame-rate" label="帧率" value={value}
          min={0} max={labels.length - 1} step={1}
          onValueChange={() => {}}
          formatTick={(index) => labels[index]}
        />));
        const thumb = container.querySelector<HTMLElement>('[data-slot="slider-thumb"]')!;
        thumb.style.width = width;
        const ticks = Array.from(container.querySelectorAll<HTMLElement>('[data-slot="slider-tick"]'));
        const track = container.querySelector('[data-slot="slider-track"]')!.getBoundingClientRect();
        const bounds = container.getBoundingClientRect();
        expect(Math.abs(centerX(thumb) - centerX(ticks[value]))).toBeLessThanOrEqual(1);
        ticks.forEach((tick, index) => {
          const rect = tick.getBoundingClientRect();
          expect(tick.textContent).toBe(labels[index]);
          expect(Math.abs(centerX(tick) - (track.left + track.width * index / (labels.length - 1)))).toBeLessThanOrEqual(1);
          expect(rect.left).toBeGreaterThanOrEqual(bounds.left);
          expect(rect.right).toBeLessThanOrEqual(bounds.right);
        });
      }
    }
  } finally {
    unmount();
  }
});

test('updates the controlled value from a track click and touch drag', async () => {
  const { container, root, unmount } = setup();
  container.style.width = '280px';
  const onValueChange = vi.fn();
  let touchActive = false;

  function Fixture() {
    const [value, setValue] = useState(20);
    return <Slider
      id="pointer-slider" label="强度" value={value}
      min={0} max={100} step={10}
      onValueChange={(next) => { onValueChange(next); setValue(next); }}
    />;
  }

  try {
    act(() => root.render(<Fixture />));
    const control = container.querySelector<HTMLElement>('[data-slot="slider-control"]')!;
    const bounds = control.getBoundingClientRect();
    await act(async () => { await userEvent.click(control); });
    expect(onValueChange).toHaveBeenLastCalledWith(50);

    await act(async () => {
      await cdp().send('Input.dispatchTouchEvent', {
        type: 'touchStart', touchPoints: [{ x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 }],
      });
    });
    touchActive = true;
    for (const value of [80, 100]) {
      await act(async () => {
        await cdp().send('Input.dispatchTouchEvent', {
          type: 'touchMove', touchPoints: [{ x: bounds.left + bounds.width * value / 100, y: bounds.top + bounds.height / 2 }],
        });
        // CDP acknowledges the gesture before the browser necessarily delivers its touchmove.
        await vi.waitFor(() => expect(onValueChange).toHaveBeenLastCalledWith(value));
      });
      expect(container.querySelector('input')?.value).toBe(String(value));
      expect(container.querySelector('output')?.textContent).toBe(String(value));
    }
    await act(async () => { await cdp().send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); });
    touchActive = false;
    const thumb = container.querySelector('[data-slot="slider-thumb"]')!;
    const lastTick = container.querySelector('[data-slot="slider-tick"]:last-child')!;
    expect(Math.abs(centerX(thumb) - centerX(lastTick))).toBeLessThanOrEqual(1);
  } finally {
    if (touchActive) {
      await act(async () => { await cdp().send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] }); });
    }
    unmount();
  }
});

test('keeps the accessible name, keyboard steps and value percentage in the compact appearance without ticks', async () => {
  const { container, root, unmount } = setup();
  const onValueChange = vi.fn();

  function Fixture() {
    const [value, setValue] = useState(20);
    return <Slider
      id="compact-keyboard" label="背景透明度" value={value}
      appearance="compact"
      min={0} max={100} step={10}
      formatValue={(next) => `${next}%`}
      formatTick={(next) => `${next}%`}
      onValueChange={(next) => { onValueChange(next); setValue(next); }}
    />;
  }

  try {
    act(() => root.render(<><button type="button">起点</button><Fixture /></>));
    const input = container.querySelector<HTMLInputElement>('input')!;
    // Compact drops the tick row: neither an absent tick nor a hidden one counts as displayed.
    const displayedTicks = Array.from(container.querySelectorAll<HTMLElement>('[data-slot="slider-tick"]'))
      .filter((tick) => tick.getClientRects().length > 0);
    expect(displayedTicks).toHaveLength(0);

    await expect.element(input).toHaveAccessibleName('背景透明度');
    expect(container.querySelector('output')?.htmlFor.contains(input.id)).toBe(true);
    expect(container.querySelector('output')?.textContent).toBe('20%');

    act(() => container.querySelector('button')!.focus());
    await act(async () => { await userEvent.keyboard('{Tab}'); });
    expect(document.activeElement).toBe(input);

    for (const [key, expected] of [['ArrowRight', 30], ['End', 100], ['Home', 0]] as const) {
      await act(async () => { await userEvent.keyboard(`{${key}}`); });
      expect(onValueChange).toHaveBeenLastCalledWith(expected);
      expect(input.value).toBe(String(expected));
      expect(input.getAttribute('aria-valuetext')).toBe(`${expected}%`);
      expect(container.querySelector('output')?.textContent).toBe(`${expected}%`);
    }
  } finally {
    unmount();
  }
});

test('keeps track hit-testing and the thumb on the track inside a narrow container in the compact appearance', async () => {
  const { container, root, unmount } = setup();
  container.style.width = '150px';
  const onValueChange = vi.fn();

  function Fixture() {
    const [value, setValue] = useState(0);
    return <Slider
      id="compact-hit" label="背景" value={value}
      appearance="compact"
      min={0} max={100} step={10}
      onValueChange={(next) => { onValueChange(next); setValue(next); }}
    />;
  }

  try {
    act(() => root.render(<Fixture />));
    const input = container.querySelector<HTMLInputElement>('input')!;
    const control = container.querySelector<HTMLElement>('[data-slot="slider-control"]')!;
    const track = container.querySelector<HTMLElement>('[data-slot="slider-track"]')!;
    const label = document.getElementById(input.getAttribute('aria-labelledby')!)!;
    const bounds = control.getBoundingClientRect();
    const host = container.getBoundingClientRect();

    // The compact row keeps the label beside the track instead of stacking it above.
    const labelRect = label!.getBoundingClientRect();
    expect(labelRect.top).toBeLessThan(bounds.bottom);
    expect(labelRect.bottom).toBeGreaterThan(bounds.top);
    // A narrow host still contains the whole track without horizontal overflow.
    expect(bounds.width).toBeGreaterThan(0);
    expect(bounds.left).toBeGreaterThanOrEqual(host.left - 0.5);
    expect(bounds.right).toBeLessThanOrEqual(host.right + 0.5);

    // Clicking the middle of the narrow track still resolves the midpoint value.
    await act(async () => { await userEvent.click(control, { position: { x: bounds.width / 2, y: bounds.height / 2 } }); });
    expect(onValueChange).toHaveBeenLastCalledWith(50);

    await act(async () => { await userEvent.click(control, { position: { x: bounds.width * 0.25, y: bounds.height / 2 } }); });
    const low = onValueChange.mock.lastCall![0];
    expect(low).toBeGreaterThan(0);
    expect(low).toBeLessThan(50);

    await act(async () => { await userEvent.click(control, { position: { x: bounds.width * 0.75, y: bounds.height / 2 } }); });
    const high = onValueChange.mock.lastCall![0];
    expect(high).toBeGreaterThan(50);
    expect(high).toBeLessThan(100);

    // The rendered thumb stays proportional to the value on the narrow track.
    const thumb = container.querySelector<HTMLElement>('[data-slot="slider-thumb"]')!;
    const trackRect = track.getBoundingClientRect();
    expect(Math.abs(centerX(thumb) - (trackRect.left + trackRect.width * high / 100))).toBeLessThanOrEqual(1.5);
  } finally {
    unmount();
  }
});

test('label clicks never activate the slider and only open help when one is offered', async () => {
  const { container, root, unmount } = setup();
  const onValueChange = vi.fn();
  const render = (help?: { label: string; content: string }, hideLabel = false) => act(() => root.render(
    <Slider
      id="label-behavior"
      label="强度"
      value={30}
      min={0}
      max={100}
      step={10}
      hideLabel={hideLabel}
      help={help}
      onValueChange={onValueChange}
    />,
  ));

  try {
    render();
    const input = container.querySelector<HTMLInputElement>('input')!;
    const label = document.getElementById('label-behavior-label')!;
    await expect.element(input).toHaveAccessibleName('强度');
    act(() => (document.activeElement as HTMLElement | null)?.blur());
    await userEvent.click(label);
    expect(document.activeElement).not.toBe(input);
    expect(document.activeElement).not.toBe(container.querySelector('[data-slot="slider-thumb"]'));
    expect(onValueChange).not.toHaveBeenCalled();
    expect(document.querySelector('[data-slot="help-popover"]')).toBeNull();

    render({ label: '强度帮助', content: '强度说明' });
    await userEvent.click(label);
    await vi.waitFor(() => expect(document.querySelector('[data-slot="help-popover"][data-open]')).not.toBeNull());
    expect(document.activeElement).not.toBe(input);
    expect(onValueChange).not.toHaveBeenCalled();
    await userEvent.click(label);
    await vi.waitFor(() => expect(document.querySelector('[data-slot="help-popover"]')).toBeNull());

    render(undefined, true);
    await expect.element(input).toHaveAccessibleName('强度');
  } finally {
    unmount();
  }
});
