// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import '../../style.css';

import type { ShaderParamDefinition, ShaderParamValue } from 'n1paper';
import { ShaderParamsPanel } from './shader-params-panel';

import { initLocale } from '@/i18n/i18n';
import { expectInputHover, feedbackColors, hasMouseHover, tap } from '@/test-support/input-feedback.helpers';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | undefined;
const definitions: readonly ShaderParamDefinition[] = [
  { name: 'n1_param_float', line: 1, type: 'f32', defaultValue: 1.5, control: 'number', min: -10, max: 10 },
  { name: 'n1_param_bounded', line: 2, type: 'f32', defaultValue: 0.5, control: 'number', min: -1, max: 1 },
  { name: 'n1_param_count', line: 3, type: 'i32', defaultValue: 2, control: 'number', min: 0, max: 5 },
  { name: 'n1_param_integer', line: 4, type: 'i32', defaultValue: 4, control: 'number', min: 0, max: 10 },
  { name: 'n1_param_enabled', line: 5, type: 'bool', defaultValue: false, control: 'switch' },
  { name: 'n1_param_color', line: 6, type: 'color', defaultValue: '#123456FF', control: 'color_picker' },
  { name: 'n1_param_picker', line: 7, type: 'color', defaultValue: '#654321FF', control: 'color_picker' },
];
const values: Readonly<Record<string, ShaderParamValue>> = {
  n1_param_float: 1.5,
  n1_param_bounded: 0.5,
  n1_param_count: 2,
  n1_param_integer: 4,
  n1_param_enabled: false,
  n1_param_color: '#123456FF',
  n1_param_picker: '#654321FF',
};
type PanelProps = ComponentProps<typeof ShaderParamsPanel>;
type TestPanelProps = Omit<PanelProps, 'getCurrentValue'> & Partial<Pick<PanelProps, 'getCurrentValue'>>;
function render(props: TestPanelProps) {
  const container = document.createElement('div');
  document.body.append(container);
  const getCurrentValue = props.getCurrentValue ?? ((name: string) => props.values[name] ?? null);
  act(() => { root = createRoot(container); root.render(<ShaderParamsPanel {...props} getCurrentValue={getCurrentValue} />); });
  return container;
}
// The UI shows only the tail after the shared n1_param_ prefix, while data, ids
// and onChange keep the full parameter name.
function tail(name: string) {
  return name.replace(/^n1_param_/, '');
}
function labelFor(container: HTMLElement, text: string) {
  return [...container.querySelectorAll<HTMLElement>('span[id$="-label"]')].find((candidate) => candidate.textContent === text);
}
function inputFor<T extends HTMLElement = HTMLInputElement>(container: HTMLElement, name: string) {
  const label = labelFor(container, tail(name));
  if (!label) return null;
  const labelled = container.querySelector<T>(`[aria-labelledby~="${CSS.escape(label.id)}"]`);
  if (labelled) return labelled;
  const text = label.textContent ?? '';
  return container.querySelector<T>(`button[aria-label="${CSS.escape(text)}"], input[aria-label="${CSS.escape(text)}"]`)
    ?? container.querySelector<T>(`button[aria-label="${CSS.escape(`编辑 ${text}`)}"]`);
}
function key(control: HTMLElement, keyName: string) {
  act(() => control.dispatchEvent(new KeyboardEvent('keydown', { key: keyName, bubbles: true, cancelable: true })));
}
function doubleClick(control: HTMLElement) {
  act(() => control.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true })));
}
function pressKey(control: HTMLElement, keyName: string) {
  const event = new KeyboardEvent('keydown', { key: keyName, bubbles: true, cancelable: true });
  act(() => control.dispatchEvent(event));
  return event;
}
function wheel(control: HTMLElement, deltaY: number) {
  const event = new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true });
  act(() => control.dispatchEvent(event));
  return event;
}
function pointer(control: HTMLElement, type: string, x: number) {
  control.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType: 'mouse', button: 0, isPrimary: true, clientX: x }));
}
function startDrag(control: HTMLElement, x = 0) {
  const captures = new Set<number>();
  vi.spyOn(control, 'setPointerCapture').mockImplementation((id) => { captures.add(id); });
  vi.spyOn(control, 'hasPointerCapture').mockImplementation((id) => captures.has(id));
  vi.spyOn(control, 'releasePointerCapture').mockImplementation((id) => { captures.delete(id); });
  pointer(control, 'pointerdown', x);
}
function renderNumerics(numericDefinitions: readonly ShaderParamDefinition[]) {
  let current: Readonly<Record<string, ShaderParamValue>> = Object.fromEntries(numericDefinitions.map((definition) => [definition.name, definition.defaultValue]));
  const getCurrentValue = vi.fn<(name: string) => ShaderParamValue | null>((name) => current[name] ?? null);
  const onChange = vi.fn((name: string, value: ShaderParamValue) => { current = { ...current, [name]: value }; });
  const container = render({ definitions: numericDefinitions, values: current, getCurrentValue, onChange });
  return {
    container, getCurrentValue, onChange,
    value: (name: string) => current[name],
    rerender: (extra: Partial<PanelProps> = {}) => act(() => root!.render(<ShaderParamsPanel definitions={numericDefinitions} values={current} getCurrentValue={getCurrentValue} onChange={onChange} {...extra} />)),
  };
}
function openEditor(container: HTMLElement, name: string) {
  doubleClick(inputFor<HTMLButtonElement>(container, name)!);
  return inputFor<HTMLInputElement>(container, name)!;
}
function openColor(container: HTMLElement, name: string) {
  act(() => container.querySelector<HTMLButtonElement>(`[aria-label="编辑 ${tail(name)}"]`)!.click());
  return document.querySelector<HTMLElement>(`[data-slot="shader-color-popover"][data-open][aria-label="${tail(name)} 颜色面板"]`)!;
}
function closeColor(name: string) {
  act(() => document.querySelector<HTMLButtonElement>(`[aria-label="关闭 ${tail(name)} 颜色面板"]`)!.click());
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

test('renders numeric, switch, and color picker controls with unique label targets', () => {
  const container = render({ definitions, values, onChange: vi.fn() });
  expect(container.querySelector('[role="group"][aria-label="Shader 参数"]')).not.toBeNull();
  // Every numeric parameter now uses the same button slider control.
  expect(container.querySelectorAll('button[role="slider"]')).toHaveLength(4);
  expect(container.querySelector('input[type="number"]')).toBeNull();
  expect(container.querySelector('input[type="range"]')).toBeNull();
  const countControl = inputFor<HTMLButtonElement>(container, 'n1_param_count')!;
  expect(countControl.getAttribute('aria-valuemin')).toBe('0');
  expect(countControl.getAttribute('aria-valuemax')).toBe('5');
  expect(countControl.getAttribute('aria-valuenow')).toBe('2');
  expect(container.querySelector('[role="switch"]')).not.toBeNull();

  expect(container.querySelector('[aria-label="编辑 color"]')).not.toBeNull();
  expect(container.querySelector('[aria-label="编辑 picker"]')).not.toBeNull();
  expect(container.querySelector('.react-colorful')).toBeNull();
  expect(document.querySelector('[data-slot="shader-color-popover"]')).toBeNull();

  const colorPopup = openColor(container, 'n1_param_color');
  expect(container.contains(colorPopup)).toBe(false);
  expect(colorPopup.querySelector('.react-colorful')).not.toBeNull();
  expect(colorPopup.querySelector('input[aria-label="color HEX"]')).not.toBeNull();
  closeColor('n1_param_color');
  const pickerPopup = openColor(container, 'n1_param_picker');
  expect(container.contains(pickerPopup)).toBe(false);
  expect(pickerPopup.querySelector('.react-colorful')).not.toBeNull();
  expect(pickerPopup.querySelector('input[aria-label="picker HEX"]')).not.toBeNull();
  expect(pickerPopup.querySelector('[role="slider"][aria-label="Alpha"]')).not.toBeNull();

  expect(document.querySelectorAll('label')).toHaveLength(0);
  const labelIds = [...container.querySelectorAll<HTMLElement>('span[id$="-label"]')].map((label) => label.id);
  expect(new Set(labelIds).size).toBe(labelIds.length);
  expect(labelIds.every((id) => document.getElementById(id) !== null)).toBe(true);
});

test('uses a declared label for number and color names', () => {
  const container = render({
    definitions: [
      { name: 'n1_param_opacity', line: 1, type: 'f32', defaultValue: 0.8, control: 'number', min: 0, max: 1, label: '不透明-度_A' },
      { name: 'n1_param_ink', line: 2, type: 'color', defaultValue: '#000000FF', control: 'color_picker', label: '墨水颜色' },
    ],
    values: { n1_param_opacity: 0.8, n1_param_ink: '#000000FF' },
    onChange: vi.fn(),
  });
  expect(container.querySelector('[aria-label="不透明-度_A"]')).not.toBeNull();
  expect(container.querySelector('[aria-label="编辑 墨水颜色"]')).not.toBeNull();
  expect(container.textContent).not.toContain('opacity');
  expect(container.textContent).not.toContain('ink');
  act(() => container.querySelector<HTMLButtonElement>('[aria-label="编辑 墨水颜色"]')!.click());
  const popup = document.querySelector<HTMLElement>('[data-slot="shader-color-popover"][data-open]')!;
  expect(popup.getAttribute('aria-label')).toBe('墨水颜色 颜色面板');
  expect(popup.textContent).toContain('墨水颜色');
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="关闭 墨水颜色 颜色面板"]')!.click());
});

