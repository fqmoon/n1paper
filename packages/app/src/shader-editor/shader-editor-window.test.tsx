// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';

import { DEFAULT_WGSL_SOURCE, ShaderEditorWindow } from './shader-editor-window';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;

afterEach(() => {
  if (root) act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

function renderEditor(overrides: Partial<React.ComponentProps<typeof ShaderEditorWindow>> = {}) {
  const values = {
    target: { paperId: 'paper-1', layerId: 'layer-1' },
    draft: DEFAULT_WGSL_SOURCE,
    dirty: false,
    onDraftChange: vi.fn(),
    onApply: vi.fn(),
    onReset: vi.fn(),
    onRequestClose: vi.fn(() => true),
    ...overrides,
  };
  const container = document.createElement('div');
  document.body.append(container);
  act(() => {
    root = createRoot(container);
    root.render(<ShaderEditorWindow {...values} />);
  });
  return values;
}

test('is a modal editor with a backdrop, fixed target, draft, reset, and apply controls', () => {
  const values = renderEditor();
  const modal = document.querySelector('[data-slot="shader-editor-modal"]')!;
  expect(modal.getAttribute('role')).toBe('dialog');
  expect(document.querySelector('[data-slot="shader-editor-backdrop"]')).not.toBeNull();
  expect(modal.textContent).toContain('paper-1');
  expect(modal.textContent).toContain('layer-1');
  expect(modal.querySelector('[aria-label="调整 Shader Window 大小"]')).toBeNull();
  const textarea = document.querySelector<HTMLTextAreaElement>('textarea')!;
  const valueSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
  act(() => {
    valueSetter?.call(textarea, 'edited draft');
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(values.onDraftChange).toHaveBeenCalledWith('edited draft');
  expect(values.onApply).not.toHaveBeenCalled();
});

test('applies the draft and remains open, while reset restores the mock source', () => {
  const values = renderEditor({ draft: 'draft source' });
  act(() => Array.from(document.querySelectorAll('button')).find((button) => button.textContent === 'Apply')!.click());
  expect(values.onApply).toHaveBeenCalledWith('draft source');
  expect(document.querySelector('[data-slot="shader-editor-modal"]')).not.toBeNull();
  act(() => Array.from(document.querySelectorAll('button')).find((button) => button.textContent === 'Reset')!.click());
  expect(values.onReset).toHaveBeenCalledOnce();
});

test('uses the same close handler for the header close button and Discard', () => {
  const onRequestClose = vi.fn(() => false);
  renderEditor({ onRequestClose });

  act(() => document.querySelector<HTMLButtonElement>('[aria-label="关闭 Shader Editor"]')!.click());
  act(() => Array.from(document.querySelectorAll('button')).find((button) => button.textContent === 'Discard')!.click());

  expect(onRequestClose).toHaveBeenCalledTimes(2);
  expect(document.querySelector('[data-slot="shader-editor-modal"]')).not.toBeNull();
});
