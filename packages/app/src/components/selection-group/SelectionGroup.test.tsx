// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { Button } from '../button/Button';
import { SelectionGroup, SelectionGroupItem } from './SelectionGroup';
import '../../style.css';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function radios() {
  return Array.from(host.querySelectorAll<HTMLButtonElement>('[role="radio"]'));
}

function choices(disabled = false) {
  return <>
    <div><SelectionGroupItem value="a">A</SelectionGroupItem></div>
    <SelectionGroupItem value="b" disabled={disabled}>B</SelectionGroupItem>
    <SelectionGroupItem value="c">C</SelectionGroupItem>
  </>;
}

test('Tab enters the selected item once; arrows wrap and skip disabled items, Home/End select boundaries', async () => {
  const changed = vi.fn();
  function Harness() {
    const [value, setValue] = useState('a');
    return <>
      <Button>之前</Button>
      <SelectionGroup aria-label="选择" value={value} onValueChange={(next) => { changed(next); setValue(next); }}>
        {choices(true)}
      </SelectionGroup>
      <Button>之后</Button>
    </>;
  }
  act(() => root.render(<Harness />));
  const [a, b, c] = radios();
  host.querySelector<HTMLButtonElement>('button')!.focus();
  await act(async () => { await userEvent.keyboard('{Tab}'); });
  expect(document.activeElement).toBe(a);
  for (const [key, expected] of [['ArrowRight', c], ['ArrowDown', a], ['ArrowLeft', c], ['Home', a], ['End', c]] as const) {
    await act(async () => { await userEvent.keyboard(`{${key}}`); });
    expect(document.activeElement).toBe(expected);
    expect(expected.getAttribute('aria-checked')).toBe('true');
    expect(radios().map((item) => item.tabIndex)).toEqual(radios().map((item) => item === expected ? 0 : -1));
  }
  expect(b.disabled).toBe(true);
  expect(changed.mock.calls.flat()).toEqual(['c', 'a', 'c', 'a', 'c']);
  await act(async () => { await userEvent.keyboard('{Tab}'); });
  expect(document.activeElement?.textContent).toBe('之后');
  await act(async () => { await userEvent.keyboard('{Shift>}{Tab}{/Shift}'); });
  expect(document.activeElement).toBe(c);
});

