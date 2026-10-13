// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import '../style.css';

import type { ShaderParamDefinition, ShaderParamValue } from 'n1paper';
import { ShaderParamsPanel } from './shader-params-panel';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | undefined;
const definitions: readonly ShaderParamDefinition[] = [
  { name: 'n1_param_float', line: 1, type: 'f32', defaultValue: 1.5, control: 'number' },
  { name: 'n1_param_bounded', line: 2, type: 'f32', defaultValue: 0.5, control: 'number', min: -1, max: 1 },
  { name: 'n1_param_count', line: 3, type: 'i32', defaultValue: 2, control: 'slider', min: 0, max: 5 },
  { name: 'n1_param_integer', line: 4, type: 'i32', defaultValue: 4, control: 'number' },
  { name: 'n1_param_enabled', line: 5, type: 'bool', defaultValue: false, control: 'switch' },
  { name: 'n1_param_hex', line: 6, type: 'color', defaultValue: '#123456FF', control: 'hex' },
  { name: 'n1_param_picker', line: 7, type: 'color', defaultValue: '#654321FF', control: 'picker' },
];
const values: Readonly<Record<string, ShaderParamValue>> = {
  n1_param_float: 1.5,
  n1_param_bounded: 0.5,
  n1_param_count: 2,
  n1_param_integer: 4,
  n1_param_enabled: false,
  n1_param_hex: '#123456FF',
  n1_param_picker: '#654321FF',
};
function render(props: ComponentProps<typeof ShaderParamsPanel>) {
  const container = document.createElement('div');
  document.body.append(container);
  act(() => { root = createRoot(container); root.render(<ShaderParamsPanel {...props} />); });
  return container;
}
function inputFor(container: HTMLElement, name: string) {
  const label = [...container.querySelectorAll<HTMLLabelElement>('label')].find((candidate) => candidate.textContent === name);
  return label ? container.querySelector<HTMLInputElement>(`#${CSS.escape(label.htmlFor)}`) : null;
}
function openColor(container: HTMLElement, name: string) {
  act(() => container.querySelector<HTMLButtonElement>(`[aria-label="编辑 ${name}"]`)!.click());
  return document.querySelector<HTMLElement>(`[data-slot="shader-color-popover"][data-open][aria-label="${name} 颜色面板"]`)!;
}
function closeColor(name: string) {
  act(() => document.querySelector<HTMLButtonElement>(`[aria-label="关闭 ${name} 颜色面板"]`)!.click());
}
function inputValue(input: HTMLInputElement, value: string) {
  act(() => {
    input.focus();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
afterEach(async () => {
  if (root) act(() => root?.unmount());
  root = undefined;
  vi.restoreAllMocks();
  document.body.replaceChildren();
  await page.viewport(414, 896);
});

test('renders distinct numeric, slider, switch, hex-only, and picker controls with unique label targets', () => {
  const container = render({ definitions, values, onChange: vi.fn() });
  expect(container.querySelectorAll('input[type="number"]')).toHaveLength(3);
  expect(container.querySelector('input[type="range"]')?.getAttribute('min')).toBe('0');
  expect(container.querySelector('[role="switch"]')).not.toBeNull();

  expect(container.querySelector('[aria-label="编辑 n1_param_hex"]')).not.toBeNull();
  expect(container.querySelector('[aria-label="编辑 n1_param_picker"]')).not.toBeNull();
  expect(container.querySelector('.react-colorful')).toBeNull();
  expect(document.querySelector('[data-slot="shader-color-popover"]')).toBeNull();

  const hexPopup = openColor(container, 'n1_param_hex');
  expect(container.contains(hexPopup)).toBe(false);
  expect(hexPopup.querySelector('.react-colorful')).toBeNull();
  expect(hexPopup.querySelector('input[aria-label="n1_param_hex HEX"]')).not.toBeNull();
  closeColor('n1_param_hex');
  const pickerPopup = openColor(container, 'n1_param_picker');
  expect(container.contains(pickerPopup)).toBe(false);
  expect(pickerPopup.querySelector('.react-colorful')).not.toBeNull();
  expect(pickerPopup.querySelector('input[aria-label="n1_param_picker HEX"]')).not.toBeNull();
  expect(pickerPopup.querySelector('[role="slider"][aria-label="Alpha"]')).not.toBeNull();

  const labelTargets = [...document.querySelectorAll<HTMLLabelElement>('label')].map((label) => label.htmlFor);
  expect(new Set(labelTargets).size).toBe(labelTargets.length);
  expect(labelTargets.every((target) => document.getElementById(target))).toBe(true);
});

test('renders an empty state and safely ignores malformed, duplicate, or non-custom definitions', () => {
  const empty = render({ definitions: [], values: {}, onChange: vi.fn() });
  expect(empty.textContent).toContain('此画笔没有可调参数');
  act(() => root?.unmount());
  root = undefined;
  const malformed = [
    null,
    { name: 'not_custom', line: 1, type: 'f32', defaultValue: 1, control: 'number' },
    { name: 'n1_param_bad', line: 0, type: 'f32', defaultValue: 1, control: 'number' },
    { name: 'n1_param_range', line: 1, type: 'f32', defaultValue: 2, control: 'number', min: 0, max: 1 },
    { name: 'n1_param_supported', line: 1, type: 'i32', defaultValue: 1, control: 'number' },
    { name: 'n1_param_supported', line: 1, type: 'i32', defaultValue: 1, control: 'number' },
    { name: 'n1_param_unsupported', line: 1, type: 'i32', defaultValue: 1, control: 'unknown' },
  ] as unknown as readonly ShaderParamDefinition[];
  const container = render({ definitions: malformed, values: { n1_param_supported: 1 }, onChange: vi.fn() });
  expect(container.querySelectorAll('input[type="number"]')).toHaveLength(1);
});

test('enforces numeric bounds, integer and f32 representability without rounding invalid input', () => {
  const onChange = vi.fn();
  const container = render({ definitions, values, onChange });
  const bounded = container.querySelector<HTMLInputElement>('input[type="number"][max="1"]')!;
  act(() => bounded.focus());
  expect(document.activeElement).toBe(bounded);
  inputValue(bounded, '2');
  expect(onChange).not.toHaveBeenCalled();
  expect(bounded.getAttribute('aria-invalid')).toBe('true');
  // Explicitly drive the bubbling focus boundary, as with the synthetic
  // input event above, so the reset handler is exercised deterministically.
  act(() => {
    bounded.blur();
    bounded.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  });
  expect(bounded.value).toBe('0.5');

  const integer = container.querySelector<HTMLInputElement>('input[type="range"]')!;
  expect(integer.step).toBe('1');
  const integerInput = inputFor(container, 'n1_param_integer')!;
  inputValue(integerInput, '2.5');
  inputValue(integerInput, '2147483648');
  expect(onChange).not.toHaveBeenCalled();

  const floatInput = inputFor(container, 'n1_param_float')!;
  inputValue(floatInput, '1e-50');
  inputValue(floatInput, '3.5e38');
  expect(onChange).not.toHaveBeenCalled();
});

test('accepts decimal endpoints after the same f32 normalization used by Material', () => {
  const onChange = vi.fn();
  const definition = {
    name: 'n1_param_decimal', line: 1, type: 'f32', control: 'number',
    defaultValue: Math.fround(0.1), min: Math.fround(0.1), max: Math.fround(0.2),
  } as const;
  const container = render({ definitions: [definition], values: { n1_param_decimal: definition.defaultValue }, onChange });
  const input = inputFor(container, definition.name)!;
  inputValue(input, '0.1');
  inputValue(input, '0.2');
  expect(onChange.mock.calls).toEqual([[definition.name, 0.1], [definition.name, 0.2]]);
});

test('preserves editable negative decimals and commits only valid values', () => {
  const onChange = vi.fn();
  const container = render({ definitions: [definitions[1]], values: { n1_param_bounded: 0.5 }, onChange });
  const input = container.querySelector<HTMLInputElement>('input[type="number"]')!;
  inputValue(input, '-0.25');
  expect(input.value).toBe('-0.25');
  expect(onChange).toHaveBeenCalledWith('n1_param_bounded', -0.25);
  inputValue(input, '');
  expect(input.value).toBe('');
  expect(onChange).toHaveBeenCalledTimes(1);
});

test('invalid values are reported without mutation and disabled controls stay unavailable', () => {
  const onChange = vi.fn();
  const container = render({ definitions, values: { ...values, n1_param_count: 10 }, onChange, disabled: true });
  expect(container.textContent).toContain('参数值不可用');
  expect(container.querySelector<HTMLInputElement>('input[type="number"]')?.disabled).toBe(true);
  expect(onChange).not.toHaveBeenCalled();
});

test.each([
  ['#abc', '#AABBCCFF'],
  ['#abcd', '#AABBCCDD'],
  ['#abcdef', '#ABCDEFFF'],
  ['#abcdef80', '#ABCDEF80'],
])('normalizes HEX input %s to eight-digit RGBA', (input, expected) => {
  const onChange = vi.fn();
  const container = render({ definitions, values, onChange });
  for (const name of ['n1_param_hex', 'n1_param_picker']) {
    const popup = openColor(container, name);
    inputValue(popup.querySelector<HTMLInputElement>(`input[aria-label="${name} HEX"]`)!, input);
    expect(onChange).toHaveBeenLastCalledWith(name, expected);
    closeColor(name);
  }
});

test.each([
  { parentOpen: false },
  { disabled: true },
])('resets the color popup and prevents reopening when unavailable: %j', (unavailable) => {
  const onChange = vi.fn();
  const props = { definitions: [definitions[6]], values, onChange };
  const container = render(props);
  openColor(container, 'n1_param_picker');
  expect(document.querySelector('[data-slot="shader-color-popover"][data-open]')).not.toBeNull();

  act(() => root!.render(<ShaderParamsPanel {...props} {...unavailable} />));
  expect(document.querySelector('[data-slot="shader-color-popover"]')).toBeNull();
  act(() => container.querySelector<HTMLButtonElement>('[aria-label="编辑 n1_param_picker"]')!.click());
  expect(document.querySelector('[data-slot="shader-color-popover"]')).toBeNull();
  expect(onChange).not.toHaveBeenCalled();

  act(() => root!.render(<ShaderParamsPanel {...props} />));
  expect(document.querySelector('[data-slot="shader-color-popover"]')).toBeNull();
  expect(openColor(container, 'n1_param_picker')).not.toBeNull();
});

test('color entry displays RGBA and follows value updates without closing its popup', () => {
  const props = { definitions: [definitions[6]], values: { n1_param_picker: '#65432100' }, onChange: vi.fn() };
  const container = render(props);
  const entry = container.querySelector<HTMLButtonElement>('[aria-label="编辑 n1_param_picker"]')!;
  const popup = openColor(container, 'n1_param_picker');
  const initialSwatch = document.createElement('span');
  initialSwatch.style.backgroundColor = '#65432100';
  expect(entry.querySelector<HTMLElement>('[aria-hidden] > span')!.style.backgroundColor).toBe(initialSwatch.style.backgroundColor);
  act(() => root!.render(<ShaderParamsPanel {...props} values={{ n1_param_picker: '#12345680' }} />));
  expect(document.querySelector('[data-slot="shader-color-popover"][data-open]')).toBe(popup);
  expect(popup.querySelector<HTMLInputElement>('input[aria-label="n1_param_picker HEX"]')!.value).toBe('#12345680');
  const updatedSwatch = document.createElement('span');
  updatedSwatch.style.backgroundColor = '#12345680';
  expect(entry.querySelector<HTMLElement>('[aria-hidden] > span')!.style.backgroundColor).toBe(updatedSwatch.style.backgroundColor);
  expect(entry.querySelector<HTMLElement>('[aria-hidden]')!.style.borderColor).toBe('rgb(18, 52, 86)');
});

test('submits explicit opaque alpha when the picker reaches full opacity', () => {
  const onChange = vi.fn();
  const container = render({ definitions: [definitions[6]], values: { n1_param_picker: '#65432180' }, onChange });
  const popup = openColor(container, 'n1_param_picker');
  const alpha = popup.querySelector<HTMLElement>('[role="slider"][aria-label="Alpha"]')!;
  for (let step = 0; step < 10; step++) {
    act(() => {
      alpha.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowRight', keyCode: 39 }));
    });
  }
  expect(onChange).toHaveBeenLastCalledWith('n1_param_picker', '#654321FF');
});

test('captures primary pointer while manipulating the picker control', () => {
  const container = render({ definitions: [definitions[6]], values: { n1_param_picker: '#654321FF' }, onChange: vi.fn() });
  const popup = openColor(container, 'n1_param_picker');
  const picker = popup.querySelector<HTMLElement>('.react-colorful')!;
  const capture = vi.spyOn(picker, 'setPointerCapture').mockImplementation(() => undefined);
  act(() => picker.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 9, button: 0, isPrimary: true })));
  expect(capture).toHaveBeenCalledWith(9);
});