test('selects parameter label and description for the resolved interface language', () => {
  const taggedDefinitions: readonly ShaderParamDefinition[] = [
    {
      name: 'n1_param_opacity', line: 1, type: 'f32', defaultValue: 0.8, control: 'number', min: 0, max: 1,
      label: 'Opacity', label_zh_hans: '不透明度',
      description: 'How opaque the stroke is.', description_zh_hans: '笔画的不透明程度。',
    },
    { name: 'n1_param_ink', line: 2, type: 'color', defaultValue: '#000000FF', control: 'color_picker', label_zh_hans: '只有简体颜色' },
  ];
  const taggedValues: Readonly<Record<string, ShaderParamValue>> = {
    n1_param_opacity: 0.8,
    n1_param_ink: '#000000FF',
  };
  const readPanel = () => {
    const container = render({ definitions: taggedDefinitions, values: taggedValues, onChange: vi.fn() });
    const labels = [...container.querySelectorAll('span[id$="-label"]')].map((label) => label.textContent);
    const description = container.querySelector('span[id$="-description"]')?.textContent ?? '';
    return { labels, description };
  };
  try {
    initLocale(null, ['en-US']);
    expect(readPanel()).toEqual({
      labels: ['Opacity', '只有简体颜色'],
      description: 'How opaque the stroke is.',
    });
    act(() => root?.unmount());
    root = undefined;
    document.body.replaceChildren();
    initLocale(null, ['zh-CN']);
    expect(readPanel()).toEqual({
      labels: ['不透明度', '只有简体颜色'],
      description: '笔画的不透明程度。',
    });
  } finally {
    initLocale(null, ['zh-CN']);
  }
});

test('description supplies help and accessible descriptions for numeric, switch, and color controls', async () => {
  const descriptions = ['数值范围 0–10，支持 0.5。', '开关说明：启用 <效果>，不是 HTML。', '颜色说明：#RRGGBBAA，透明度 0–255。'];
  const described = [definitions[0], definitions[4], definitions[5]].map((definition, index) => ({ ...definition, description: descriptions[index] }));
  const onChange = vi.fn();
  const container = render({ definitions: described, values, onChange });
  const controls = [inputFor(container, described[0].name)!, inputFor(container, described[1].name)!, inputFor(container, described[2].name)!];
  for (const [index, control] of controls.entries()) {
    const ids = control.getAttribute('aria-describedby')!.split(' ');
    expect(document.getElementById(ids[0])?.textContent).toBe(descriptions[index]);
    // Help is available even before its popup is mounted.
    expect(document.getElementById(ids[0])?.hidden).toBe(true);
  }
  await expect.element(controls[0]).toHaveAccessibleDescription(descriptions[0]);
  await expect.element(controls[1]).toHaveAccessibleDescription(descriptions[1]);
  await expect.element(controls[2]).toHaveAccessibleDescription(`${descriptions[2]} 当前颜色 ${values.n1_param_color}`);
  expect(document.querySelector('[data-slot="help-popover"]')).toBeNull();
  const help = container.querySelector<HTMLButtonElement>('[aria-label="enabled说明"]')!;
  const switchLabel = labelFor(container, 'enabled')!;
  act(() => switchLabel.click());
  await vi.waitFor(() => {
    const popup = document.querySelector<HTMLElement>('[data-slot="help-popover"][data-open]')!;
    expect(popup.textContent).toBe(descriptions[1]);
    expect(popup.querySelector('效果')).toBeNull();
  });
  expect(onChange).not.toHaveBeenCalled();
  act(() => switchLabel.click());
  await vi.waitFor(() => expect(document.querySelector('[data-slot="help-popover"]')).toBeNull());
  act(() => help.click());
  await vi.waitFor(() => expect(document.querySelector('[data-slot="help-popover"][data-open]')).not.toBeNull());
  expect(document.querySelector<HTMLElement>('[data-slot="help-popover"][data-open]')?.textContent).toBe(descriptions[1]);
  expect(onChange).not.toHaveBeenCalled();
  act(() => help.click());
  doubleClick(controls[0]);
  expect(inputFor(container, described[0].name)!.getAttribute('aria-describedby')).toBe(controls[0].getAttribute('aria-describedby'));
  key(inputFor(container, described[0].name)!, 'Escape');
  openColor(container, described[2].name);
  expect(document.querySelector('[aria-label="color HEX"]')?.getAttribute('aria-describedby')).toBe(`${controls[2].id}-description`);
  expect(controls[2].getAttribute('aria-describedby')).toContain(`${controls[2].id}-current-color`);
});

test.each([{ disabled: true }, { parentOpen: false }])('closes help and blocks reopening while unavailable: %j', async (unavailable) => {
  const props = { definitions: [{ ...definitions[4], description: '开关帮助' }], values, onChange: vi.fn(), getCurrentValue: (name: string) => values[name] ?? null };
  const container = render(props);
  act(() => container.querySelector<HTMLButtonElement>('[aria-label="enabled说明"]')!.click());
  await vi.waitFor(() => expect(document.querySelector('[data-slot="help-popover"][data-open]')).not.toBeNull());
  act(() => root!.render(<ShaderParamsPanel {...props} {...unavailable} />));
  expect(document.querySelector('[data-slot="help-popover"]')).toBeNull();
  const help = container.querySelector<HTMLButtonElement>('[aria-label="enabled说明"]')!;
  expect(help.disabled).toBe(true);
  act(() => help.click());
  act(() => labelFor(container, 'enabled')!.click());
  expect(document.querySelector('[data-slot="help-popover"]')).toBeNull();
  expect(props.onChange).not.toHaveBeenCalled();
});

test('absent, blank, and malformed descriptions omit help without hiding parameters', () => {
  const container = render({
    definitions: [definitions[0], { ...definitions[4], description: '  ' }, { ...definitions[5], description: 42 }] as unknown as ShaderParamDefinition[],
    values, onChange: vi.fn(),
  });
  expect(container.querySelectorAll('span[id$="-label"]')).toHaveLength(3);
  expect(container.querySelector('[aria-label$="说明"]')).toBeNull();
  expect(container.querySelector('[aria-describedby]')).toBeNull();
});