test('selection remains controlled; click, Enter and Space on the selected item do not submit again', async () => {
  const changed = vi.fn();
  act(() => root.render(<SelectionGroup aria-label="选择" value="a" onValueChange={changed}>{choices()}</SelectionGroup>));
  const [a, b] = radios();
  a.focus();
  await act(async () => { await userEvent.keyboard('{Enter}[Space]'); });
  act(() => { a.click(); b.click(); });
  expect(changed).toHaveBeenCalledExactlyOnceWith('b');
  expect(radios().map((item) => item.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false']);
  act(() => b.focus());
  await act(async () => { await userEvent.keyboard('{Enter}[Space]'); });
  expect(changed.mock.calls.flat()).toEqual(['b', 'b', 'b']);
});

test('rejected keyboard selection retains focus, selection and the Tab entry', async () => {
  const changed = vi.fn(() => false);
  act(() => root.render(<SelectionGroup aria-label="选择" value="a" onValueChange={changed}>{choices()}</SelectionGroup>));
  const [a] = radios();
  a.focus();
  await act(async () => { await userEvent.keyboard('{ArrowRight}{End}'); });
  expect(changed.mock.calls.flat()).toEqual(['b', 'c']);
  expect(document.activeElement).toBe(a);
  expect(radios().map((item) => item.tabIndex)).toEqual([0, -1, -1]);
  expect(radios().map((item) => item.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false']);
});

test('missing selection uses the first enabled item as a Tab entry without activating it, including a single visible item', async () => {
  const changed = vi.fn();
  act(() => root.render(<SelectionGroup aria-label="选择" value="hidden" onValueChange={changed}>
    <SelectionGroupItem value="a" disabled>A</SelectionGroupItem>
    <SelectionGroupItem value="b">B</SelectionGroupItem>
  </SelectionGroup>));
  const [a, b] = radios();
  expect(radios().map((item) => item.tabIndex)).toEqual([-1, 0]);
  expect(a.getAttribute('aria-checked')).toBe('false');
  expect(b.getAttribute('aria-checked')).toBe('false');
  expect(changed).not.toHaveBeenCalled();
  b.focus();
  await act(async () => { await userEvent.keyboard('{ArrowRight}'); });
  expect(changed).toHaveBeenCalledExactlyOnceWith('b');
});

test('a disabled selected item keeps its value while Tab and arrows use enabled items', async () => {
  const changed = vi.fn();
  function Harness() {
    const [value, setValue] = useState('a');
    return <>
      <Button>之前</Button>
      <SelectionGroup aria-label="选择" value={value} onValueChange={(next) => { changed(next); setValue(next); }}>
        <SelectionGroupItem value="a" disabled>A</SelectionGroupItem>
        <SelectionGroupItem value="b">B</SelectionGroupItem>
        <SelectionGroupItem value="c">C</SelectionGroupItem>
      </SelectionGroup>
      <Button>之后</Button>
    </>;
  }
  act(() => root.render(<Harness />));
  const [a, b, c] = radios();
  expect(a.disabled).toBe(true);
  expect(radios().map((item) => item.tabIndex)).toEqual([-1, 0, -1]);
  host.querySelector<HTMLButtonElement>('button')!.focus();
  await act(async () => { await userEvent.keyboard('{Tab}'); });
  expect(document.activeElement).toBe(b);
  expect(a.getAttribute('aria-checked')).toBe('true');
  expect(b.getAttribute('aria-checked')).toBe('false');
  act(() => a.click());
  expect(changed).not.toHaveBeenCalled();
  await act(async () => { await userEvent.keyboard('{ArrowRight}'); });
  expect(document.activeElement).toBe(c);
  expect(c.getAttribute('aria-checked')).toBe('true');
  expect(changed.mock.calls.flat()).toEqual(['c']);
  await act(async () => { await userEvent.keyboard('{ArrowRight}'); });
  expect(document.activeElement).toBe(b);
  expect(b.getAttribute('aria-checked')).toBe('true');
  expect(a.getAttribute('aria-checked')).toBe('false');
  expect(changed.mock.calls.flat()).toEqual(['c', 'b']);
});

test('external selection and reordered options follow focus only while it is inside the group', () => {
  const changed = vi.fn();
  const render = (value: string, values = ['a', 'b', 'c']) => act(() => root.render(<>
    <Button>外部</Button>
    <SelectionGroup aria-label="选择" value={value} onValueChange={changed} orientation="vertical">
      {values.map((item) => <SelectionGroupItem key={item} value={item}>{item}</SelectionGroupItem>)}
    </SelectionGroup>
  </>));
  render('a');
  const outside = host.querySelector<HTMLButtonElement>('button')!;
  const [a, b] = radios();
  b.focus();
  expect(changed).not.toHaveBeenCalled();
  render('b');
  expect(document.activeElement).toBe(b);
  render('a');
  expect(document.activeElement).toBe(a);
  render('a', ['c', 'b', 'a']);
  expect(document.activeElement).toBe(a);
  expect(radios().map((item) => item.tabIndex)).toEqual([-1, -1, 0]);
  outside.focus();
  render('c', ['c', 'b', 'a']);
  expect(document.activeElement).toBe(outside);
  expect(radios().map((item) => item.tabIndex)).toEqual([0, -1, -1]);
  expect(changed).not.toHaveBeenCalled();
});

test('disabled groups have no Tab entry or selection side effects and recover when enabled', async () => {
  const changed = vi.fn();
  const render = (disabled: boolean) => act(() => root.render(<SelectionGroup aria-label="选择" value="a" onValueChange={changed} disabled={disabled}>
    {choices()}
  </SelectionGroup>));
  render(true);
  expect(radios().every((item) => item.disabled && item.tabIndex === -1)).toBe(true);
  act(() => radios()[1].click());
  expect(changed).not.toHaveBeenCalled();
  render(false);
  expect(radios().map((item) => item.tabIndex)).toEqual([0, -1, -1]);
  radios()[0].focus();
  await act(async () => { await userEvent.keyboard('{ArrowRight}'); });
  expect(changed).toHaveBeenCalledExactlyOnceWith('b');
});

test('托盘、选中指示器与悬停色由公共层提供', async () => {
  act(() => root.render(<SelectionGroup aria-label="选择" value="a" onValueChange={() => {}}>{choices()}</SelectionGroup>));
  const group = host.querySelector<HTMLElement>('[role="radiogroup"]')!;
  const [a, b] = radios();
  const indicator = host.querySelector<HTMLElement>('[data-slot="selection-indicator"]')!;

  // One tray, one selected fill: consumers only add their own geometry.
  expect(getComputedStyle(group).backgroundColor).toBe('rgba(0, 0, 0, 0.04)');
  expect(getComputedStyle(group).borderRadius).toBe('12px');
  expect(getComputedStyle(indicator).backgroundColor).toBe('rgb(255, 255, 255)');
  expect(getComputedStyle(indicator).boxShadow).not.toBe('none');
  expect(getComputedStyle(a).backgroundColor).toBe('rgba(0, 0, 0, 0)');

  if (!matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  await page.getByRole('radio', { name: 'B' }).hover();
  await vi.waitFor(() => expect(getComputedStyle(b).backgroundColor).toBe('rgba(0, 0, 0, 0.1)'));
  // The selected item is drawn by the indicator and must not react as well.
  await page.getByRole('radio', { name: 'A' }).hover();
  await vi.waitFor(() => expect(getComputedStyle(a).backgroundColor).toBe('rgba(0, 0, 0, 0)'));
});
