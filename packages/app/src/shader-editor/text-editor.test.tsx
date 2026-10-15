// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import '../style.css';

import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';

import { TextEditor } from './text-editor';
import { expectGutterTracksTextarea, gutterContent, lineRect } from './text-line-geometry.helpers';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
/** Lets a test replace the draft from outside the textarea, as a template or session reset does. */
let replaceValue: ((value: string) => void) | undefined;
let setDisabledState: ((disabled: boolean) => void) | undefined;

afterEach(() => {
  if (root) act(() => root?.unmount());
  root = undefined;
  replaceValue = undefined;
  setDisabledState = undefined;
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

function Host({ initialValue, onChange }: { initialValue: string; onChange?(value: string): void }) {
  const [value, setValue] = useState(initialValue);
  const [disabled, setDisabled] = useState(false);
  replaceValue = setValue;
  setDisabledState = setDisabled;
  return (
    <div style={{ display: 'flex', width: '30rem', height: '14rem' }}>
      <TextEditor
        value={value}
        ariaLabel="测试文本"
        disabled={disabled}
        onValueChange={(next) => {
          setValue(next);
          onChange?.(next);
        }}
      />
    </div>
  );
}

function render(initialValue: string, onChange?: (value: string) => void) {
  if (root) {
    act(() => root?.unmount());
    root = undefined;
  }
  document.body.replaceChildren();
  const mount = document.createElement('div');
  document.body.append(mount);
  act(() => {
    root = createRoot(mount);
    root.render(<Host initialValue={initialValue} onChange={onChange} />);
  });
  const host = mount.firstElementChild as HTMLDivElement;
  const textarea = host.querySelector<HTMLTextAreaElement>('[data-slot="text-editor-input"]')!;
  const gutter = host.querySelector<HTMLElement>('[data-slot="text-editor-gutter"]')!;
  return { host, textarea, gutter, content: gutterContent(gutter) };
}

function lineNumbers(gutter: HTMLElement) {
  return (gutter.textContent ?? '').split('\n');
}

function typeInto(textarea: HTMLTextAreaElement, value: string) {
  const valueSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
  act(() => {
    valueSetter?.call(textarea, value);
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

test('numbers an empty draft as line 1 without leaking into the input', () => {
  const { textarea, gutter } = render('');

  expect(lineNumbers(gutter)).toEqual(['1']);
  expect(textarea.value).toBe('');
  expect(textarea.getAttribute('aria-label')).toBe('测试文本');
  expect(textarea.getAttribute('wrap')).toBe('off');
  expect(gutter.getAttribute('aria-hidden')).toBe('true');
  expect(gutter.querySelector('[tabindex]')).toBeNull();
});

test('counts LF, CRLF, lone CR, and a trailing newline as logical lines', () => {
  for (const value of ['a\nb\nc', 'a\r\nb\r\nc', 'a\rb\rc', 'a\nb\n']) {
    const { textarea, gutter } = render(value);
    expect(lineNumbers(gutter)).toEqual(['1', '2', '3']);
    // The textarea normalizes line breaks, so it still holds only the source text.
    expect(textarea.value.split('\n')).toHaveLength(3);
    expect(textarea.value).not.toContain('1');
  }
});

test('widens the gutter when the line count gains a digit', () => {
  const nine = render(Array.from({ length: 9 }, (_, index) => `line ${index}`).join('\n'));
  const nineWidth = nine.gutter.getBoundingClientRect().width;

  const ten = render(Array.from({ length: 10 }, (_, index) => `line ${index}`).join('\n'));
  expect(lineNumbers(ten.gutter)).toEqual(Array.from({ length: 10 }, (_, index) => String(index + 1)));
  expect(ten.gutter.getBoundingClientRect().width).toBeGreaterThan(nineWidth);

  // The two-digit number must still fit inside the gutter.
  const gutterRect = ten.gutter.getBoundingClientRect();
  const widest = lineRect(ten.content, 9);
  expect(widest.left).toBeGreaterThanOrEqual(gutterRect.left - 1);
  expect(widest.right).toBeLessThanOrEqual(gutterRect.right - 1);
});

test('derives line numbers from the controlled value after input and after an external replacement', () => {
  const onChange = vi.fn();
  const { textarea, gutter } = render('one', onChange);

  typeInto(textarea, 'one\ntwo\nthree');
  expect(onChange).toHaveBeenCalledWith('one\ntwo\nthree');
  expect(lineNumbers(gutter)).toEqual(['1', '2', '3']);

  act(() => replaceValue?.('a\r\nb'));
  expect(lineNumbers(gutter)).toEqual(['1', '2']);
  expect(textarea.value).toBe('a\nb');
});

test('disables the same textarea while keeping its line numbers', () => {
  const { textarea, gutter } = render('one\ntwo');
  expect(lineNumbers(gutter)).toEqual(['1', '2']);

  act(() => setDisabledState?.(true));
  const same = document.querySelector<HTMLTextAreaElement>('[data-slot="text-editor-input"]')!;
  expect(same).toBe(textarea);
  expect(same.disabled).toBe(true);
  expect(lineNumbers(gutter)).toEqual(['1', '2']);

  act(() => setDisabledState?.(false));
  expect(same.disabled).toBe(false);
});

test('keeps line numbers on the real text layout while scrolling, including at the end and with a horizontal scrollbar', async () => {
  const value = Array.from({ length: 200 }, (_, index) => `// shader line ${index} ${'x'.repeat(60)}`).join('\n');
  const { textarea, gutter, content } = render(value);

  await vi.waitFor(() => expect(textarea.scrollHeight).toBeGreaterThan(textarea.clientHeight));
  expect(textarea.scrollWidth).toBeGreaterThan(textarea.clientWidth);
  // The number block and the source text must render at the same height, and the
  // gutter must exclude the space the horizontal scrollbar takes.
  await vi.waitFor(() => expectGutterTracksTextarea(textarea, gutter));

  const firstLineBefore = lineRect(content, 0).top;
  act(() => { textarea.scrollTop = 300; });
  await vi.waitFor(() => expect(textarea.scrollTop).toBe(300));
  // The gutter follows the textarea's scroll offset by exactly that amount.
  await vi.waitFor(() => expect(Math.abs(firstLineBefore - lineRect(content, 0).top - 300)).toBeLessThanOrEqual(1));

  const gutterBefore = gutter.getBoundingClientRect();
  act(() => { textarea.scrollLeft = 200; });
  await vi.waitFor(() => expect(textarea.scrollLeft).toBeGreaterThan(0));
  const gutterAfter = gutter.getBoundingClientRect();
  expect(Math.abs(gutterAfter.left - gutterBefore.left)).toBeLessThanOrEqual(1);
  expect(Math.abs(gutterAfter.top - gutterBefore.top)).toBeLessThanOrEqual(1);

  act(() => { textarea.scrollTop = textarea.scrollHeight; });
  // Keep the final geometry inside waitFor: the scroll event may not have synced
  // the gutter yet when the scrollTop assertion first succeeds.
  await vi.waitFor(() => {
    expectGutterTracksTextarea(textarea, gutter);
    // The last line number stays above the horizontal scrollbar, not hidden behind it.
    expect(lineRect(content, 199).bottom).toBeLessThanOrEqual(gutter.getBoundingClientRect().bottom + 1);
  });
});

test('realigns after the draft is replaced by a much shorter one', async () => {
  const { textarea, gutter, content } = render(Array.from({ length: 300 }, (_, index) => `// line ${index}`).join('\n'));

  act(() => { textarea.scrollTop = textarea.scrollHeight; });
  await vi.waitFor(() => expect(textarea.scrollTop).toBeGreaterThan(0));

  act(() => replaceValue?.('only one line'));
  await vi.waitFor(() => expect(textarea.scrollTop).toBe(0));
  expect(lineNumbers(gutter)).toEqual(['1']);
  await vi.waitFor(() => expectGutterTracksTextarea(textarea, gutter));
  // The single number starts inside the content padding, exactly like the text line.
  const style = getComputedStyle(textarea);
  const firstGlyphOffset = lineRect(content, 0).top - content.getBoundingClientRect().top;
  expect(firstGlyphOffset).toBeGreaterThanOrEqual(parseFloat(style.paddingTop) - 1);
  expect(firstGlyphOffset).toBeLessThanOrEqual(parseFloat(style.paddingTop) + parseFloat(style.lineHeight) + 1);
});

test('keeps one line number per source line when the editor narrows', async () => {
  const value = Array.from({ length: 40 }, (_, index) => `// ${'y'.repeat(200)} ${index}`).join('\n');
  const { host, textarea, gutter } = render(value);
  const heightBefore = textarea.getBoundingClientRect().height;
  expect(lineNumbers(gutter)).toHaveLength(40);

  act(() => { host.style.width = '14rem'; });
  await vi.waitFor(() => expect(host.getBoundingClientRect().width).toBeLessThan(240));
  expect(lineNumbers(gutter)).toHaveLength(40);
  await vi.waitFor(() => expect(textarea.scrollWidth).toBeGreaterThan(textarea.clientWidth));

  // Wrapping would make scrollHeight far taller than one line box per source line.
  const style = getComputedStyle(textarea);
  const padding = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
  expect(textarea.scrollHeight).toBeLessThanOrEqual(40 * parseFloat(style.lineHeight) + padding + 1);
  expect(textarea.getBoundingClientRect().height).toBeCloseTo(heightBefore, 0);
});