test('keeps long names, help buttons, and values inside a narrow parameter panel', async () => {
  await page.viewport(360, 800);
  const definition = { ...definitions[0], label: '这是一个很长的参数显示名称'.repeat(4), description: '这是说明。'.repeat(80) };
  const container = render({ definitions: [definition], values, onChange: vi.fn() });
  container.style.width = '240px';
  const label = container.querySelector<HTMLElement>('span[id$="-label"]')!;
  const help = container.querySelector<HTMLButtonElement>('[aria-label$="说明"]')!;
  const control = container.querySelector('[role="slider"]')!;
  const helpBounds = help.getBoundingClientRect();
  // The long name wraps and is clamped at three lines instead of overflowing.
  expect(getComputedStyle(label).webkitLineClamp).toBe('3');
  expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth + 1);
  expect(label.scrollHeight).toBeGreaterThan(label.clientHeight);
  expect(label.getBoundingClientRect().height).toBeGreaterThan(20);
  expect(helpBounds.width).toBeGreaterThanOrEqual(24);
  expect(helpBounds.right).toBeLessThanOrEqual(control.getBoundingClientRect().left);
  expect(control.getBoundingClientRect().right).toBeLessThanOrEqual(container.getBoundingClientRect().right + 1);
  act(() => help.click());
  await vi.waitFor(() => {
    const popup = document.querySelector<HTMLElement>('[data-slot="help-popover"][data-open]')!;
    expect(popup.getBoundingClientRect().left).toBeGreaterThanOrEqual(0);
    expect(popup.getBoundingClientRect().right).toBeLessThanOrEqual(360);
    expect(popup.scrollWidth).toBeLessThanOrEqual(popup.clientWidth);
  });
});

test('clamps parameter names at three lines without horizontal overflow', () => {
  const shortDefinition = { ...definitions[0], name: 'n1_param_short', label: '短' } as const;
  const longDefinition = { ...definitions[0], name: 'n1_param_long', label: '这是一个超过三行的很长参数显示名称'.repeat(3) } as const;
  const container = render({
    definitions: [shortDefinition, longDefinition],
    values: { ...values, n1_param_short: 1.5, n1_param_long: 1.5 },
    onChange: vi.fn(),
  });
  container.style.width = '218px';
  const labels = [...container.querySelectorAll<HTMLElement>('span[id$="-label"]')];
  const shortLabel = labels.find((candidate) => candidate.textContent === '短')!;
  const longLabel = labels.find((candidate) => candidate.textContent === longDefinition.label)!;
  const singleLineHeight = shortLabel.getBoundingClientRect().height;
  const longHeight = longLabel.getBoundingClientRect().height;
  expect(getComputedStyle(longLabel).webkitLineClamp).toBe('3');
  expect(getComputedStyle(longLabel).overflow).toBe('hidden');
  expect(longHeight).toBeGreaterThan(singleLineHeight * 2);
  expect(longHeight).toBeLessThanOrEqual(singleLineHeight * 3 + 2);
  expect(longLabel.scrollHeight).toBeGreaterThan(longLabel.clientHeight);
  expect(longLabel.scrollWidth).toBeLessThanOrEqual(longLabel.clientWidth + 1);
  const row = longLabel.parentElement!;
  expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth + 1);
  expect(container.scrollWidth).toBeLessThanOrEqual(container.clientWidth + 1);
});

test('keeps invalid feedback wide enough for switches and colours at the layer parameter area width', () => {
  const invalidDefinitions: readonly ShaderParamDefinition[] = [
    { name: 'n1_param_invalid_switch', line: 1, type: 'bool', defaultValue: false, control: 'switch', label: 'Invalid Switch' },
    { name: 'n1_param_invalid_color', line: 2, type: 'color', defaultValue: '#123456FF', control: 'color_picker', label: 'Invalid Color' },
  ];
  const container = render({ definitions: invalidDefinitions, values: {}, onChange: vi.fn() });
  container.style.width = '218px';
  for (const row of [...container.querySelectorAll<HTMLElement>('[role="group"] > div')]) {
    const feedback = row.lastElementChild as HTMLElement;
    const columns = getComputedStyle(row).gridTemplateColumns.split(' ');
    expect(feedback.getAttribute('role')).toBe('status');
    expect(parseFloat(columns.at(-1)!)).toBeGreaterThan(96);
    expect(feedback.scrollWidth).toBeLessThanOrEqual(feedback.clientWidth + 1);
    expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth + 1);
  }
});

test('shows full long English parameter names at the layer parameter area width', () => {
  const englishDefinitions: readonly ShaderParamDefinition[] = [
    { name: 'n1_param_inactive_opacity', line: 1, type: 'f32', defaultValue: 0.4, control: 'number', min: 0, max: 1, label: 'Inactive Layer Opacity', description: 'Opacity kept while this layer is inactive.' },
    { name: 'n1_param_outline_color', line: 2, type: 'color', defaultValue: '#4700C3FF', control: 'color_picker', label: 'Outline Color', description: 'Outline color and opacity outside the ink.' },
    { name: 'n1_param_follow_screen', line: 3, type: 'bool', defaultValue: false, control: 'switch', label: 'Follow Screen', description: 'When on, the outline width follows the screen.' },
  ];
  const englishValues: Readonly<Record<string, ShaderParamValue>> = {
    n1_param_inactive_opacity: 0.4,
    n1_param_outline_color: '#4700C3FF',
    n1_param_follow_screen: false,
  };
  const container = render({ definitions: englishDefinitions, values: englishValues, onChange: vi.fn() });
  // Width of the parameter area inside the 280px Layer Sidebar.
  container.style.width = '218px';
  for (const definition of englishDefinitions) {
    const label = [...container.querySelectorAll<HTMLElement>('span[id$="-label"]')].find((candidate) => candidate.textContent === definition.label)!;
    const row = label.parentElement!.parentElement!;
    const control = row.lastElementChild as HTMLElement;
    expect(label).not.toBeUndefined();
    expect(getComputedStyle(label).whiteSpace).toBe('normal');
    expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth + 1);
    expect(label.scrollHeight).toBeLessThanOrEqual(label.clientHeight + 1);
    expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth + 1);
    expect(label.getBoundingClientRect().right).toBeLessThanOrEqual(control.getBoundingClientRect().left + 1);
    expect(control.getBoundingClientRect().right).toBeLessThanOrEqual(row.getBoundingClientRect().right + 1);
  }
  const numericLabel = [...container.querySelectorAll<HTMLElement>('span[id$="-label"]')].find((candidate) => candidate.textContent === 'Inactive Layer Opacity')!;
  const colorLabel = [...container.querySelectorAll<HTMLElement>('span[id$="-label"]')].find((candidate) => candidate.textContent === 'Outline Color')!;
  expect(numericLabel.getBoundingClientRect().height).toBeGreaterThan(colorLabel.getBoundingClientRect().height);
});

test('switch uses a pill track and moving thumb, ignores label clicks, and supports Space', async () => {
  const onChange = vi.fn();
  const props = { definitions: [definitions[4]], values, onChange, getCurrentValue: (name: string) => values[name] ?? null };
  const container = render(props);
  const control = inputFor(container, 'n1_param_enabled')!;
  const label = labelFor(container, 'enabled')!;
  expect(control.getAttribute('role')).toBe('switch');
  expect(control.checked).toBe(false);
  const offStyle = getComputedStyle(control);
  const offBackground = offStyle.backgroundColor;
  const offThumb = getComputedStyle(control, '::before');
  expect(offStyle.appearance).toBe('none');
  expect(offStyle.borderRadius).toBe('999px');
  expect(control.getBoundingClientRect().width).toBeGreaterThan(control.getBoundingClientRect().height);
  expect(offThumb.content).not.toBe('none');
  expect(offThumb.borderRadius).toBe('50%');
  expect(new DOMMatrix(offThumb.transform).m41).toBe(0);

  act(() => label.click());
  expect(onChange).not.toHaveBeenCalled();
  expect(control.checked).toBe(false);
  expect(document.querySelector('[data-slot="help-popover"]')).toBeNull();
  act(() => control.click());
  expect(onChange).toHaveBeenLastCalledWith('n1_param_enabled', true);
  act(() => root!.render(<ShaderParamsPanel {...props} values={{ ...values, n1_param_enabled: true }} />));
  expect(control.checked).toBe(true);
  expect(getComputedStyle(control).backgroundColor).not.toBe(offBackground);
  await vi.waitFor(() => {
    expect(new DOMMatrix(getComputedStyle(control, '::before').transform).m41).toBeCloseTo(parseFloat(getComputedStyle(control, '::before').width));
  });

  act(() => control.focus());
  expect(document.activeElement).toBe(control);
  // The preview provider's userEvent advances mocked timers even with zero delay.
  vi.useFakeTimers();
  try {
    await act(async () => { await userEvent.keyboard('[Space]'); });
  } finally {
    vi.useRealTimers();
  }
  expect(onChange).toHaveBeenLastCalledWith('n1_param_enabled', false);
  expect(onChange).toHaveBeenCalledTimes(2);
});

