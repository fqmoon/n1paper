// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';

import '../../style.css';
import { FieldLabel } from './FieldLabel';
import { tap } from '@/test-support/input-feedback.helpers';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let host: HTMLDivElement | undefined;

afterEach(() => {
  if (root) act(() => root?.unmount());
  root = undefined;
  host?.remove();
  host = undefined;
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

function mount(children: ReactNode) {
  host = document.createElement('div');
  document.body.append(host);
  act(() => {
    root = createRoot(host!);
    root.render(children);
  });
}

test('clicking the text triggers an enabled help chip and does nothing without one', async () => {
  const render = (help?: { label: string; content: string; disabled?: boolean }) => act(() => root!.render(
    <FieldLabel id="field-label" className="field-text" help={help}>文案</FieldLabel>,
  ));
  mount(<FieldLabel id="field-label" className="field-text">文案</FieldLabel>);

  const text = () => document.getElementById('field-label')!;
  expect(text().textContent).toBe('文案');
  expect(text().className).toBe('field-text');
  act(() => text().click());
  expect(document.querySelector('[data-slot="help-popover"]')).toBeNull();

  render({ label: '文案帮助', content: '文案说明' });
  act(() => text().click());
  await vi.waitFor(() => expect(document.querySelector('[data-slot="help-popover"][data-open]')?.textContent).toBe('文案说明'));
  act(() => text().click());
  await vi.waitFor(() => expect(document.querySelector('[data-slot="help-popover"]')).toBeNull());

  render({ label: '文案帮助', content: '文案说明', disabled: true });
  act(() => text().click());
  expect(document.querySelector('[data-slot="help-popover"]')).toBeNull();
});


test('real mouse and touch clicks toggle help and interrupted gestures do not swallow activation', async () => {
  const render = (help?: { label: string; content: string; disabled?: boolean }) => act(() => root!.render(
    <FieldLabel id="field-label" className="field-text" help={help}>文案</FieldLabel>,
  ));
  mount(<FieldLabel id="field-label" className="field-text">文案</FieldLabel>);
  const text = () => document.getElementById('field-label')!;
  render({ label: '文案帮助', content: '文案说明' });

  await userEvent.click(text());
  await vi.waitFor(() => expect(document.querySelector('[data-slot="help-popover"][data-open]')).not.toBeNull());
  await userEvent.click(text());
  await vi.waitFor(() => expect(document.querySelector('[data-slot="help-popover"]')).toBeNull());

  await tap(text());
  await vi.waitFor(() => expect(document.querySelector('[data-slot="help-popover"][data-open]')).not.toBeNull());
  await tap(text());
  await vi.waitFor(() => expect(document.querySelector('[data-slot="help-popover"]')).toBeNull());

  await userEvent.click(text());
  await vi.waitFor(() => expect(document.querySelector('[data-slot="help-popover"][data-open]')).not.toBeNull());
  act(() => {
    text().dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse', isPrimary: true }));
    text().dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
  });
  await userEvent.click(text());
  await vi.waitFor(() => expect(document.querySelector('[data-slot="help-popover"]')).toBeNull());

  render({ label: '文案帮助', content: '文案说明', disabled: true });
  await userEvent.click(text());
  expect(document.querySelector('[data-slot="help-popover"]')).toBeNull();
});
