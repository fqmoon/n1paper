// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import '../style.css';
import { act, useState } from 'react';
import { page } from 'vitest/browser';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import shaderApiDocumentation from 'n1paper/shader-api.md?raw';

import { OverlayStackProvider } from '@/components/dialog/OverlayStack';
import { ShaderTemplateLibraryDialog } from '@/template-library';
import { ShaderEditorWindow } from './shader-editor-window';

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
    draft: '@fragment fn fragment_main() {}',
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

function expectContained(child: HTMLElement, parent: HTMLElement) {
  const childRect = child.getBoundingClientRect();
  const parentRect = parent.getBoundingClientRect();
  expect(childRect.width).toBeGreaterThan(0);
  expect(childRect.left).toBeGreaterThanOrEqual(parentRect.left - 1);
  expect(childRect.right).toBeLessThanOrEqual(parentRect.right + 1);
  expect(childRect.top).toBeGreaterThanOrEqual(parentRect.top - 1);
  expect(childRect.bottom).toBeLessThanOrEqual(parentRect.bottom + 1);
}

function expectInViewport(element: HTMLElement) {
  const rect = element.getBoundingClientRect();
  expect(rect.left).toBeGreaterThanOrEqual(-1);
  expect(rect.right).toBeLessThanOrEqual(window.innerWidth + 1);
  expect(rect.top).toBeGreaterThanOrEqual(-1);
  expect(rect.bottom).toBeLessThanOrEqual(window.innerHeight + 1);
}

function expectCenterHit(element: HTMLElement) {
  const rect = element.getBoundingClientRect();
  const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
  expect(hit === element || (hit !== null && element.contains(hit))).toBe(true);
}

async function with360pxViewport(run: () => Promise<void>) {
  const originalViewport = { width: window.innerWidth, height: window.innerHeight };
  try {
    await page.viewport(360, 800);
    await document.fonts.ready;
    await run();
  } finally {
    if (root) act(() => root?.unmount());
    root = undefined;
    document.body.replaceChildren();
    await page.viewport(originalViewport.width, originalViewport.height);
  }
}