test.each([{ disabled: true }, { parentOpen: false }])('switch cannot toggle while unavailable: %j', (unavailable) => {
  const onChange = vi.fn();
  const container = render({ definitions: [definitions[4]], values, onChange, ...unavailable });
  const control = inputFor(container, 'n1_param_enabled')!;
  expect(control.disabled).toBe(true);
  act(() => {
    labelFor(container, 'enabled')!.click();
    control.click();
  });
  expect(control.checked).toBe(false);
  expect(document.querySelector('[data-slot="help-popover"]')).toBeNull();
  expect(onChange).not.toHaveBeenCalled();
});

test('renders an empty state and safely ignores malformed, duplicate, or non-custom definitions', () => {
  const empty = render({ definitions: [], values: {}, onChange: vi.fn() });
  expect(empty.textContent).toContain('此 Shader 没有可调参数');
  act(() => root?.unmount());
  root = undefined;
  const malformed = [
    null,
    { name: 'not_custom', line: 1, type: 'f32', defaultValue: 1, control: 'number', min: 0, max: 2 },
    { name: 'n1_param_bad', line: 0, type: 'f32', defaultValue: 1, control: 'number', min: 0, max: 2 },
    { name: 'n1_param_range', line: 1, type: 'f32', defaultValue: 2, control: 'number', min: 0, max: 1 },
    // Numeric definitions must declare both ends of the range.
    { name: 'n1_param_missing_max', line: 1, type: 'f32', defaultValue: 1, control: 'number', min: 0 },
    { name: 'n1_param_missing_min', line: 1, type: 'f32', defaultValue: 1, control: 'number', max: 2 },
    // The removed slider control is no longer a valid numeric definition.
    { name: 'n1_param_legacy_slider', line: 1, type: 'i32', defaultValue: 1, control: 'slider', min: 0, max: 2 },
    { name: 'n1_param_supported', line: 1, type: 'i32', defaultValue: 1, control: 'number', min: 0, max: 2 },
    { name: 'n1_param_supported', line: 1, type: 'i32', defaultValue: 1, control: 'number', min: 0, max: 2 },
    { name: 'n1_param_unsupported', line: 1, type: 'i32', defaultValue: 1, control: 'unknown', min: 0, max: 2 },
    { name: 'n1_param_removed', line: 1, type: 'bool', defaultValue: true, control: 'checkbox' },
    { name: 'n1_param_removed_color', line: 1, type: 'color', defaultValue: '#123456FF', control: 'hex' },
    { name: 'n1_param_old_picker', line: 1, type: 'color', defaultValue: '#123456FF', control: 'picker' },
    { name: 'n1_param_hyphen_picker', line: 1, type: 'color', defaultValue: '#123456FF', control: 'color-picker' },
  ] as unknown as readonly ShaderParamDefinition[];
  const container = render({ definitions: malformed, values: {
    n1_param_supported: 1,
    n1_param_removed_color: '#123456FF',
    n1_param_old_picker: '#123456FF',
    n1_param_hyphen_picker: '#123456FF',
  }, onChange: vi.fn() });
  expect(container.querySelectorAll('button[role="slider"]')).toHaveLength(1);
  expect(container.querySelector('input[type="number"]')).toBeNull();
  expect(container.querySelector('[aria-label="legacy_slider"]')).toBeNull();
  expect(container.querySelector('[aria-label="missing_max"]')).toBeNull();
  expect(container.querySelector('[aria-label="missing_min"]')).toBeNull();
  expect(container.querySelector('[role="switch"]')).toBeNull();
  expect(container.querySelector('input[type="checkbox"]')).toBeNull();
  expect(container.querySelector('[aria-label="编辑 removed_color"]')).toBeNull();
  expect(container.querySelector('[aria-label="编辑 old_picker"]')).toBeNull();
  expect(container.querySelector('[aria-label="编辑 hyphen_picker"]')).toBeNull();
});

test('numeric editors reject out-of-range, non-integer, and unrepresentable input without writing', () => {
  const onChange = vi.fn();
  const container = render({ definitions, values, onChange });

  const bounded = openEditor(container, 'n1_param_bounded');
  inputValue(bounded, '2');
  pressKey(bounded, 'Enter');
  expect(onChange).not.toHaveBeenCalled();
  expect(bounded.getAttribute('aria-invalid')).toBe('true');
  // Losing focus discards the invalid draft and restores the business value.
  act(() => {
    bounded.blur();
    bounded.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  });
  expect(inputFor(container, 'n1_param_bounded')!.textContent).toBe('0.50');

  const integer = openEditor(container, 'n1_param_integer');
  inputValue(integer, '2.5');
  inputValue(integer, '2147483648');
  expect(onChange).not.toHaveBeenCalled();
  expect(integer.getAttribute('aria-invalid')).toBe('true');

  const float = openEditor(container, 'n1_param_float');
  inputValue(float, '1e-50');
  inputValue(float, '3.5e38');
  expect(onChange).not.toHaveBeenCalled();
  expect(float.getAttribute('aria-invalid')).toBe('true');
});

test.skipIf(window.matchMedia('(prefers-reduced-motion: reduce)').matches).each([
  { name: 'n1_param_bounded', invalid: '2', valid: '0.25' },
  { name: 'n1_param_integer', invalid: '2.5', valid: '3' },
  { name: 'n1_param_bounded', invalid: '', valid: '0.25' },
])('numeric editor $name shakes only on invalid Enter for $invalid and commits valid input on Enter', ({ name, invalid, valid }) => {
  const onChange = vi.fn();
  const container = render({ definitions, values, onChange });
  const editor = openEditor(container, name);
  inputValue(editor, invalid);
  const cssAnimations = () => editor.getAnimations().filter((animation) => animation instanceof CSSAnimation);
  expect(cssAnimations()).toHaveLength(0);

  act(() => editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, isComposing: true })));
  expect(cssAnimations()).toHaveLength(0);
  const event = pressKey(editor, 'Enter');
  expect(event.defaultPrevented).toBe(true);
  const [first] = cssAnimations();
  expect(first).toBeDefined();
  first.pause();
  first.currentTime = 48;
  expect(getComputedStyle(editor).translate).toBe('-2px');
  expect(editor.value).toBe(invalid);
  expect(document.activeElement).toBe(editor);
  expect(onChange).not.toHaveBeenCalled();

  pressKey(editor, 'Enter');
  const [second] = cssAnimations();
  expect(second).toBeDefined();
  expect(second).not.toBe(first);
  second.finish();
  expect(getComputedStyle(editor).translate).toBe('none');

  // Typing alone never commits; the editor only writes on confirmation.
  inputValue(editor, valid);
  expect(onChange).not.toHaveBeenCalled();
  pressKey(editor, 'Enter');
  expect(onChange).toHaveBeenCalledExactlyOnceWith(name, Number(valid));
  expect(cssAnimations()).toHaveLength(0);
});

test('numeric editor refuses invalid Enter without shaking when reduced motion is requested', () => {
  const onChange = vi.fn();
  const container = render({ definitions, values, onChange });
  const editor = openEditor(container, 'n1_param_bounded');
  inputValue(editor, '2');
  vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList);
  const event = pressKey(editor, 'Enter');
  expect(event.defaultPrevented).toBe(true);
  expect(editor.getAnimations().filter((animation) => animation instanceof CSSAnimation)).toHaveLength(0);
  expect(editor.getAttribute('aria-invalid')).toBe('true');
  expect(editor.value).toBe('2');
  expect(document.activeElement).toBe(editor);
  expect(onChange).not.toHaveBeenCalled();
});

