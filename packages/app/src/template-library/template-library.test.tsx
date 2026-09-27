// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act } from 'react';
import { page } from 'vitest/browser';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';

import { OverlayStackProvider } from '@/components/dialog/OverlayStack';
import { SaveAsTemplateDialog, ShaderTemplateLibrary, ShaderTemplateLibraryDialog } from './template-library';
import type { ShaderTemplate } from './types';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const templates: ShaderTemplate[] = [
  { uuid: 'system-1', name: 'System template', shaderSource: 'system source', shaderApiVersion: 3, source: 'system' },
  { uuid: 'user-1', name: 'A very long user template name', shaderSource: 'user source', shaderApiVersion: 3, source: 'user' },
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
    root.render(<OverlayStackProvider><ShaderTemplateLibrary {...values} /></OverlayStackProvider>);
  });
  return { container, values };
}

test('renders the library page through a viewport Portal', () => {
  const container = document.createElement('div');
  document.body.append(container);
  const onOpenChange = vi.fn();
  act(() => {
    root = createRoot(container);
    root.render(<OverlayStackProvider><ShaderTemplateLibraryDialog open onOpenChange={onOpenChange} templates={templates} onApply={vi.fn()} /></OverlayStackProvider>);
  });

  expect(container.querySelector('[data-slot="shader-template-library"]')).toBeNull();
  expect(document.querySelector('[role="dialog"][aria-label="Shader 模板库"]')).not.toBeNull();
  expect(document.querySelector('[data-slot="shader-template-library"]')).not.toBeNull();
});

test('keeps nested delete confirmation above the library and physically interactive', async () => {
  const onDeleteTemplate = vi.fn();
  const container = document.createElement('div');
  document.body.append(container);
  act(() => {
    root = createRoot(container);
    root.render(
      <OverlayStackProvider>
        <ShaderTemplateLibraryDialog open onOpenChange={vi.fn()} templates={templates} onApply={vi.fn()} onDeleteTemplate={onDeleteTemplate} />
      </OverlayStackProvider>,
    );
  });

  act(() => document.querySelector<HTMLButtonElement>('[data-template-uuid="user-1"]')?.click());
  act(() => Array.from(document.querySelectorAll('button')).find((button) => button.textContent === '删除')?.click());

  const libraryPopup = document.querySelector<HTMLElement>('[role="dialog"][aria-label="Shader 模板库"]')!;
  const confirmation = document.querySelector<HTMLElement>('[role="alertdialog"]')!;
  expect(Number(getComputedStyle(confirmation).zIndex)).toBeGreaterThan(Number(getComputedStyle(libraryPopup).zIndex));

  const confirmButton = Array.from(confirmation.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === '删除')!;
  const buttonRect = confirmButton.getBoundingClientRect();
  expect(document.elementFromPoint(buttonRect.left + buttonRect.width / 2, buttonRect.top + buttonRect.height / 2)).toBe(confirmButton);
  await act(async () => {
    vi.useFakeTimers();
    try {
      await page.elementLocator(confirmButton).click();
    } finally {
      vi.useRealTimers();
    }
  });
  expect(onDeleteTemplate).toHaveBeenCalledWith('user-1');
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

test('shows a template warning without disabling application', async () => {
  const { container, values } = renderLibrary({ templateWarning: '模板版本不兼容，可能存在风险。' });
  act(() => container.querySelector<HTMLButtonElement>('[data-template-uuid="user-1"]')?.click());

  const apply = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === '应用')!;
  expect(apply.disabled).toBe(false);
  expect(container.textContent).toContain('模板版本不兼容，可能存在风险。');
  await act(async () => { apply.click(); await Promise.resolve(); });
  expect(values.onApply).toHaveBeenCalledWith(templates[1]);
});

test('reports that a template was applied through the default pipeline', async () => {
  const onApply = vi.fn(async () => ({ usingFallbackPipeline: true }));
  const { container } = renderLibrary({ onApply });
  act(() => container.querySelector<HTMLButtonElement>('[data-template-uuid="system-1"]')?.click());

  await act(async () => {
    Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === '应用')?.click();
    await Promise.resolve();
  });

  expect(onApply).toHaveBeenCalledOnce();
  expect(container.textContent).toContain('模板已应用，但目标 Layer 的 Shader 编译失败，已使用默认渲染。');
});

test('clears the fallback notice after a successful template application', async () => {
  const onApply = vi.fn()
    .mockResolvedValueOnce({ usingFallbackPipeline: true })
    .mockResolvedValueOnce({ usingFallbackPipeline: false });
  const { container } = renderLibrary({ onApply });
  act(() => container.querySelector<HTMLButtonElement>('[data-template-uuid="system-1"]')?.click());
  const apply = () => Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === '应用')!;

  await act(async () => { apply().click(); await Promise.resolve(); });
  expect(container.textContent).toContain('目标 Layer 的 Shader 编译失败');
  await act(async () => { apply().click(); await Promise.resolve(); });
  expect(container.textContent).not.toContain('目标 Layer 的 Shader 编译失败');
});

test('confirms user-template deletion and leaves cancel side-effect free', async () => {
  const onDeleteTemplate = vi.fn();
  const { container } = renderLibrary({ onDeleteTemplate });
  act(() => container.querySelector<HTMLButtonElement>('[data-template-uuid="user-1"]')?.click());
  act(() => Array.from(container.querySelectorAll('button')).find((button) => button.textContent === '删除')?.click());

  const dialog = document.querySelector<HTMLElement>('[role="alertdialog"]')!;
  const backdrop = document.querySelector<HTMLElement>('[data-slot="alert-dialog-overlay"]')!;
  expect(dialog.textContent).toContain('A very long user template name');
  expect(Number(getComputedStyle(backdrop).zIndex)).toBe(Number(getComputedStyle(dialog).zIndex) - 1);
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
      <OverlayStackProvider>
        <SaveAsTemplateDialog
          open
          defaultName="Untitled template"
          onOpenChange={onOpenChange}
          onCreateTemplate={onCreateTemplate}
        />
      </OverlayStackProvider>,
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