test('is a modal editor with a backdrop, fixed target, draft, and apply controls', () => {
  const values = renderEditor();
  const modal = document.querySelector('[data-slot="shader-editor-modal"]')!;
  expect(modal.getAttribute('role')).toBe('dialog');
  expect(document.querySelector('[data-slot="shader-editor-backdrop"]')).not.toBeNull();
  expect(modal.textContent).toContain('paper-1');
  expect(modal.textContent).toContain('layer-1');
  expect(modal.textContent).not.toContain('模拟编译');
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

test('shows the Shader API documentation in a help panel', () => {
  renderEditor();
  const help = document.querySelector<HTMLElement>('[aria-label="Shader API 帮助"]')!;
  expect(help.hidden).toBe(true);

  const helpButton = document.querySelector<HTMLButtonElement>('button[aria-controls="shader-abi-help"]')!;
  act(() => helpButton.click());

  expect(help.hidden).toBe(false);
  expect(shaderApiDocumentation.trim()).not.toBe('');
  expect(help.querySelector('pre')?.textContent).toBe(shaderApiDocumentation);

  act(() => helpButton.click());
  expect(help.hidden).toBe(true);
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

test('routes Escape through the explicit close action without invalid-dismissal feedback', () => {
  const onRequestClose = vi.fn(() => true);
  renderEditor({ onRequestClose });

  act(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));

  expect(onRequestClose).toHaveBeenCalledOnce();
  expect(document.querySelector('[data-slot="shader-editor-modal"]')!.className).not.toContain('invalidDismissal');
});

test('cancels Escape when close is rejected and retains focus in the editor', () => {
  const onRequestClose = vi.fn(() => false);
  renderEditor({ onRequestClose });
  const textarea = document.querySelector<HTMLTextAreaElement>('[aria-label="WGSL 草稿"]')!;

  act(() => textarea.focus());
  expect(document.activeElement).toBe(textarea);
  act(() => textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));

  expect(onRequestClose).toHaveBeenCalledOnce();
  expect(document.querySelector('[data-slot="shader-editor-modal"]')).not.toBeNull();
  expect(document.activeElement).toBe(textarea);
});

function EditorAndTemplateLibrary() {
  const [libraryOpen, setLibraryOpen] = useState(false);

  return (
    <OverlayStackProvider>
      <ShaderEditorWindow
        target={{ paperId: 'paper-1', layerId: 'layer-1' }}
        draft="@fragment fn fragment_main() {}"
        dirty={false}
        onDraftChange={vi.fn()}
        onApply={vi.fn()}
        onRequestClose={vi.fn(() => true)}
        onOpenTemplateLibrary={() => setLibraryOpen(true)}
      />
      <ShaderTemplateLibraryDialog
        open={libraryOpen}
        onOpenChange={setLibraryOpen}
        templates={[{
          uuid: 'template-1',
          name: 'Template one',
          shaderSource: 'template source',
          shaderApiVersion: 3,
          source: 'system',
        }]}
        onApply={vi.fn()}
      />
    </OverlayStackProvider>
  );
}

test('stacks a library opened after the editor above it and keeps the editor usable after close', async () => {
  const container = document.createElement('div');
  document.body.append(container);
  act(() => {
    root = createRoot(container);
    root.render(<EditorAndTemplateLibrary />);
  });

  const editorTemplateTrigger = document.querySelector<HTMLButtonElement>('[data-slot="shader-template-library-trigger"]')!;
  act(() => {
    editorTemplateTrigger.focus();
    editorTemplateTrigger.click();
  });

  const editor = document.querySelector<HTMLElement>('[data-slot="shader-editor-modal"]')!;
  const library = document.querySelector<HTMLElement>('[role="dialog"][aria-label="模板库"]')!;
  expect(Number(getComputedStyle(library).zIndex)).toBeGreaterThan(Number(getComputedStyle(editor).zIndex));

  const templateCard = library.querySelector<HTMLButtonElement>('[data-template-uuid="template-1"]')!;
  const cardRect = templateCard.getBoundingClientRect();
  expect(document.elementFromPoint(cardRect.left + cardRect.width / 2, cardRect.top + cardRect.height / 2)?.closest('button')).toBe(templateCard);
  act(() => templateCard.click());
  expect(library.querySelector('[data-slot="shader-template-grid"]')).not.toBeNull();
  expect(document.querySelector('[role="menu"][aria-label="Template one 操作"]')).not.toBeNull();

  const closeButton = library.querySelector<HTMLButtonElement>('[aria-label="关闭模板库"]')!;
  const closeRect = closeButton.getBoundingClientRect();
  expect(document.elementFromPoint(closeRect.left + closeRect.width / 2, closeRect.top + closeRect.height / 2)?.closest('button')).toBe(closeButton);
  await act(async () => {
    closeButton.click();
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(document.querySelector('[role="dialog"][aria-label="模板库"]')).toBeNull();
  expect(document.activeElement).toBe(editorTemplateTrigger);
  const editorHelpButton = document.querySelector<HTMLButtonElement>('[data-slot="shader-editor-modal"] button[aria-controls="shader-abi-help"]')!;
  act(() => editorHelpButton.click());
  expect(editorHelpButton.getAttribute('aria-expanded')).toBe('true');
  expect(document.querySelector<HTMLElement>('[aria-label="Shader API 帮助"]')!.hidden).toBe(false);
  expect(document.querySelector('[data-slot="shader-editor-modal"]')).not.toBeNull();
});

test('opens the shared template library without creating a local template resource', () => {
  const onOpenTemplateLibrary = vi.fn();
  renderEditor({ onOpenTemplateLibrary });

  act(() => document.querySelector<HTMLButtonElement>('[data-slot="shader-template-library-trigger"]')!.click());

  expect(onOpenTemplateLibrary).toHaveBeenCalledOnce();
});

test('places the template library button before Save as Template in the footer', () => {
  renderEditor({ onOpenTemplateLibrary: vi.fn(), onSaveTemplate: vi.fn(), shaderApiVersion: 3 });

  const templateLibraryButton = document.querySelector<HTMLButtonElement>('[data-slot="shader-template-library-trigger"]')!;
  const saveTemplateButton = document.querySelector<HTMLButtonElement>('[data-slot="shader-save-template-trigger"]')!;
  expect(Array.from(templateLibraryButton.parentElement!.querySelectorAll('button'))).toEqual([
    templateLibraryButton,
    saveTemplateButton,
    expect.any(HTMLButtonElement),
  ]);
});

test('captures an independent draft and API-version snapshot when saving as a template', () => {
  const onSaveTemplate = vi.fn();
  renderEditor({ draft: 'template source', shaderApiVersion: 3, onSaveTemplate });

  act(() => document.querySelector<HTMLButtonElement>('[data-slot="shader-save-template-trigger"]')!.click());

  const snapshot = onSaveTemplate.mock.calls[0][0];
  expect(snapshot).toEqual({ shaderSource: 'template source', shaderApiVersion: 3 });
  expect(Object.isFrozen(snapshot)).toBe(true);

  const textarea = document.querySelector<HTMLTextAreaElement>('textarea')!;
  const valueSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
  act(() => {
    valueSetter?.call(textarea, 'changed while naming');
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
  });

  expect(snapshot).toEqual({ shaderSource: 'template source', shaderApiVersion: 3 });
});

test('applies the draft and remains open', async () => {
  const values = renderEditor({ draft: 'draft source' });
  await act(async () => {
    Array.from(document.querySelectorAll('button')).find((button) => button.textContent === '应用')!.click();
    await Promise.resolve();
  });
  expect(values.onApply).toHaveBeenCalledWith('draft source');
  expect(document.querySelector('[data-slot="shader-editor-modal"]')).not.toBeNull();
  expect(Array.from(document.querySelectorAll('button')).some((button) => button.textContent === '重置')).toBe(false);
});

test('waits for an asynchronous apply and prevents duplicate submissions', async () => {
  let resolveApply!: () => void;
  const onApply = vi.fn(() => new Promise<void>((resolve) => { resolveApply = resolve; }));
  renderEditor({ draft: 'draft source', dirty: true, onApply });
  const button = Array.from(document.querySelectorAll('button')).find((candidate) => candidate.textContent === '应用')!;

  await act(async () => {
    button.click();
    await Promise.resolve();
  });
  expect(onApply).toHaveBeenCalledOnce();
  expect(button.disabled).toBe(true);
  expect(button.textContent).toBe('应用中…');

  act(() => button.click());
  expect(onApply).toHaveBeenCalledOnce();

  await act(async () => {
    resolveApply();
    await Promise.resolve();
  });
  expect(button.disabled).toBe(false);
  expect(button.textContent).toBe('应用');
});

test('shows persisted fallback diagnostics without treating the applied source as a rejected operation', () => {
  renderEditor({
    draft: 'invalid source',
    usingFallbackPipeline: true,
    shaderCompilationDiagnostics: [
      { line: 12, column: 8, message: 'expected expression' },
      { line: 27, column: null, message: 'missing entry point' },
    ],
  });

  const warning = document.querySelector<HTMLElement>('[data-slot="shader-fallback-warning"]')!;
  expect(warning).not.toBeNull();
  expect(warning.textContent).toContain('已应用，但 Shader 编译失败');
  expect(warning.textContent).toContain('默认渲染');
  expect(warning.textContent).toContain('第 12 行，第 8 列：expected expression');
  expect(warning.textContent).toContain('第 27 行：missing entry point');
  expect(document.querySelector('[data-apply-state="fallback"]')?.textContent).toContain('已应用');
});

test('shows parameter warnings for an applied Shader independently of Fallback', () => {
  renderEditor({
    shaderParameterWarnings: [{ kind: 'warning', line: 4, message: 'Unknown shader parameter "n1_future"; declaration ignored.' }],
  });
  const warning = document.querySelector('[data-slot="shader-parameter-warnings"]');
  expect(warning?.textContent).toContain('第 4 行');
  expect(warning?.textContent).toContain('n1_future');
  expect(document.querySelector('[data-slot="shader-fallback-warning"]')).toBeNull();
  expect(document.querySelector('[data-apply-state="applied"]')).not.toBeNull();
});

test('keeps parameter warnings visible alongside compilation errors', () => {
  renderEditor({
    dirty: true,
    usingFallbackPipeline: true,
    shaderParameterWarnings: [{ kind: 'warning', line: 3, message: 'Unknown shader parameter "future"; declaration ignored.' }],
    shaderCompilationDiagnostics: [{ line: 7, column: 1, message: 'invalid WGSL' }],
  });
  expect(document.querySelector('[data-slot="shader-parameter-warnings"]')?.textContent).toContain('第 3 行');
  expect(document.querySelector('[data-slot="shader-fallback-warning"]')?.textContent).toContain('invalid WGSL');
});

test('keeps fallback context visible while its applied source is edited', () => {
  renderEditor({ draft: 'edited source', dirty: true, usingFallbackPipeline: true });

  expect(document.querySelector('[data-slot="shader-fallback-warning"]')).not.toBeNull();
  expect(document.querySelector('[data-apply-state="dirty"]')?.textContent).toContain('当前已应用版本正在使用默认渲染');
});

test('displays the actual asynchronous apply error and keeps the editor open', async () => {
  const onApply = vi.fn(async () => { throw new Error('WGSL 编译失败'); });
  renderEditor({ draft: 'invalid source', dirty: true, onApply });
  const button = Array.from(document.querySelectorAll('button')).find((candidate) => candidate.textContent === '应用')!;

  await act(async () => {
    button.click();
    await Promise.resolve();
  });

  const modal = document.querySelector('[data-slot="shader-editor-modal"]')!;
  const status = modal.querySelector('[role="alert"]')!;
  expect(onApply).toHaveBeenCalledOnce();
  expect(status.textContent).toContain('WGSL 编译失败');
  expect(status.getAttribute('data-apply-state')).toBe('error');
  expect(modal).not.toBeNull();
  expect(button.disabled).toBe(false);
});

test('keeps the editor frame, footer actions, and scrolling diagnostics within 360px', async () => {
  await with360pxViewport(async () => {
    renderEditor({
      shaderApiVersion: 3,
      dirty: true,
      usingFallbackPipeline: true,
      shaderCompilationDiagnostics: Array.from({ length: 8 }, (_, index) => ({
        line: index + 1,
        column: 4,
        message: `diagnostic ${index + 1}: expected expression near shader token ${'token-'.repeat(4)}`,
      })),
      onOpenTemplateLibrary: vi.fn(),
      onSaveTemplate: vi.fn(),
    });

    const modal = document.querySelector<HTMLElement>('[data-slot="shader-editor-modal"]')!;
    const header = modal.children[0] as HTMLElement;
    const headerInfo = header.firstElementChild as HTMLElement;
    const editorBody = modal.children[1] as HTMLElement;
    const footer = modal.children[2] as HTMLElement;
    const headerActions = header.lastElementChild as HTMLElement;
    const helpButton = header.querySelector<HTMLButtonElement>('button[aria-controls="shader-abi-help"]')!;
    const closeButton = header.querySelector<HTMLButtonElement>('[aria-label="关闭 Shader Editor"]')!;
    const textarea = modal.querySelector<HTMLTextAreaElement>('[aria-label="WGSL 草稿"]')!;
    const editorPane = textarea.parentElement as HTMLElement;
    const status = modal.querySelector<HTMLElement>('[data-apply-state]')!;
    const fallbackWarning = modal.querySelector<HTMLElement>('[data-slot="shader-fallback-warning"]')!;
    const diagnostics = fallbackWarning.querySelector<HTMLElement>('[aria-label="Shader 编译诊断"]')!;
    const libraryButton = modal.querySelector<HTMLButtonElement>('[data-slot="shader-template-library-trigger"]')!;
    const saveButton = modal.querySelector<HTMLButtonElement>('[data-slot="shader-save-template-trigger"]')!;
    const applyButton = Array.from(footer.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === '应用')!;

    expectInViewport(modal);
    expectContained(header, modal);
    expectContained(headerInfo, header);
    expectContained(headerInfo.firstElementChild as HTMLElement, headerInfo);
    expectContained(headerInfo.lastElementChild as HTMLElement, headerInfo);
    expectContained(headerActions, header);
    expectContained(helpButton, headerActions);
    expectContained(closeButton, headerActions);
    expectContained(editorBody, modal);
    expectContained(editorPane, editorBody);
    expectContained(textarea, editorPane);
    expectContained(status, editorPane);
    expectContained(fallbackWarning, editorPane);
    expectContained(footer, modal);
    for (const button of [helpButton, closeButton, libraryButton, saveButton, applyButton]) {
      expectContained(button, button === helpButton || button === closeButton ? headerActions : footer);
      expectCenterHit(button);
    }
    expect(getComputedStyle(fallbackWarning).overflowY).toBe('auto');
    expect(fallbackWarning.scrollHeight).toBeGreaterThan(fallbackWarning.clientHeight);
    const diagnosticsRect = diagnostics.getBoundingClientRect();
    const warningRect = fallbackWarning.getBoundingClientRect();
    expect(diagnosticsRect.left).toBeGreaterThanOrEqual(warningRect.left - 1);
    expect(diagnosticsRect.right).toBeLessThanOrEqual(warningRect.right + 1);

  });
});

test('keeps the help panel and its header/footer controls inside the 360px editor', async () => {
  await with360pxViewport(async () => {
    renderEditor({
      onOpenTemplateLibrary: vi.fn(),
      onSaveTemplate: vi.fn(),
      shaderApiVersion: 3,
    });
    const modal = document.querySelector<HTMLElement>('[data-slot="shader-editor-modal"]')!;
    const header = modal.children[0] as HTMLElement;
    const headerInfo = header.firstElementChild as HTMLElement;
    const editorBody = modal.children[1] as HTMLElement;
    const footer = modal.children[2] as HTMLElement;
    const helpButton = header.querySelector<HTMLButtonElement>('button[aria-controls="shader-abi-help"]')!;

    act(() => helpButton.click());

    const editorPane = modal.querySelector<HTMLTextAreaElement>('[aria-label="WGSL 草稿"]')!.parentElement as HTMLElement;
    const helpPanel = modal.querySelector<HTMLElement>('[aria-label="Shader API 帮助"]')!;
    const helpText = helpPanel.querySelector<HTMLElement>('pre')!;
    const closeButton = header.querySelector<HTMLButtonElement>('[aria-label="关闭 Shader Editor"]')!;
    const applyButton = Array.from(footer.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === '应用')!;

    expectInViewport(modal);
    expect(getComputedStyle(editorPane).display).toBe('none');
    expect(helpPanel.hidden).toBe(false);
    expectContained(helpPanel, editorBody);
    // The documentation is intentionally taller than its scrolling panel.
    const textRect = helpText.getBoundingClientRect();
    const panelRect = helpPanel.getBoundingClientRect();
    expect(textRect.width).toBeGreaterThan(0);
    expect(textRect.left).toBeGreaterThanOrEqual(panelRect.left);
    expect(textRect.right).toBeLessThanOrEqual(panelRect.right);
    expect(helpPanel.scrollWidth).toBeLessThanOrEqual(helpPanel.clientWidth + 1);
    expect(getComputedStyle(helpPanel).overflowY).toBe('auto');
    expectContained(header, modal);
    expectContained(headerInfo, header);
    expectContained(headerInfo.firstElementChild as HTMLElement, headerInfo);
    expectContained(headerInfo.lastElementChild as HTMLElement, headerInfo);
    expectContained(footer, modal);
    for (const button of [helpButton, closeButton, applyButton]) {
      expectCenterHit(button);
    }
  });
});

test('uses the header close button as the explicit close action', () => {
  const onRequestClose = vi.fn(() => false);
  renderEditor({ onRequestClose });

  act(() => document.querySelector<HTMLButtonElement>('[aria-label="关闭 Shader Editor"]')!.click());

  expect(onRequestClose).toHaveBeenCalledOnce();
  expect(document.querySelector('[data-slot="shader-editor-modal"]')).not.toBeNull();
});