test('commits the exact f32 endpoint spelling and rejects a raw decimal below the minimum', () => {
  const definition = {
    name: 'n1_param_decimal', line: 1, type: 'f32', control: 'number',
    defaultValue: Math.fround(0.1), min: Math.fround(0.1), max: Math.fround(0.2),
  } as const;
  const panel = renderNumerics([definition]);
  // 0.1 is below fround(0.1), so the raw range check rejects it before normalization.
  const rejected = openEditor(panel.container, definition.name);
  inputValue(rejected, '0.1');
  pressKey(rejected, 'Enter');
  expect(panel.onChange).not.toHaveBeenCalled();
  expect(inputFor(panel.container, definition.name)).toBe(rejected);

  inputValue(rejected, '0.20000000298023224');
  pressKey(rejected, 'Enter');
  expect(panel.onChange).toHaveBeenLastCalledWith(definition.name, Math.fround(0.2));
  expect(panel.value(definition.name)).toBe(Math.fround(0.2));
  panel.rerender();

  const second = openEditor(panel.container, definition.name);
  inputValue(second, '0.10000000149011612');
  pressKey(second, 'Enter');
  expect(panel.onChange).toHaveBeenLastCalledWith(definition.name, Math.fround(0.1));
  expect(panel.value(definition.name)).toBe(Math.fround(0.1));
  expect(panel.onChange).toHaveBeenCalledTimes(2);
});

test('numeric editor preserves negative decimals and commits only valid values', () => {
  const onChange = vi.fn();
  const container = render({ definitions: [definitions[1]], values: { n1_param_bounded: 0.5 }, onChange });
  const editor = openEditor(container, 'n1_param_bounded');
  inputValue(editor, '-0.25');
  expect(editor.value).toBe('-0.25');
  expect(onChange).not.toHaveBeenCalled();
  pressKey(editor, 'Enter');
  expect(onChange).toHaveBeenCalledExactlyOnceWith('n1_param_bounded', -0.25);
});

test('invalid values are reported without mutation and disabled controls stay unavailable', () => {
  const onChange = vi.fn();
  const container = render({ definitions, values: { ...values, n1_param_count: 10 }, onChange, disabled: true });
  expect(container.textContent).toContain('参数值不可用');
  const bounded = inputFor<HTMLButtonElement>(container, 'n1_param_bounded')!;
  expect(bounded.disabled).toBe(true);
  pressKey(bounded, 'ArrowRight');
  doubleClick(bounded);
  expect(container.querySelector('input[type="text"]')).toBeNull();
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
  for (const name of ['n1_param_color', 'n1_param_picker']) {
    const popup = openColor(container, name);
    inputValue(popup.querySelector<HTMLInputElement>(`input[aria-label="${tail(name)} HEX"]`)!, input);
    expect(onChange).toHaveBeenLastCalledWith(name, expected);
    closeColor(name);
  }
});

test.each([
  { parentOpen: false },
  { disabled: true },
])('resets the color popup and prevents reopening when unavailable: %j', (unavailable) => {
  const onChange = vi.fn();
  const props = { definitions: [definitions[6]], values, onChange, getCurrentValue: (name: string) => values[name] ?? null };
  const container = render(props);
  openColor(container, 'n1_param_picker');
  expect(document.querySelector('[data-slot="shader-color-popover"][data-open]')).not.toBeNull();

  act(() => root!.render(<ShaderParamsPanel {...props} {...unavailable} />));
  expect(document.querySelector('[data-slot="shader-color-popover"]')).toBeNull();
  act(() => container.querySelector<HTMLButtonElement>('[aria-label="编辑 picker"]')!.click());
  expect(document.querySelector('[data-slot="shader-color-popover"]')).toBeNull();
  expect(onChange).not.toHaveBeenCalled();

  act(() => root!.render(<ShaderParamsPanel {...props} />));
  expect(document.querySelector('[data-slot="shader-color-popover"]')).toBeNull();
  expect(openColor(container, 'n1_param_picker')).not.toBeNull();
});

