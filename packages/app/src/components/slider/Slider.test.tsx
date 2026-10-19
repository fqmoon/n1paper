// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import '../../style.css';
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { userEvent } from 'vitest/browser';
import { expect, test, vi } from 'vitest';

import { Slider } from './Slider';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

test('supports keyboard steps and endpoints while keeping the value label in sync', async () => {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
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
    act(() => root.render(<Fixture />));
    const slider = container.querySelector<HTMLInputElement>('input')!;
    expect(slider.labels?.[0].textContent).toBe('强度');
    act(() => slider.focus());

    for (const [key, expected] of [['ArrowRight', 20], ['End', 40], ['Home', 10]] as const) {
      await act(async () => { await userEvent.keyboard(`{${key}}`); });
      expect(onValueChange).toHaveBeenLastCalledWith(expected);
      expect(slider.value).toBe(String(expected));
      expect(slider.getAttribute('aria-valuetext')).toBe(`${expected}%`);
      expect(container.querySelector('output')?.textContent).toBe(`${expected}%`);
    }
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});
