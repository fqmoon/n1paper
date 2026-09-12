// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';

import { SaveAsTemplateDialog, ShaderTemplateLibrary, ShaderTemplateLibraryDialog } from './template-library';
import type { ShaderTemplate } from './types';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const templates: ShaderTemplate[] = [
  { uuid: 'system-1', name: 'System template', shaderSource: 'system source', shaderApiVersion: 2, source: 'system' },
  { uuid: 'user-1', name: 'A very long user template name', shaderSource: 'user source', shaderApiVersion: 2, source: 'user' },
];

let root: Root | undefined;

afterEach(() => {
  if (root) act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

function renderLibrary(overrides: Partial<React.ComponentProps<typeof ShaderTemplateLibrary>> = {}) {
  const container = document.createElement('div');
  document.body.append(container);
  const values = {
    templates,
    onApply: vi.fn(),
    onRenameTemplate: vi.fn(),
    onDeleteTemplate: vi.fn(),
    ...overrides,
  };
  act(() => {
    root = createRoot(container);
    root.render(<ShaderTemplateLibrary {...values} />);
  });
  return { container, values };
}

test('renders the library page through a viewport Portal', () => {
  const container = document.createElement('div');
  document.body.append(container);
  const onOpenChange = vi.fn();
  act(() => {
    root = createRoot(container);
    root.render(<ShaderTemplateLibraryDialog open onOpenChange={onOpenChange} templates={templates} onApply={vi.fn()} />);
  });

  expect(container.querySelector('[data-slot="shader-template-library"]')).toBeNull();
  expect(document.querySelector('[role="dialog"][aria-label="Shader 模板库"]')).not.toBeNull();
  expect(document.querySelector('[data-slot="shader-template-library"]')).not.toBeNull();
});

test('shows only fixed preview placeholders and names in the first-level grid', () => {
  const { container } = renderLibrary();
  const cards = container.querySelectorAll('[data-template-uuid]');

  expect(cards).toHaveLength(2);
  expect(container.querySelector('[data-slot="shader-template-detail"]')).toBeNull();
  expect(container.textContent).not.toContain('system source');
  expect(container.textContent).not.toContain('应用');
  expect(cards[0].querySelectorAll('button')).toHaveLength(0);
  expect(cards[0].querySelector('[aria-hidden="true"]')).not.toBeNull();
});

test('enters detail without applying, and protects system templates', () => {
  const { container, values } = renderLibrary();
  act(() => container.querySelector<HTMLButtonElement>('[data-template-uuid="system-1"]')?.click());

  const detail = container.querySelector('[data-slot="shader-template-detail"]')!;
  expect(detail.textContent).toContain('System template');
  expect(detail.querySelector('[aria-label="Shader 预览占位"]')).not.toBeNull();
  expect(detail.textContent).not.toContain('system source');
  expect(detail.querySelector('button:nth-of-type(2)')?.textContent).not.toBe('重命名');
  expect(detail.textContent).not.toContain('删除');
  expect(values.onApply).not.toHaveBeenCalled();
});

test('disables apply and explains incompatibility while retaining browsing', () => {
  const { container, values } = renderLibrary({ compatibility: { compatible: false, reason: '目标只支持 v1' } });
  act(() => container.querySelector<HTMLButtonElement>('[data-template-uuid="user-1"]')?.click());

  const apply = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === '应用')!;
  expect(apply.disabled).toBe(true);
  expect(container.textContent).toContain('目标只支持 v1');
  act(() => apply.click());
  expect(values.onApply).not.toHaveBeenCalled();
});

test('confirms user-template deletion and leaves cancel side-effect free', async () => {
  const onDeleteTemplate = vi.fn();
  const { container } = renderLibrary({ onDeleteTemplate });
  act(() => container.querySelector<HTMLButtonElement>('[data-template-uuid="user-1"]')?.click());
  act(() => Array.from(container.querySelectorAll('button')).find((button) => button.textContent === '删除')?.click());

  const dialog = document.querySelector('[role="alertdialog"]')!;
  expect(dialog.textContent).toContain('A very long user template name');
  act(() => Array.from(dialog.querySelectorAll('button')).find((button) => button.textContent === '取消')?.click());
  expect(onDeleteTemplate).not.toHaveBeenCalled();

  act(() => Array.from(container.querySelectorAll('button')).find((button) => button.textContent === '删除')?.click());
  const confirm = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')).find((button) => button.textContent === '删除')!;
  await act(async () => {
    confirm.click();
    await Promise.resolve();
  });
  expect(onDeleteTemplate).toHaveBeenCalledWith('user-1');
});

test('provides a name-only save dialog with the default selected', async () => {
  const onCreateTemplate = vi.fn();
  const onOpenChange = vi.fn();
  const container = document.createElement('div');
  document.body.append(container);
  act(() => {
    root = createRoot(container);
    root.render(
      <SaveAsTemplateDialog
        open
        defaultName="Untitled template"
        onOpenChange={onOpenChange}
        onCreateTemplate={onCreateTemplate}
      />,
    );
  });

  const input = document.querySelector<HTMLInputElement>('[aria-label="模板名称"]')!;
  expect(input.value).toBe('Untitled template');
  await vi.waitFor(() => {
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe(input.value.length);
  });
  expect(document.body.textContent).not.toContain('Untitled template source');

  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  await act(async () => {
    setter?.call(input, '  New template  ');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector<HTMLButtonElement>('[role="dialog"] button:last-child')?.click();
    await Promise.resolve();
  });
  expect(onCreateTemplate).toHaveBeenCalledWith('New template');
});