test.each(['n1_param_color', 'n1_param_picker'])('color entry %s displays opaque and alpha diagonal halves and updates without closing its popup', (name) => {
  const props = { definitions: definitions.filter((definition) => definition.name === name), values: { [name]: '#65432100' }, onChange: vi.fn(), getCurrentValue: () => '#65432100' };
  const container = render(props);
  const entry = inputFor<HTMLButtonElement>(container, name)!;
  const popup = openColor(container, name);
  const swatch = entry.querySelector<HTMLElement>('[aria-hidden]')!;
  const halves = [...swatch.children] as HTMLElement[];
  expect(halves).toHaveLength(2);
  expect(getComputedStyle(swatch).backgroundImage).toContain('conic-gradient');
  for (const value of ['#65432100', '#12345680', '#123456FF']) {
    act(() => root!.render(<ShaderParamsPanel {...props} values={{ [name]: value }} />));
    expect(document.querySelector('[data-slot="shader-color-popover"][data-open]')).toBe(popup);
    expect(popup.querySelector<HTMLInputElement>(`input[aria-label="${tail(name)} HEX"]`)!.value).toBe(value);
    const expected = document.createElement('span');
    expected.style.backgroundColor = value.slice(0, 7);
    expect(getComputedStyle(halves[0]).backgroundColor).toBe(expected.style.backgroundColor);
    expected.style.backgroundColor = value;
    expect(getComputedStyle(halves[1]).backgroundColor).toBe(expected.style.backgroundColor);
    expect(swatch.style.borderColor).toBe(halves[0].style.backgroundColor);
    expect(getComputedStyle(halves[0]).clipPath).toBe('polygon(0px 0px, 100% 0px, 0px 100%)');
    expect(getComputedStyle(halves[1]).clipPath).toBe('polygon(100% 0px, 100% 100%, 0px 100%)');
    const opaque = halves[0].getBoundingClientRect();
    const alpha = halves[1].getBoundingClientRect();
    expect(opaque.width).toBeGreaterThan(0);
    expect(opaque.width).toBeCloseTo(swatch.clientWidth);
    expect(alpha.width).toBeCloseTo(opaque.width);
    expect(alpha.left).toBeCloseTo(opaque.left);
    expect(alpha.top).toBeCloseTo(opaque.top);
    expect(opaque.height).toBe(swatch.clientHeight);
    expect(alpha.height).toBe(opaque.height);
  }
  expect(props.onChange).not.toHaveBeenCalled();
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

test('shows the full tail after the n1_param_ prefix while keeping full names for ids and onChange', () => {
  const onChange = vi.fn();
  const inkWidth = { name: 'n1_param_ink_width_px', line: 1, type: 'f32', defaultValue: 1.5, control: 'number', min: 0, max: 5 } as const;
  const inkColor = { name: 'n1_param_ink_color', line: 2, type: 'color', defaultValue: '#112233FF', control: 'color_picker' } as const;
  const container = render({ definitions: [inkWidth, inkColor], values: { [inkWidth.name]: 1.5, [inkColor.name]: '#112233FF' }, onChange });

  const label = [...container.querySelectorAll<HTMLElement>('span[id$="-label"]')].find((candidate) => candidate.textContent === 'ink_width_px')!;
  expect(label).not.toBeUndefined();
  expect(label.getAttribute('title')).toBe('ink_width_px');
  const control = inputFor<HTMLButtonElement>(container, inkWidth.name)!;
  expect(control).not.toBeNull();
  expect(control.getAttribute('aria-label')).toBe('ink_width_px');
  expect(control.id).toContain(inkWidth.name);
  const editor = openEditor(container, inkWidth.name);
  inputValue(editor, '2.5');
  pressKey(editor, 'Enter');
  expect(onChange).toHaveBeenLastCalledWith(inkWidth.name, 2.5);

  const entry = container.querySelector<HTMLButtonElement>('[aria-label="编辑 ink_color"]')!;
  expect(entry).not.toBeNull();
  // The row label names the parameter without activating the colour trigger.
  const colorLabel = [...container.querySelectorAll<HTMLElement>('span[id$="-label"]')].find((candidate) => candidate.textContent === 'ink_color')!;
  expect(colorLabel).not.toBeUndefined();
  expect(entry.getAttribute('aria-label')).toBe('编辑 ink_color');
  expect(colorLabel.getAttribute('title')).toBe('ink_color');
  const entryTitle = entry.getAttribute('title') ?? '';
  expect(entryTitle).toContain('ink_color');
  expect(entryTitle.toLowerCase()).toContain('#112233ff');
  expect((entry.getAttribute('aria-description') ?? '').toLowerCase()).toContain('#112233ff');
  const popup = openColor(container, inkColor.name);
  expect(popup.getAttribute('aria-label')).toBe('ink_color 颜色面板');
  expect(popup.textContent).toContain('ink_color');
  const hex = popup.querySelector<HTMLInputElement>('input[aria-label="ink_color HEX"]')!;
  expect(hex).not.toBeNull();
  expect(hex.id).toContain(inkColor.name);
  const hexLabel = [...popup.querySelectorAll<HTMLElement>('span')].find((candidate) => candidate.textContent === 'HEX')!;
  act(() => hexLabel.click());
  expect(document.activeElement).not.toBe(hex);
  inputValue(hex, '#12345680');
  expect(onChange).toHaveBeenLastCalledWith(inkColor.name, '#12345680');
  closeColor(inkColor.name);
});

test('uses compact accessible sliders, normalized f32 percentage steps and integer steps', () => {
  const ratio = { name: 'n1_param_ratio_value', line: 1, type: 'f32', defaultValue: Math.fround(-0.5), control: 'number', min: -1, max: 1 } as const;
  const steps = { name: 'n1_param_step_count', line: 2, type: 'i32', defaultValue: -2, control: 'number', min: -5, max: 5 } as const;
  const panel = renderNumerics([ratio, steps]);
  const floatSlider = inputFor<HTMLButtonElement>(panel.container, ratio.name)!;
  const integerSlider = inputFor<HTMLButtonElement>(panel.container, steps.name)!;
  expect(floatSlider.tagName).toBe('BUTTON');
  expect(floatSlider.getAttribute('role')).toBe('slider');
  expect(floatSlider.getAttribute('aria-label')).toBe('ratio_value');
  expect(floatSlider.getAttribute('aria-valuemin')).toBe('-1');
  expect(floatSlider.getAttribute('aria-valuemax')).toBe('1');
  expect(floatSlider.getAttribute('aria-valuenow')).toBe('-0.5');
  expect(floatSlider.textContent).toBe('-0.50');
  expect(integerSlider.textContent).toBe('-2');
  expect(panel.container.querySelector('output')).toBeNull();
  expect(floatSlider.querySelector('svg[aria-hidden="true"]')).not.toBeNull();

  key(floatSlider, 'ArrowRight');
  expect(panel.onChange).toHaveBeenLastCalledWith(ratio.name, Math.fround(-0.5 + 0.02));
  // No render yet: the next event must use the business read, not the old props.
  wheel(floatSlider, -40);
  expect(panel.value(ratio.name)).toBe(Math.fround(Math.fround(-0.48) + 0.02));
  key(integerSlider, 'ArrowUp');
  wheel(integerSlider, 40);
  expect(panel.value(steps.name)).toBe(-2);
  key(floatSlider, 'Home');
  expect(panel.value(ratio.name)).toBe(-1);
  key(floatSlider, 'End');
  expect(panel.value(ratio.name)).toBe(1);
  const writes = panel.onChange.mock.calls.length;
  key(floatSlider, 'ArrowRight');
  expect(panel.onChange).toHaveBeenCalledTimes(writes);
  panel.rerender();
  expect(floatSlider.getAttribute('aria-valuenow')).toBe('1');
});

test('f32 steps preserve decimals even when the percentage increment is an integer, and clamp near endpoints', () => {
  const definition = { name: 'n1_param_percent', line: 1, type: 'f32', defaultValue: 0.5, control: 'number', min: 0, max: 100 } as const;
  const panel = renderNumerics([definition]);
  const slider = inputFor<HTMLButtonElement>(panel.container, definition.name)!;
  key(slider, 'ArrowRight');
  expect(panel.value(definition.name)).toBe(1.5);
  panel.rerender();
  expect(slider.textContent).toBe('1.50');
  wheel(slider, 40);
  expect(panel.value(definition.name)).toBe(0.5);
  key(slider, 'ArrowLeft');
  expect(panel.value(definition.name)).toBe(0);
  key(slider, 'End');
  act(() => {
    startDrag(slider);
    pointer(slider, 'pointermove', -1);
    pointer(slider, 'pointerup', -1);
  });
  expect(panel.value(definition.name)).toBe(99.5);
  key(slider, 'ArrowRight');
  expect(panel.value(definition.name)).toBe(100);
});

test('retains continuous drag fractions across f32 normalization and accepted renders', () => {
  const ratio = { name: 'n1_param_ratio', line: 1, type: 'f32', defaultValue: Math.fround(0.1), control: 'number', min: -1, max: 1 } as const;
  const panel = renderNumerics([ratio]);
  const slider = inputFor<HTMLButtonElement>(panel.container, ratio.name)!;
  act(() => {
    startDrag(slider);
    pointer(slider, 'pointermove', 0.1);
  });
  expect(panel.value(ratio.name)).toBe(Math.fround(ratio.defaultValue + 0.001));
  panel.rerender();
  act(() => pointer(slider, 'pointermove', 0.2));
  expect(panel.value(ratio.name)).toBe(Math.fround(ratio.defaultValue + 0.002));
  expect(panel.onChange).toHaveBeenCalledTimes(2);
  expect(panel.onChange.mock.calls.every(([, value]) => Math.fround(value as number) === value)).toBe(true);
  // The pointer increment is smaller than the 0.02 keyboard/wheel increment.
  act(() => {
    pointer(slider, 'pointermove', -20);
    pointer(slider, 'pointerup', -20);
  });
  expect(panel.value(ratio.name)).toBeCloseTo(-0.1);
});

test('integer drag accumulates substeps and discards boundary overshoot', () => {
  const definition = { name: 'n1_param_count', line: 1, type: 'i32', defaultValue: 0, control: 'number', min: -5, max: 5 } as const;
  const panel = renderNumerics([definition]);
  const slider = inputFor<HTMLButtonElement>(panel.container, definition.name)!;
  act(() => {
    startDrag(slider);
    for (let x = 1; x <= 20; x++) pointer(slider, 'pointermove', x);
  });
  expect(panel.value(definition.name)).toBe(1);
  act(() => {
    pointer(slider, 'pointermove', 500);
    pointer(slider, 'pointermove', 480);
    pointer(slider, 'pointerup', 480);
  });
  expect(panel.value(definition.name)).toBe(4);
});

test.each([
  [Math.fround(0.1), Math.fround(0.2)],
  [-Math.fround(3.4e38), Math.fround(3.4e38)],
  [-Math.fround(1e-40), Math.fround(1e-40)],
])('normalizes f32 endpoint and percentage writes within [%s, %s]', (min, max) => {
  const definition = { name: 'n1_param_extreme', line: 1, type: 'f32', defaultValue: min, control: 'number', min, max } as const;
  const panel = renderNumerics([definition]);
  const slider = inputFor<HTMLButtonElement>(panel.container, definition.name)!;
  expect(slider).not.toBeNull();
  key(slider, 'ArrowRight');
  expect(panel.value(definition.name)).toBe(Math.fround(min + (max - min) / 100));
  key(slider, 'End');
  expect(panel.value(definition.name)).toBe(max);
  key(slider, 'Home');
  expect(panel.value(definition.name)).toBe(min);
  expect(panel.onChange.mock.calls.every(([, value]) => Number.isFinite(value) && (value as number) >= min && (value as number) <= max)).toBe(true);
});

test('rejects nonzero f32 underflow candidates instead of writing zero', () => {
  const definition = { name: 'n1_param_subnormal', line: 1, type: 'f32', defaultValue: 0, control: 'number', min: 0, max: Math.fround(1e-45) } as const;
  const panel = renderNumerics([definition]);
  const slider = inputFor<HTMLButtonElement>(panel.container, definition.name)!;
  key(slider, 'ArrowRight');
  act(() => {
    startDrag(slider);
    pointer(slider, 'pointermove', 1);
  });
  expect(panel.onChange).not.toHaveBeenCalled();
  key(slider, 'End');
  expect(panel.value(definition.name)).toBe(definition.max);
});

test('fixed ranges remain readable without writing or swallowing wheel scroll', () => {
  const definition = { name: 'n1_param_fixed', line: 1, type: 'f32', defaultValue: -0.5, control: 'number', min: -0.5, max: -0.5 } as const;
  const panel = renderNumerics([definition]);
  const slider = inputFor<HTMLButtonElement>(panel.container, definition.name)!;
  key(slider, 'ArrowRight');
  key(slider, 'Home');
  expect(wheel(slider, -40).defaultPrevented).toBe(false);
  act(() => {
    startDrag(slider);
    pointer(slider, 'pointermove', 200);
  });
  expect(panel.onChange).not.toHaveBeenCalled();
  expect(slider.getAttribute('aria-valuenow')).toBe('-0.5');
});

test.each([null, true, NaN, 20])('unavailable or invalid synchronous values do not fall back to props: %s', (current) => {
  const panel = renderNumerics([definitions[2]]);
  panel.getCurrentValue.mockReturnValue(current);
  const slider = inputFor<HTMLButtonElement>(panel.container, definitions[2].name)!;
  key(slider, 'ArrowRight');
  expect(wheel(slider, -40).defaultPrevented).toBe(false);
  act(() => {
    startDrag(slider);
    pointer(slider, 'pointermove', 40);
  });
  expect(panel.onChange).not.toHaveBeenCalled();
  expect(slider.getAttribute('aria-valuenow')).toBe('2');
});

test.each([{ disabled: true }, { parentOpen: false }])('unavailability clears slider drag and wheel accumulation: %j', (unavailable) => {
  const panel = renderNumerics([definitions[2]]);
  const slider = inputFor<HTMLButtonElement>(panel.container, definitions[2].name)!;
  wheel(slider, -39);
  panel.rerender(unavailable);
  expect(slider.disabled).toBe(true);
  expect(wheel(slider, -40).defaultPrevented).toBe(false);
  panel.rerender();
  wheel(slider, -1);
  expect(panel.onChange).not.toHaveBeenCalled();
  act(() => startDrag(slider));
  panel.rerender(unavailable);
  panel.rerender();
  act(() => pointer(slider, 'pointermove', 40));
  expect(panel.onChange).not.toHaveBeenCalled();
});

test.each([
  // The two-decimal display collapses the tiny value, while the accessible text and
  // the title must still spell out the exact underlying Number without an exponent.
  { value: Math.fround(1e-40), display: '0.00', plain: '0.0000000000000000000000000000000000000000999994610111476' },
  // A very large f32 is an integer, so its display expands the exponent too.
  { value: Math.fround(-3.4e38), display: '-339999995214436420000000000000000000000', plain: '-339999995214436420000000000000000000000' },
])('renders $value as a plain decimal without scientific notation', ({ value, display, plain }) => {
  const definition = { name: 'n1_param_scientific', line: 1, type: 'f32', defaultValue: value, control: 'number', min: -Math.fround(3.4e38), max: Math.fround(3.4e38) } as const;
  const panel = renderNumerics([definition]);
  const slider = inputFor<HTMLButtonElement>(panel.container, definition.name)!;
  expect(slider.textContent).toBe(display);
  expect(slider.textContent).not.toContain('e');
  expect(slider.getAttribute('aria-valuetext')).toBe(plain);
  expect(slider.title).toContain(plain);
  // The accessible numeric value keeps the raw Number even when the display rounds it away.
  expect(slider.getAttribute('aria-valuenow')).toBe(String(value));
  expect(slider.getAttribute('aria-valuenow')).not.toBe('0');
});

test('edits an f32 numeric control in place, commits the Math.fround encoding, and rejects underflow and out-of-range text', () => {
  const definition = { name: 'n1_param_edit_float', line: 1, type: 'f32', defaultValue: 0, control: 'number', min: 0, max: 1 } as const;
  const panel = renderNumerics([definition]);
  const slider = inputFor<HTMLButtonElement>(panel.container, definition.name)!;
  doubleClick(slider);
  const editor = inputFor<HTMLInputElement>(panel.container, definition.name)!;
  // The editor replaces the whole button, inheriting its label and id without an icon.
  expect(panel.container.querySelector('button[role="slider"]')).toBeNull();
  expect(editor.tagName).toBe('INPUT');
  expect(editor.type).toBe('text');
  expect(editor.getAttribute('aria-label')).toBe(tail(definition.name));
  expect(editor.id).toBe(slider.id);
  expect(editor.value).toBe('0');

  // An out-of-range magnitude and a nonzero value below f32 subnormal precision are both refused.
  for (const rejected of ['2', `0.${'0'.repeat(49)}1`]) {
    inputValue(editor, rejected);
    pressKey(editor, 'Enter');
    expect(panel.onChange).not.toHaveBeenCalled();
    expect(inputFor(panel.container, definition.name)).toBe(editor);
  }

  inputValue(editor, '0.1');
  pressKey(editor, 'Enter');
  expect(panel.onChange).toHaveBeenCalledExactlyOnceWith(definition.name, Math.fround(0.1));
  expect(panel.value(definition.name)).toBe(Math.fround(0.1));
  panel.rerender();
  const committed = inputFor<HTMLButtonElement>(panel.container, definition.name)!;
  expect(committed.tagName).toBe('BUTTON');
  expect(committed.textContent).toBe('0.10');
  expect(committed.getAttribute('aria-valuenow')).toBe(String(Math.fround(0.1)));
});

test.each([
  { type: 'f32', invalid: '6', valid: '1.5' },
  { type: 'i32', invalid: '2.5', valid: '3' },
] as const)('$type numeric editor keeps its error outline while focused inside the parameter panel', ({ type, invalid, valid }) => {
  const definition = { name: 'n1_param_edit_error', line: 1, type, defaultValue: 2, control: 'number', min: 0, max: 5 } as const;
  const panel = renderNumerics([definition]);
  doubleClick(inputFor<HTMLButtonElement>(panel.container, definition.name)!);
  const editor = inputFor(panel.container, definition.name)!;
  expect(editor.matches(':focus-visible')).toBe(true);
  const focusColor = getComputedStyle(editor).outlineColor;

  inputValue(editor, invalid);
  expect(editor.getAttribute('aria-invalid')).toBe('true');
  expect(editor.matches(':focus-visible')).toBe(true);
  expect(editor.value).toBe(invalid);
  expect(getComputedStyle(editor).outlineColor).toBe('rgb(207, 80, 87)');
  expect(getComputedStyle(editor).outlineStyle).toBe('solid');
  expect(getComputedStyle(editor).outlineWidth).toBe('2px');
  expect(panel.onChange).not.toHaveBeenCalled();

  inputValue(editor, valid);
  expect(editor.getAttribute('aria-invalid')).toBe('false');
  expect(getComputedStyle(editor).outlineColor).toBe(focusColor);
  expect(panel.onChange).not.toHaveBeenCalled();
});

test('edits an i32 numeric control in place and rejects fractions and out-of-range integers', () => {
  const definition = { name: 'n1_param_edit_int', line: 1, type: 'i32', defaultValue: 2, control: 'number', min: 0, max: 5 } as const;
  const panel = renderNumerics([definition]);
  const slider = inputFor<HTMLButtonElement>(panel.container, definition.name)!;
  doubleClick(slider);
  const editor = inputFor<HTMLInputElement>(panel.container, definition.name)!;
  expect(editor.value).toBe('2');

  for (const rejected of ['2.5', '6', '-1']) {
    inputValue(editor, rejected);
    pressKey(editor, 'Enter');
    expect(panel.onChange).not.toHaveBeenCalled();
    expect(inputFor(panel.container, definition.name)).toBe(editor);
  }

  inputValue(editor, '5');
  pressKey(editor, 'Enter');
  expect(panel.onChange).toHaveBeenCalledExactlyOnceWith(definition.name, 5);
  expect(panel.value(definition.name)).toBe(5);
  panel.rerender();
  expect(inputFor<HTMLButtonElement>(panel.container, definition.name)!.textContent).toBe('5');
});

test.each([Math.fround(1e-40), Math.fround(-3.4e38)])('numeric label and value stay in one bounded row at 360px: %s', async (value) => {
  await page.viewport(360, 640);
  const name = 'n1_param_a_very_long_slider_parameter_name_that_cannot_fit_on_one_line';
  const definition = { name, line: 1, type: 'f32', defaultValue: value, control: 'number', min: -Math.fround(3.4e38), max: Math.fround(3.4e38) } as const;
  const panel = renderNumerics([definition]);
  const label = [...panel.container.querySelectorAll<HTMLElement>('span[id$="-label"]')].find((candidate) => candidate.textContent === tail(name))!;
  const slider = inputFor<HTMLButtonElement>(panel.container, name)!;
  const row = slider.parentElement!;
  const labelRect = label.getBoundingClientRect();
  const controlRect = slider.getBoundingClientRect();
  expect(getComputedStyle(label).whiteSpace).toBe('normal');
  expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth + 1);
  expect(Math.abs((labelRect.top + labelRect.height / 2) - (controlRect.top + controlRect.height / 2))).toBeLessThan(1);
  expect(Math.abs(row.getBoundingClientRect().right - controlRect.right)).toBeLessThanOrEqual(1);
  expect(controlRect.right).toBeLessThanOrEqual(panel.container.getBoundingClientRect().right + 1);
  expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth);
  expect(slider.scrollWidth).toBeLessThanOrEqual(slider.clientWidth);
});

