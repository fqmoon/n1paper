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

test('is a modal editor with a backdrop, fixed target, draft, and apply controls', () => {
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

test('rejects outside presses with visual feedback instead of requesting a close', () => {
  const onRequestClose = vi.fn(() => true);
  renderEditor({ onRequestClose });
  const backdrop = document.querySelector<HTMLElement>('[data-slot="shader-editor-backdrop"]')!;

  act(() => backdrop.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 })));

  expect(onRequestClose).not.toHaveBeenCalled();
  expect(document.querySelector('[data-slot="shader-editor-modal"]')).not.toBeNull();
  expect(document.querySelector('[data-slot="shader-editor-modal"]')!.className).toContain('invalidDismissal');
});

test('applies the draft and remains open', () => {
  const values = renderEditor({ draft: 'draft source' });
  act(() => Array.from(document.querySelectorAll('button')).find((button) => button.textContent === '应用')!.click());
  expect(values.onApply).toHaveBeenCalledWith('draft source');
  expect(document.querySelector('[data-slot="shader-editor-modal"]')).not.toBeNull();
  expect(Array.from(document.querySelectorAll('button')).some((button) => button.textContent === '重置')).toBe(false);
});

test('uses the header close button as the explicit close action', () => {
  const onRequestClose = vi.fn(() => false);
  renderEditor({ onRequestClose });

  act(() => document.querySelector<HTMLButtonElement>('[aria-label="关闭 Shader Editor"]')!.click());

  expect(onRequestClose).toHaveBeenCalledOnce();
  expect(document.querySelector('[data-slot="shader-editor-modal"]')).not.toBeNull();
});
