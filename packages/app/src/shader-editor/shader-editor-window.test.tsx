// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import '../style.css';
import { act, useState } from 'react';
import { page, userEvent } from 'vitest/browser';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import shaderApiDocumentation from 'n1paper/shader-api.md?raw';

import { OverlayStackProvider } from '@/components/overlay/OverlayStack';
import { ShaderTemplateLibraryDialog } from '@/template-library';
import { ShaderEditorWindow } from './shader-editor-window';
import { ShaderParamsPanel } from '@/shared/shader-parameters/shader-params-panel';
import { expectGutterTracksTextarea } from './text-line-geometry.helpers';

import { endTouch, settleFeedback, startTouch, expectInputHover, feedbackColors, hasMouseHover, tap } from '@/test-support/input-feedback.helpers';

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
    root.render(<OverlayStackProvider><ShaderEditorWindow {...values} /></OverlayStackProvider>);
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

/**
 * Integration check for the window layout: the gutter must match the textarea's
 * rendered content height and be translated by its current scroll offset.
 */
function expectLineNumbersAlignedWithCode(textarea: HTMLTextAreaElement) {
  const gutter = textarea.closest<HTMLElement>('[data-slot="text-editor"]')!
    .querySelector<HTMLElement>('[data-slot="text-editor-gutter"]')!;
  expectGutterTracksTextarea(textarea, gutter);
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

test('is a modal editor with a backdrop, draft, and apply controls', () => {
  const values = renderEditor();
  const modal = document.querySelector('[data-slot="shader-editor-modal"]')!;
  expect(modal.getAttribute('role')).toBe('dialog');
  expect(document.querySelector('[data-slot="shader-editor-backdrop"]')).not.toBeNull();
  expect(modal.textContent).not.toContain('paper-1');
  expect(modal.textContent).not.toContain('layer-1');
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

test.each([false, true])('keeps the footer status inline when apply fails: %s', async (fails) => {
  renderEditor({ onApply: fails ? vi.fn(async () => { throw new Error('apply failed'); }) : vi.fn() });
  if (fails) {
    act(() => Array.from(editorPane('actions').querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === '应用')!.click());
    await vi.waitFor(() => expect(document.querySelector('[data-apply-state="error"]')).not.toBeNull());
  }

  const status = document.querySelector<HTMLElement>('[data-apply-state]')!;
  const style = getComputedStyle(status);
  expect(status.getAttribute('data-tone')).toBe(fails ? 'error' : 'success');
  expect(status.getAttribute('role')).toBe(fails ? 'alert' : 'status');
  expect(style.padding).toBe('0px');
  expect(style.borderWidth).toBe('0px');
  expect(style.backgroundColor).toBe('rgba(0, 0, 0, 0)');
  expect(style.boxShadow).toBe('none');
  expect(style.fontWeight).toBe('400');
  expect(style.fontSize).toBe('12px');
});

test('links to the standalone Shader API Markdown file in a new tab', async () => {
  const values = renderEditor({ draft: '// shader line\n'.repeat(200) });
  const help = document.querySelector<HTMLAnchorElement>('a[aria-label="Shader API 帮助（在新标签页打开）"]')!;
  expect(help.textContent).toBe('');
  expect(help.title).toBe('Shader API 帮助（在新标签页打开）');
  expect(help.target).toBe('_blank');
  expect(help.relList.contains('noopener')).toBe(true);
  expect(help.relList.contains('noreferrer')).toBe(true);
  expect(help.hasAttribute('download')).toBe(false);
  expect(help.hasAttribute('aria-controls')).toBe(false);
  expect(help.hasAttribute('aria-expanded')).toBe(false);
  expect(document.querySelector('#shader-abi-help')).toBeNull();

  const helpUrl = new URL(help.href);
  expect(helpUrl.protocol).toMatch(/^https?:$/);
  expect(helpUrl.pathname.endsWith('.md')).toBe(true);
  const response = await fetch(help.href);
  expect(response.ok).toBe(true);
  expect(response.headers.get('content-type')?.split(';')[0]).toBe('text/markdown');
  expect(shaderApiDocumentation.trim()).not.toBe('');
  expect(await response.text()).toBe(shaderApiDocumentation);

  const textarea = document.querySelector<HTMLTextAreaElement>('[aria-label="WGSL 草稿"]')!;
  act(() => {
    textarea.focus();
    textarea.setSelectionRange(5, 12);
    textarea.scrollTop = 300;
  });
  const scrollTop = textarea.scrollTop;
  expect(scrollTop).toBeGreaterThan(0);
  // Keep the test in its runner; actual new-tab navigation is checked manually.
  help.addEventListener('click', (event) => event.preventDefault(), { once: true });
  act(() => help.click());
  expect(document.querySelector('[aria-label="WGSL 草稿"]')).toBe(textarea);
  expect(textarea.value).toBe(values.draft);
  expect(textarea.selectionStart).toBe(5);
  expect(textarea.selectionEnd).toBe(12);
  expect(textarea.scrollTop).toBe(scrollTop);
  expect(values.onDraftChange).not.toHaveBeenCalled();
  expect(values.onRequestClose).not.toHaveBeenCalled();
});

test('keeps the help document available after the editor is closed and reopened', async () => {
  renderEditor();
  const helpUrl = document.querySelector<HTMLAnchorElement>('a[target="_blank"]')!.href;
  act(() => root?.unmount());
  root = undefined;
  expect(await (await fetch(helpUrl)).text()).toBe(shaderApiDocumentation);

  renderEditor();
  expect(document.querySelector<HTMLAnchorElement>('a[target="_blank"]')!.href).toBe(helpUrl);
  expect(await (await fetch(helpUrl)).text()).toBe(shaderApiDocumentation);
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
  const editorHelpLink = editor.querySelector<HTMLAnchorElement>('a[aria-label="Shader API 帮助（在新标签页打开）"]')!;
  act(() => editorHelpLink.focus());
  expect(document.activeElement).toBe(editorHelpLink);
  expectCenterHit(editorHelpLink);
  expect(editor.querySelector<HTMLTextAreaElement>('[aria-label="WGSL 草稿"]')!.disabled).toBe(false);
  expect(document.querySelector('[data-slot="shader-editor-modal"]')).toBe(editor);
});

test('opens the shared template library without creating a local template resource', () => {
  const onOpenTemplateLibrary = vi.fn();
  renderEditor({ onOpenTemplateLibrary });

  act(() => document.querySelector<HTMLButtonElement>('[data-slot="shader-template-library-trigger"]')!.click());

  expect(onOpenTemplateLibrary).toHaveBeenCalledOnce();
});

test('keeps template actions on the left and Apply on the right on desktop', async () => {
  const previous = { width: window.innerWidth, height: window.innerHeight };
  try {
    await page.viewport(1280, 800);
    renderEditor({ onOpenTemplateLibrary: vi.fn(), onSaveTemplate: vi.fn(), shaderApiVersion: 3 });

    const templateLibraryButton = document.querySelector<HTMLButtonElement>('[data-slot="shader-template-library-trigger"]')!;
    const saveTemplateButton = document.querySelector<HTMLButtonElement>('[data-slot="shader-save-template-trigger"]')!;
    const actions = editorPane('actions');
    const buttons = Array.from(actions.querySelectorAll('button'));
    expect(buttons).toEqual([templateLibraryButton, saveTemplateButton, expect.any(HTMLButtonElement)]);
    expectFooterAlignment();
    expect(buttons[2].getBoundingClientRect().left - saveTemplateButton.getBoundingClientRect().right).toBeGreaterThan(300);
  } finally {
    if (root) act(() => root?.unmount());
    root = undefined;
    await page.viewport(previous.width, previous.height);
  }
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
    const header = editorPane('header');
    const title = header.querySelector<HTMLElement>('h2')!;
    const editorBody = editorPane('body');
    const footer = editorPane('footer');
    const headerActions = header.lastElementChild as HTMLElement;
    const helpLink = modal.querySelector<HTMLAnchorElement>('a[target="_blank"]')!;
    const closeButton = header.querySelector<HTMLButtonElement>('[aria-label="关闭 Shader Editor"]')!;
    const textarea = modal.querySelector<HTMLTextAreaElement>('[aria-label="WGSL 草稿"]')!;
    const textEditor = textarea.closest<HTMLElement>('[data-slot="text-editor"]')!;
    const editorField = textEditor.parentElement as HTMLElement;
    const codePane = editorField.parentElement as HTMLElement;
    const status = modal.querySelector<HTMLElement>('[data-apply-state]')!;
    const fallbackWarning = modal.querySelector<HTMLElement>('[data-slot="shader-fallback-warning"]')!;
    const diagnostics = fallbackWarning.querySelector<HTMLElement>('[aria-label="Shader 编译诊断"]')!;
    const libraryButton = modal.querySelector<HTMLButtonElement>('[data-slot="shader-template-library-trigger"]')!;
    const saveButton = modal.querySelector<HTMLButtonElement>('[data-slot="shader-save-template-trigger"]')!;
    const applyButton = Array.from(footer.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === '应用')!;

    expectInViewport(modal);
    expectContained(header, modal);
    expectContained(title, header);
    expectContained(headerActions, header);
    expectContained(closeButton, headerActions);
    expectContained(editorBody, modal);
    expectContained(codePane, editorBody);
    expectContained(editorField, codePane);
    expectContained(textEditor, editorField);
    expectContained(textarea, textEditor);
    expectContained(helpLink, editorField);
    expectCenterHit(helpLink);
    expectContained(status, footer);
    expectFooterAlignment();
    expectContained(fallbackWarning, codePane);
    expectContained(footer, modal);
    for (const button of [closeButton, libraryButton, saveButton, applyButton]) {
      expectContained(button, button === closeButton ? headerActions : footer);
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

function expectFixedHelpWhileScrolling() {
  renderEditor({ draft: Array.from({ length: 200 }, (_, index) => `// shader line ${index}`).join('\n') });
  const modal = document.querySelector<HTMLElement>('[data-slot="shader-editor-modal"]')!;
  const textarea = modal.querySelector<HTMLTextAreaElement>('[aria-label="WGSL 草稿"]')!;
  const editorField = textarea.closest<HTMLElement>('[data-slot="text-editor"]')!.parentElement as HTMLElement;
  const help = editorField.querySelector<HTMLAnchorElement>('a[target="_blank"]')!;
  const fieldRect = editorField.getBoundingClientRect();
  const helpRect = help.getBoundingClientRect();
  const textareaRect = textarea.getBoundingClientRect();

  expectInViewport(modal);
  expectContained(editorField, modal);
  expectContained(textarea, editorField);
  expectContained(help, editorField);
  expectCenterHit(help);
  expect(helpRect.width).toBeGreaterThanOrEqual(40);
  expect(helpRect.height).toBeGreaterThanOrEqual(40);
  expect(helpRect.top - fieldRect.top).toBeGreaterThanOrEqual(8);
  expect(helpRect.top - fieldRect.top).toBeLessThanOrEqual(10);
  expect(fieldRect.right - helpRect.right).toBeGreaterThanOrEqual(8);
  expect(fieldRect.right - helpRect.right).toBeLessThanOrEqual(10);
  expect(textareaRect.top - fieldRect.top).toBeLessThanOrEqual(1);
  expectContained(help, textarea);
  expect(textarea.scrollHeight).toBeGreaterThan(textarea.clientHeight);

  textarea.scrollTop = 300;
  expect(textarea.scrollTop).toBeGreaterThan(0);
  const scrolledHelpRect = help.getBoundingClientRect();
  expect(scrolledHelpRect.top).toBe(helpRect.top);
  expect(scrolledHelpRect.right).toBe(helpRect.right);
  expectCenterHit(help);
}

test('keeps the help link fixed over the scrolling code', () => {
  expectFixedHelpWhileScrolling();
});

test('keeps the help link fixed over the scrolling code within 360px', async () => {
  await with360pxViewport(async () => {
    expectFixedHelpWhileScrolling();
  });
});

test('uses the header close button as the explicit close action', () => {
  const onRequestClose = vi.fn(() => false);
  renderEditor({ onRequestClose });

  act(() => document.querySelector<HTMLButtonElement>('[aria-label="关闭 Shader Editor"]')!.click());

  expect(onRequestClose).toHaveBeenCalledOnce();
  expect(document.querySelector('[data-slot="shader-editor-modal"]')).not.toBeNull();
});

const layoutDefinitions = [
  { name: 'n1_param_tint', line: 1, type: 'color', control: 'color_picker', defaultValue: '#123456FF' },
  { name: 'n1_param_radius', line: 2, type: 'f32', control: 'number', defaultValue: 2, min: 0, max: 10 },
  ...Array.from({ length: 35 }, (_, index) => ({
    name: `n1_param_option_${index}`, line: index + 3, type: 'bool' as const,
    control: 'switch' as const, defaultValue: false,
  })),
] as const;
const layoutValues = Object.fromEntries(layoutDefinitions.map((definition) => [definition.name, definition.defaultValue]));
const renderLayoutParameters: NonNullable<React.ComponentProps<typeof ShaderEditorWindow>['renderParameters']> = ({ disabled, active }) => (
  <ShaderParamsPanel definitions={layoutDefinitions} values={layoutValues} getCurrentValue={(name) => layoutValues[name] ?? null} onChange={vi.fn()} disabled={disabled} parentOpen={active} />
);

function editorTab(name: string) {
  return [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((tab) => tab.textContent?.startsWith(name))!;
}

function editorPane(slot: string) {
  return document.querySelector<HTMLElement>(`[data-slot="shader-editor-${slot}"]`)!;
}

function expectFooterAlignment() {
  const actions = editorPane('actions');
  const status = document.querySelector<HTMLElement>('[data-apply-state]')!;
  const [library, save, apply] = [...actions.querySelectorAll<HTMLButtonElement>('button')];
  const actionsRect = actions.getBoundingClientRect();
  const libraryRect = library.getBoundingClientRect();
  const saveRect = save.getBoundingClientRect();
  const applyRect = apply.getBoundingClientRect();
  expect(libraryRect.left).toBeCloseTo(actionsRect.left, 0);
  expect(saveRect.left).toBeGreaterThan(libraryRect.right);
  expect(saveRect.left - libraryRect.right).toBeLessThanOrEqual(9);
  expect(applyRect.left).toBeGreaterThan(saveRect.right);
  expect(applyRect.right).toBeCloseTo(actionsRect.right, 0);
  expect(libraryRect.top).toBeCloseTo(applyRect.top, 0);
  expect(status.getBoundingClientRect().bottom).toBeLessThanOrEqual(actionsRect.top);
  for (const button of [library, save, apply]) expectCenterHit(button);
}

test('allows numeric, switch, and color interaction on the first wide Portal mount and after reopening', async () => {
  const previous = { width: window.innerWidth, height: window.innerHeight };
  const onChange = vi.fn();
  try {
    await page.viewport(1280, 800);
    for (let opening = 0; opening < 2; opening += 1) {
      let resolveApply!: () => void;
      renderEditor({ onApply: () => new Promise<void>((resolve) => { resolveApply = resolve; }), renderParameters: ({ disabled, active }) => (
        <ShaderParamsPanel definitions={layoutDefinitions} values={layoutValues} getCurrentValue={(name) => layoutValues[name] ?? null} onChange={onChange} disabled={disabled} parentOpen={active} />
      ) });
      expect(getComputedStyle(editorTab('参数').parentElement!).display).toBe('none');
      const number = document.querySelector<HTMLButtonElement>('[role="slider"][aria-label="radius"]')!;
      const toggle = document.querySelector<HTMLInputElement>('[role="switch"]')!;
      const color = document.querySelector<HTMLButtonElement>('[aria-label="编辑 tint"]')!;
      expect(number.disabled).toBe(false);
      expect(toggle.disabled).toBe(false);
      for (const control of [number, toggle, color]) expectCenterHit(control);
      act(() => number.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true })));
      expect(onChange).toHaveBeenCalledWith('n1_param_radius', 10);
      act(() => toggle.click());
      expect(onChange).toHaveBeenCalledWith('n1_param_option_0', true);
      act(() => color.click());
      await vi.waitFor(() => expect(document.querySelector('[data-slot="shader-color-popover"][data-open]')).not.toBeNull());
      const hex = document.querySelector<HTMLInputElement>('[aria-label="tint HEX"]')!;
      expect(hex.disabled).toBe(false);
      expectCenterHit(hex);
      const apply = [...editorPane('actions').querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent === '应用')!;
      act(() => apply.click());
      expect(number.disabled).toBe(true);
      expect(toggle.disabled).toBe(true);
      expect(document.querySelector('[data-slot="shader-color-popover"][data-open]')).toBeNull();
      await act(async () => { resolveApply(); });
      expect(number.disabled).toBe(false);
      expect(toggle.disabled).toBe(false);
      act(() => root?.unmount());
      root = undefined;
      onChange.mockClear();
    }
  } finally {
    if (root) act(() => root?.unmount());
    root = undefined;
    await page.viewport(previous.width, previous.height);
  }
});

test('switches mobile pages without losing code selection or either scroll position', async () => {
  await with360pxViewport(async () => {
    const values = renderEditor({ draft: '// shader line\n'.repeat(200), dirty: true, renderParameters: renderLayoutParameters });
    const textarea = document.querySelector<HTMLTextAreaElement>('textarea')!;
    const parameterViewport = editorPane('parameters-viewport');
    expect(getComputedStyle(editorPane('parameters-pane')).display).toBe('none');
    expect(editorPane('parameters-pane').querySelector<HTMLButtonElement>('[role="slider"]')!.disabled).toBe(true);
    expect(editorPane('parameters-pane').querySelector<HTMLInputElement>('[role="switch"]')!.disabled).toBe(true);
    act(() => {
      textarea.focus();
      textarea.setSelectionRange(5, 12);
      textarea.scrollTop = 300;
    });
    const codeScroll = textarea.scrollTop;
    act(() => editorTab('参数').click());
    expect(getComputedStyle(editorPane('code-pane')).display).toBe('none');
    expect(editorPane('parameters-pane').querySelector<HTMLButtonElement>('[role="slider"]')!.disabled).toBe(false);
    expect(editorPane('parameters-pane').querySelector<HTMLInputElement>('[role="switch"]')!.disabled).toBe(false);
    expectContained(parameterViewport, editorPane('parameters-pane'));
    expect(parameterViewport.scrollHeight).toBeGreaterThan(parameterViewport.clientHeight);
    parameterViewport.scrollTop = 200;
    const parameterScroll = parameterViewport.scrollTop;
    expect(editorPane('parameters-pane').textContent).toContain('已应用版本');
    expectInViewport(document.querySelector<HTMLElement>('[data-apply-state]')!);
    act(() => editorTab('代码').click());
    expect(document.querySelector('textarea')).toBe(textarea);
    expect(textarea.value).toBe(values.draft);
    expect(textarea.selectionStart).toBe(5);
    expect(textarea.selectionEnd).toBe(12);
    expect(textarea.scrollTop).toBe(codeScroll);
    // Restoring the hidden pane must re-align the gutter with the kept scroll position.
    await vi.waitFor(() => expectLineNumbersAlignedWithCode(textarea));
    act(() => editorTab('参数').click());
    expect(editorPane('parameters-viewport')).toBe(parameterViewport);
    expect(parameterViewport.scrollTop).toBe(parameterScroll);
    expect(values.onDraftChange).not.toHaveBeenCalled();
  });
});

test('shows both panes on wide screens and switches layout when the editor itself narrows', async () => {
  const previous = { width: window.innerWidth, height: window.innerHeight };
  try {
    await page.viewport(1280, 800);
    renderEditor({ renderParameters: renderLayoutParameters });
    const code = editorPane('code-pane');
    const parameters = editorPane('parameters-pane');
    expect(code.getBoundingClientRect().right).toBeLessThanOrEqual(parameters.getBoundingClientRect().left + 1);
    expect(parameters.getBoundingClientRect().width).toBeGreaterThanOrEqual(260);
    expect(parameters.getBoundingClientRect().width).toBeLessThanOrEqual(300);
    expectInViewport(parameters);
    const modal = document.querySelector<HTMLElement>('[data-slot="shader-editor-modal"]')!;
    // The modal border leaves its content just below the CSS breakpoint; integer
    // clientWidth rounding must not leave hidden parameter controls active.
    modal.style.width = 'calc(46rem + 1.6px)';
    await vi.waitFor(() => {
      expect(getComputedStyle(parameters).display).toBe('none');
      expect(parameters.querySelector<HTMLInputElement>('[role="switch"]')!.disabled).toBe(true);
    });
    modal.style.width = 'calc(46rem + 2.4px)';
    await vi.waitFor(() => {
      expect(getComputedStyle(parameters).display).not.toBe('none');
      expect(parameters.querySelector<HTMLInputElement>('[role="switch"]')!.disabled).toBe(false);
    });
    modal.style.width = '520px';
    await vi.waitFor(() => expect(getComputedStyle(parameters).display).toBe('none'));
    expect(getComputedStyle(editorTab('参数').parentElement!).display).not.toBe('none');
    act(() => editorTab('参数').click());
    expectContained(parameters, modal);
    expect(getComputedStyle(code).display).toBe('none');
    modal.style.width = '';
    await vi.waitFor(() => expect(getComputedStyle(code).display).not.toBe('none'));
    expectContained(parameters, modal);
  } finally {
    if (root) act(() => root?.unmount());
    root = undefined;
    document.body.replaceChildren();
    await page.viewport(previous.width, previous.height);
  }
});

test('keeps code and shared actions usable in a short mobile viewport', async () => {
  await with360pxViewport(async () => {
    await page.viewport(360, 400);
    renderEditor({
      dirty: true,
      usingFallbackPipeline: true,
      shaderParameterWarnings: [{ kind: 'warning', line: 1, message: 'unknown parameter' }],
      shaderCompilationDiagnostics: Array.from({ length: 8 }, (_, index) => ({ line: index + 1, column: 1, message: 'expected expression' })),
      onOpenTemplateLibrary: vi.fn(), onSaveTemplate: vi.fn(), shaderApiVersion: 3,
      renderParameters: renderLayoutParameters,
    });
    const modal = document.querySelector<HTMLElement>('[data-slot="shader-editor-modal"]')!;
    const textarea = modal.querySelector<HTMLTextAreaElement>('textarea')!;
    const help = modal.querySelector<HTMLAnchorElement>('a[target="_blank"]')!;
    expectContained(help, textarea.closest<HTMLElement>('[data-slot="text-editor"]')!.parentElement!);
    expect(textarea.getBoundingClientRect().height).toBeGreaterThanOrEqual(60);
    const apply = [...modal.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent === '应用')!;
    expectInViewport(apply);
    expectCenterHit(apply);
    expectFooterAlignment();
    act(() => editorTab('参数').click());
    expect(editorPane('parameters-viewport').getBoundingClientRect().height).toBeGreaterThanOrEqual(100);
    expect(editorPane('parameters-viewport').scrollHeight).toBeGreaterThan(editorPane('parameters-viewport').clientHeight);
    const toggle = editorPane('parameters-pane').querySelector<HTMLInputElement>('[role="switch"]')!;
    expect(toggle.disabled).toBe(false);
    expectInViewport(document.querySelector<HTMLElement>('[data-apply-state]')!);
    expectFooterAlignment();
    expectInViewport(apply);
  });
});

test('places the color popup above the editor and closes it when returning to mobile code', async () => {
  await with360pxViewport(async () => {
    renderEditor({ renderParameters: renderLayoutParameters });
    act(() => editorTab('参数').click());
    act(() => document.querySelector<HTMLButtonElement>('[aria-label="编辑 tint"]')!.click());
    const color = document.querySelector<HTMLElement>('[data-slot="shader-color-popover"][data-open]')!;
    const modal = document.querySelector<HTMLElement>('[data-slot="shader-editor-modal"]')!;
    expect(color).not.toBeNull();
    expect(Number(getComputedStyle(color.parentElement!).zIndex)).toBeGreaterThan(Number(getComputedStyle(modal).zIndex));
    const hex = color.querySelector<HTMLInputElement>('input')!;
    expectCenterHit(hex);
    act(() => editorTab('代码').click());
    await vi.waitFor(() => expect(document.querySelector('[data-slot="shader-color-popover"][data-open]')).toBeNull());
    expect(getComputedStyle(editorPane('code-pane')).display).not.toBe('none');
  });
});

test('输入能力：Editor Tab 使用公共反馈，触摸保留选中语义与键盘导航', async () => {
  renderEditor();
  const code = editorTab('代码');
  const parameters = editorTab('参数');
  await expectInputHover(code, false);
  await expectInputHover(parameters);
  await tap(parameters);
  expect(parameters.getAttribute('aria-selected')).toBe('true');
  expect(code.getAttribute('aria-selected')).toBe('false');
  // Move away before comparing: selected is a persistent semantic state on both input types.
  const selected = await expectInputHover(parameters, false);
  if (!hasMouseHover()) expect(feedbackColors(parameters)).toEqual(selected);
  parameters.focus();
  await act(async () => { await userEvent.keyboard('{ArrowLeft}'); });
  expect(document.activeElement).toBe(code);
  expect(code.getAttribute('aria-selected')).toBe('true');
  expect(code.matches(':focus-visible')).toBe(true);
});

test('按压反馈：Editor 已选 Tab 仍有按住反馈且取消不切换页面', async () => {
  renderEditor();
  const code = editorTab('代码');
  const parameters = editorTab('参数');
  for (const target of [code, parameters]) {
    await settleFeedback(target);
    const before = feedbackColors(target);
    await startTouch(target);
    try {
      expect(feedbackColors(target)).not.toEqual(before);
      expect(code.getAttribute('aria-selected')).toBe('true');
      expect(parameters.getAttribute('aria-selected')).toBe('false');
    } finally { await endTouch(true); }
    await settleFeedback(target);
    if (!hasMouseHover()) expect(feedbackColors(target)).toEqual(before);
  }
});