test('wraps long parameter names at a narrow width and clamps them to three lines without overflow', async () => {
  await page.viewport(360, 640);
  const longName = 'n1_param_ink_width_px_that_is_far_too_long_to_fit_inside_even_a_full_width_row';
  const longDefinition = { name: longName, line: 1, type: 'f32', defaultValue: 1.25, control: 'number', min: 0, max: 5 } as const;
  const container = render({ definitions: [longDefinition], values: { [longName]: 1.25 }, onChange: vi.fn() });
  const label = [...container.querySelectorAll<HTMLElement>('span[id$="-label"]')].find((candidate) => candidate.textContent === tail(longName))!;
  await vi.waitFor(() => {
    expect(getComputedStyle(label).whiteSpace).toBe('normal');
    expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth + 1);
  });
  const labelStyle = getComputedStyle(label);
  expect(label.getAttribute('title')).toBe(tail(longName));
  expect(labelStyle.overflow).toBe('hidden');
  expect(labelStyle.webkitLineClamp).toBe('3');

  const input = inputFor(container, longName)!;
  const row = input.parentElement!;
  const labelRect = label.getBoundingClientRect();
  const inputRect = input.getBoundingClientRect();
  const rowRect = row.getBoundingClientRect();
  expect(Math.abs((labelRect.top + labelRect.height / 2) - (inputRect.top + inputRect.height / 2))).toBeLessThan(1);
  expect(Math.abs(rowRect.right - inputRect.right)).toBeLessThanOrEqual(1);
  expect(inputRect.right).toBeLessThanOrEqual(container.getBoundingClientRect().right + 1);
  expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth);
  expect(container.scrollWidth).toBeLessThanOrEqual(container.clientWidth);
});

test('caps control widths in a wide standalone panel and keeps mixed rows aligned without overflow at 360px', async () => {
  await page.viewport(360, 640);
  const longNumber = 'n1_param_layer_alpha_number_value_that_is_far_too_long_to_fit';
  const longSlider = 'n1_param_layer_beta_slider_value_that_is_far_too_long_to_fit';
  const longSwitchOn = 'n1_param_layer_gamma_switch_on_value_that_is_far_too_long_to_fit';
  const longSwitch = 'n1_param_layer_delta_switch_value_that_is_far_too_long_to_fit';
  const longColor = 'n1_param_layer_epsilon_color_value_that_is_far_too_long_to_fit';
  const longInvalid = 'n1_param_layer_zeta_invalid_value_that_is_far_too_long_to_fit';
  const mixed = [
    { name: longNumber, line: 1, type: 'f32', defaultValue: 1.5, control: 'number', min: 0, max: 5 },
    { name: longSlider, line: 2, type: 'i32', defaultValue: 2, control: 'number', min: 0, max: 5 },
    { name: longSwitchOn, line: 3, type: 'bool', defaultValue: true, control: 'switch' },
    { name: longSwitch, line: 4, type: 'bool', defaultValue: false, control: 'switch' },
    { name: longColor, line: 5, type: 'color', defaultValue: '#123456FF', control: 'color_picker' },
    { name: longInvalid, line: 6, type: 'f32', defaultValue: 1, control: 'number', min: 0, max: 5 },
  ] as const;
  // The last value is intentionally absent so the row renders the invalid state.
  const mixedValues = {
    [longNumber]: 1.5,
    [longSlider]: 2,
    [longSwitchOn]: true,
    [longSwitch]: false,
    [longColor]: '#123456FF',
  };
  const container = render({ definitions: mixed, values: mixedValues, onChange: vi.fn() });

  const panel = container.querySelector<HTMLElement>('[role="group"][aria-label="Shader 参数"]')!;
  expect(panel).not.toBeNull();
  expect(container.querySelectorAll('input[type="number"]')).toHaveLength(0);
  expect(container.querySelectorAll('button[role="slider"]')).toHaveLength(2);
  expect(container.querySelectorAll('input[role="switch"]')).toHaveLength(2);
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
  // This standalone host exercises the width caps, not the narrower real popover.
  expect(panel.getBoundingClientRect().width).toBeGreaterThan(16 * rem);
  expect(inputFor<HTMLButtonElement>(container, longSlider)!.getBoundingClientRect().width).toBeCloseTo(6 * rem);
  expect(inputFor<HTMLButtonElement>(container, longNumber)!.getBoundingClientRect().width).toBeCloseTo(6 * rem);
  expect(container.querySelector(`[aria-label="编辑 ${tail(longColor)}"]`)).not.toBeNull();
  expect(container.querySelector('[role="status"]')!.textContent).toContain('参数值不可用');

  const rows = [...panel.children] as HTMLElement[];
  expect(rows).toHaveLength(mixed.length);
  const panelRect = panel.getBoundingClientRect();
  const rightEdges: number[] = [];
  for (const row of rows) {
    const label = row.firstElementChild as HTMLElement;
    const control = row.lastElementChild as HTMLElement;
    const rowRect = row.getBoundingClientRect();
    const controlRect = control.getBoundingClientRect();
    const labelRect = label.getBoundingClientRect();

    const labelStyle = getComputedStyle(label);
    expect(labelStyle.whiteSpace).toBe('normal');
    expect(labelStyle.overflow).toBe('hidden');
    expect(labelStyle.webkitLineClamp).toBe('3');
    expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth + 1);
    expect(labelRect.right).toBeLessThanOrEqual(controlRect.left + 1);

    expect(Math.abs(rowRect.right - controlRect.right)).toBeLessThanOrEqual(1);
    expect(controlRect.right).toBeLessThanOrEqual(panelRect.right + 1);
    expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth);
    rightEdges.push(controlRect.right);
  }
  expect(Math.max(...rightEdges) - Math.min(...rightEdges)).toBeLessThanOrEqual(1);
  expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth);
  expect(container.scrollWidth).toBeLessThanOrEqual(container.clientWidth);
});

test('输入能力：参数框不绕过公共 Hover，触摸点击保持数值且颜色入口可用', async () => {
  const onChange = vi.fn();
  const container = render({ definitions, values, onChange });
  const number = inputFor<HTMLButtonElement>(container, 'n1_param_float')!;
  const color = inputFor<HTMLButtonElement>(container, 'n1_param_color')!;
  const before = await expectInputHover(number);
  // Check both mouse targets before touch injection suppresses compatibility mouse events.
  await expectInputHover(color);
  await tap(number);
  expect(onChange).not.toHaveBeenCalled();
  if (!hasMouseHover()) expect(feedbackColors(number)).toEqual(before);
  await tap(color);
  await vi.waitFor(() => expect(document.querySelector('[data-slot="shader-color-popover"]')).not.toBeNull());
  expect(color.getAttribute('aria-expanded')).toBe('true');
});
