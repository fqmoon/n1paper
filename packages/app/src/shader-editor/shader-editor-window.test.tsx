// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import '../style.css';
import { act, useState } from 'react';
import { cdp, page, userEvent } from 'vitest/browser';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import shaderApiDocumentation from 'n1paper/shader-api.zh.md?raw';
import { SHADER_API_VERSION, type ShaderDiagnostic } from 'n1paper';

import { initLocale, t } from '@/i18n/i18n';
import { OverlayStackProvider } from '@/components/overlay/OverlayStack';
import { SHADER_EDITOR_OPACITY_STORAGE_KEY } from '@/settings/app-settings';
import { ShaderTemplateLibraryDialog } from '@/template-library';
import { ShaderEditorWindow } from './shader-editor-window';
import { ShaderParamsPanel } from '@/shared/shader-parameters/shader-params-panel';
import { expectGutterTracksTextarea } from './text-line-geometry.helpers';
import { endTouch, startTouch } from '@/test-support/input-feedback.helpers';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;

afterEach(() => {
  if (root) act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
  try {
    window.localStorage.removeItem(SHADER_EDITOR_OPACITY_STORAGE_KEY);
  } catch {
    // The settings helper tolerates unavailable storage.
  }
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

// The words are longer than the Chinese ones they replace, and the footer holds
// the status line plus three actions. 360px is the narrowest phone width the app
// supports, so nothing may clip there: the row may wrap, but no label may be cut.
test('英文界面下页脚与页头在 360 宽下不裁切文字', async () => {
  await with360pxViewport(async () => {
    try {
      initLocale(null, ['en-US']);
      renderEditor({
        dirty: true,
        usingFallbackPipeline: true,
        onOpenTemplateLibrary: vi.fn(),
        onSaveTemplate: vi.fn(),
        shaderApiVersion: 3,
        renderParameters: ({ disabled }) => (
          <ShaderParamsPanel
            definitions={[{ name: 'a', type: 'f32', label: 'A', description: 'd', min: 0, max: 1, default: 0.5 } as never]}
            values={{ a: 0.5 }}
            onChange={vi.fn()}
            getCurrentValue={() => null}
            disabled={disabled}
          />
        ),
      });
      const footer = document.querySelector<HTMLElement>('[data-slot="shader-editor-footer"]')!;
      const actions = document.querySelector<HTMLElement>('[data-slot="shader-editor-actions"]')!;
      const header = document.querySelector<HTMLElement>('[data-slot="shader-editor-header"]')!;
      const modal = document.querySelector<HTMLElement>('[data-slot="shader-editor-modal"]')!;
      const body = document.querySelector<HTMLElement>('[data-slot="shader-editor-body"]')!;
      for (const element of [footer, actions, header]) {
        expect(element.scrollWidth).toBeLessThanOrEqual(element.clientWidth + 1);
      }
      const buttons = Array.from(actions.querySelectorAll<HTMLButtonElement>('button'));
      expect(buttons.map((button) => button.textContent)).toEqual(['Template Library', 'Save as Template', 'Apply']);
      for (const button of buttons) expect(button.scrollWidth).toBeLessThanOrEqual(button.clientWidth + 1);
      expectInViewport(modal);
      // The footer may wrap to two rows; the code pane still has to keep a usable height.
      expect(body.getBoundingClientRect().height).toBeGreaterThan(300);
    } finally {
      initLocale(null, ['zh-CN']);
    }
  });
});

test('英文界面下 Shader 编辑器各区域按英文取词', () => {
  try {
    // The language is a startup parameter: fixing it here is the same path a reload takes.
    initLocale(null, ['en-US']);
    renderEditor({
      dirty: true,
      usingFallbackPipeline: true,
      shaderApiVersion: 3,
      shaderParameterWarnings: [{ kind: 'warning', line: 3, code: 'custom-gpu-binding', message: 'Custom GPU bindings are not part of Shader API v21; compatibility is not guaranteed.' }],
      shaderCompilationDiagnostics: [{ line: null, column: null, message: 'validation failed' }],
      onOpenTemplateLibrary: vi.fn(),
      onSaveTemplate: vi.fn(),
    });

    const status = document.querySelector<HTMLElement>('[data-slot="shader-editor-footer"] [role="status"]')!;
    expect(status.textContent).toBe(t('shader.status.dirtyFallback'));
    const warnings = document.querySelector<HTMLElement>('[data-slot="shader-parameter-warnings"]')!;
    expect(warnings.textContent).toContain(t('shader.warnings.title'));
    expect(warnings.textContent).toContain(t('shader.warnings.line', 3, t('shader.warnings.customGpuBinding', SHADER_API_VERSION)));
    const fallback = document.querySelector<HTMLElement>('[data-slot="shader-fallback-warning"]')!;
    expect(fallback.textContent).toContain(t('shader.warnings.compile.title'));
    expect(fallback.textContent).toContain(t('shader.warnings.compile.body'));
    expect(fallback.textContent).toContain('Shader ABI runtime');
    const modal = document.querySelector<HTMLElement>('[data-slot="shader-editor-modal"]')!;
    expect(modal.getAttribute('aria-label')).toBe('Shader Editor');
    expect(modal.querySelector('[data-slot="dialog-title"]')?.textContent).toBe('Shader Editor');
    expect(document.querySelector(`[aria-label="${t('shader.window.close')}"]`)).not.toBeNull();
    expect(document.querySelector(`[aria-label="${t('shader.pane.code')}"]`)).not.toBeNull();
    expect(document.querySelector(`[aria-label="${t('shader.pane.parameters')}"]`)).not.toBeNull();
    expect(document.querySelector(`[aria-label="${t('shader.draft.label')}"]`)).not.toBeNull();
    expect(document.querySelector('[data-slot="shader-parameters-empty"]')!.textContent).toBe(t('param.empty'));
    const actions = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-slot="shader-editor-actions"] button'));
    expect(actions.map((button) => button.textContent)).toEqual([t('template.library.label'), t('shader.footer.saveTemplate'), t('shader.footer.apply')]);
  } finally {
    initLocale(null, ['zh-CN']);
  }
});

test('is a modal editor with a backdrop, draft, and apply controls', () => {
  const values = renderEditor();
  const modal = document.querySelector('[data-slot="shader-editor-modal"]')!;
  expect(modal.getAttribute('role')).toBe('dialog');
  expect(modal.getAttribute('aria-label')).toBe('Shader 编辑器');
  expect(modal.querySelector('[data-slot="dialog-title"]')?.textContent).toBe('Shader 编辑器');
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

function peekButton() {
  return document.querySelector<HTMLButtonElement>('[aria-label="按住查看画布"]')!;
}

async function waitForEditorFocus() {
  await vi.waitFor(() => expect(document.activeElement).toBe(document.querySelector('[aria-label="关闭 Shader 编辑器"]')));
}

function expectCanvasPeek() {
  const modal = editorPane('modal');
  expect(modal.hasAttribute('data-peeking')).toBe(true);
  expect(getComputedStyle(editorPane('surface')).opacity).toBe('0');
  expect(getComputedStyle(modal).boxShadow).toBe('none');
  expect(getComputedStyle(modal).borderTopColor).toBe('rgba(0, 0, 0, 0)');
  expect(getComputedStyle(editorPane('body')).opacity).toBe('1');
  expect(getComputedStyle(editorPane('footer')).opacity).toBe('1');
  expect(getComputedStyle(peekButton()).opacity).toBe('1');
  expectCenterHit(peekButton());
}

function expectPeekRestored() {
  expect(editorPane('modal').hasAttribute('data-peeking')).toBe(false);
  const opacity = Number(document.querySelector<HTMLInputElement>('#shader-editor-opacity input')!.value) / 100;
  expect(getComputedStyle(editorPane('surface')).opacity).toBe(String(opacity));
}

test('fades the complete editor down to its opacity floor without disabling it', async () => {
  renderEditor();
  await waitForEditorFocus();
  const input = document.querySelector<HTMLInputElement>('#shader-editor-opacity input')!;
  const surface = editorPane('surface');
  const textarea = document.querySelector<HTMLTextAreaElement>('textarea')!;
  expect(input.value).toBe('90');
  expect(getComputedStyle(surface).opacity).toBe('0.9');
  expect(surface.contains(textarea)).toBe(true);
  expect(surface.contains(editorPane('parameters-pane'))).toBe(true);
  expect(surface.contains(editorPane('footer'))).toBe(true);
  expect(surface.contains(input)).toBe(false);
  expect(surface.contains(peekButton())).toBe(false);
  act(() => input.focus());
  for (const [key, value] of [['Home', 50], ['End', 100], ['ArrowLeft', 99]] as const) {
    await act(async () => { await userEvent.keyboard(`{${key}}`); });
    expect(input.value).toBe(String(value));
    expect(input.getAttribute('aria-valuetext')).toBe(`${value}%`);
    expect(getComputedStyle(surface).opacity).toBe(String(value / 100));
    expect(surface.inert).toBe(false);
    expect(document.activeElement).toBe(input);
    expect(getComputedStyle(peekButton()).opacity).toBe('1');
    expectCenterHit(document.querySelector<HTMLElement>('[data-slot="slider-thumb"]')!);
    expectCenterHit(peekButton());
  }
  await act(async () => { await userEvent.click(document.querySelector('[data-slot="slider-control"]')!); });
  expect(input.value).toBe('75');
  expect(getComputedStyle(surface).opacity).toBe('0.75');
});

test('holds a canvas peek through pointer movement and restores the exact editing context on release', async () => {
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%';
  const canvasInput = vi.fn();
  canvas.addEventListener('pointerdown', canvasInput);
  document.body.append(canvas);
  const values = renderEditor({ draft: '// shader line\n'.repeat(200), dirty: true });
  await waitForEditorFocus();
  const textarea = document.querySelector<HTMLTextAreaElement>('textarea')!;
  const slider = document.querySelector<HTMLInputElement>('#shader-editor-opacity input')!;
  act(() => slider.focus());
  await act(async () => { await userEvent.keyboard('{Home}{ArrowRight}'); });
  const previousOpacity = getComputedStyle(editorPane('surface')).opacity;
  act(() => {
    textarea.focus();
    textarea.setSelectionRange(5, 12);
    textarea.scrollTop = 300;
  });
  const previousScroll = textarea.scrollTop;
  const rect = peekButton().getBoundingClientRect();
  await act(async () => {
    await cdp().send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
    await cdp().send('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', buttons: 1, clickCount: 1, x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
  });
  try {
    await vi.waitFor(expectCanvasPeek);
    await act(async () => {
      await cdp().send('Input.dispatchMouseEvent', { type: 'mouseMoved', button: 'left', buttons: 1, x: 2, y: 2 });
    });
    expectCanvasPeek();
    // The hold moves focus onto the preview button before the surface becomes inert.
    expect(document.activeElement).toBe(peekButton());
  } finally {
    await act(async () => {
      await cdp().send('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', buttons: 0, clickCount: 1, x: 2, y: 2 });
    });
  }
  await vi.waitFor(expectPeekRestored);
  expect(getComputedStyle(editorPane('surface')).opacity).toBe(previousOpacity);
  expect(document.querySelector('textarea')).toBe(textarea);
  expect(document.activeElement).toBe(peekButton());
  expect(textarea.selectionStart).toBe(5);
  expect(textarea.selectionEnd).toBe(12);
  expect(textarea.scrollTop).toBe(previousScroll);
  expect(canvasInput).not.toHaveBeenCalled();
  expect(values.onApply).not.toHaveBeenCalled();
  expect(values.onDraftChange).not.toHaveBeenCalled();
  expect(values.onRequestClose).not.toHaveBeenCalled();
});

test('reveals controls before Tab navigation during a pointer hold', async () => {
  renderEditor();
  await waitForEditorFocus();
  act(() => document.querySelector<HTMLTextAreaElement>('textarea')!.focus());
  const rect = peekButton().getBoundingClientRect();
  const point = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  await act(async () => {
    await cdp().send('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', buttons: 1, clickCount: 1, ...point });
  });
  try {
    await vi.waitFor(expectCanvasPeek);
    await act(async () => { await userEvent.keyboard('{Tab}'); });
    expectPeekRestored();
    expect(document.activeElement).not.toBe(document.body);
  } finally {
    await act(async () => {
      await cdp().send('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', buttons: 0, clickCount: 1, ...point });
    });
  }
});

test.each(['Space', 'Enter'])('supports a keyboard hold and restores on keyup or window blur: %s', async (key) => {
  renderEditor();
  await waitForEditorFocus();
  act(() => peekButton().focus());
  await act(async () => { await userEvent.keyboard(`[${key}>]`); });
  try {
    expectCanvasPeek();
  } finally {
    await act(async () => { await userEvent.keyboard(`[/${key}]`); });
  }
  expectPeekRestored();
  await act(async () => { await userEvent.keyboard(`[${key}>]`); });
  try {
    expectCanvasPeek();
    act(() => window.dispatchEvent(new Event('blur')));
    expectPeekRestored();
  } finally {
    await act(async () => { await userEvent.keyboard(`[/${key}]`); });
  }
});

test('restores a held preview when the document becomes hidden', async () => {
  renderEditor();
  await waitForEditorFocus();
  act(() => peekButton().focus());
  await act(async () => { await userEvent.keyboard('[Space>]'); });
  try {
    expectCanvasPeek();
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    expectPeekRestored();
  } finally {
    vi.restoreAllMocks();
    await act(async () => { await userEvent.keyboard('[/Space]'); });
  }
});

test.each([false, true])('restores a touch hold after release or cancellation within 360px: %s', async (cancel) => {
  await with360pxViewport(async () => {
    renderEditor();
    await waitForEditorFocus();
    for (const element of [peekButton(), document.querySelector<HTMLElement>('#shader-editor-opacity')!]) {
      expectContained(element, editorPane('header'));
      expectCenterHit(element.matches('button') ? element : element.querySelector<HTMLElement>('[data-slot="slider-thumb"]')!);
    }
    await startTouch(peekButton());
    try {
      await vi.waitFor(expectCanvasPeek);
    } finally {
      await endTouch(cancel);
    }
    await vi.waitFor(expectPeekRestored);
    expect(document.querySelector<HTMLInputElement>('#shader-editor-opacity input')!.value).toBe('90');
  });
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

test('links to the Shader API document written in the interface language', async () => {
  renderEditor();
  const chineseHref = document.querySelector<HTMLAnchorElement>('a[target="_blank"]')!.href;
  expect(new URL(chineseHref).pathname).toContain('shader-api.zh');
  act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();

  try {
    // The language is a startup parameter: fixing it here is the same path a reload takes.
    initLocale(null, ['en-US']);
    renderEditor();
    const help = document.querySelector<HTMLAnchorElement>('a[target="_blank"]')!;
    expect(help.getAttribute('aria-label')).toBe(t('shader.help.link'));
    expect(help.title).toBe(t('shader.help.link'));
    const englishHref = help.href;
    expect(englishHref).not.toBe(chineseHref);
    // Dev serves the package file directly; a build appends a content hash.
    expect(new URL(englishHref).pathname).toMatch(/\/shader-api(?:-[^/]*)?\.md$/);
    const response = await fetch(englishHref);
    expect(response.ok).toBe(true);
    expect(response.headers.get('content-type')?.split(';')[0]).toBe('text/markdown');
    // Same document, other language: the English copy is not the Chinese one.
    expect(await response.text()).not.toBe(shaderApiDocumentation);
  } finally {
    initLocale(null, ['zh-CN']);
  }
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
  expect(warning.classList.contains('ui-notice--inline')).toBe(true);
  expect(getComputedStyle(warning).boxShadow).toBe('none');
  expect(document.querySelector('[data-apply-state="fallback"]')?.textContent).toContain('已应用');
});

test('shows parameter warnings for an applied Shader independently of Fallback', () => {
  renderEditor({
    shaderParameterWarnings: [{ kind: 'warning', line: 4, code: 'custom-gpu-binding', message: 'Custom GPU bindings are not part of Shader API v21; compatibility is not guaranteed.' }],
  });
  const warning = document.querySelector('[data-slot="shader-parameter-warnings"]');
  expect(warning?.textContent).toContain('第 4 行');
  expect(warning?.textContent).toContain(t('shader.warnings.customGpuBinding', SHADER_API_VERSION));
  expect(warning?.classList.contains('ui-notice--inline')).toBe(true);
  expect(getComputedStyle(warning as HTMLElement).boxShadow).toBe('none');
  expect(document.querySelector('[data-slot="shader-fallback-warning"]')).toBeNull();
  expect(document.querySelector('[data-apply-state="applied"]')).not.toBeNull();
});

test('本地化 ABI 警告并在未知 code 时回落 message', () => {
  try {
    initLocale(null, ['zh-CN']);
    const unknown = { kind: 'warning', line: 9, code: 'future-warning', message: 'future warning text' } as unknown as ShaderDiagnostic;
    renderEditor({
      shaderParameterWarnings: [
        { kind: 'warning', line: 7, code: 'custom-gpu-binding', message: 'fallback binding message' },
        unknown,
      ],
    });
    const warning = document.querySelector<HTMLElement>('[data-slot="shader-parameter-warnings"]')!;
    expect(warning.textContent).toContain('已应用的 Shader 有警告');
    expect(warning.textContent).toContain(`第 7 行：自定义 GPU binding 不属于 Shader API v${SHADER_API_VERSION}，不保证兼容性。`);
    expect(warning.textContent).toContain('第 9 行：future warning text');
  } finally {
    initLocale(null, ['zh-CN']);
  }
});

test('英文界面下相关 ABI 警告按代码显示英文', () => {
  try {
    initLocale(null, ['en-US']);
    renderEditor({
      shaderParameterWarnings: [
        { kind: 'warning', line: 7, code: 'custom-gpu-binding', message: 'fallback binding message' },
      ],
    });
    const warning = document.querySelector<HTMLElement>('[data-slot="shader-parameter-warnings"]')!;
    expect(warning.getAttribute('aria-label')).toBe('Shader warnings');
    expect(warning.textContent).toContain('The applied Shader has warnings');
    expect(warning.textContent).toContain(`Line 7: Custom GPU bindings are not part of Shader API v${SHADER_API_VERSION}; compatibility is not guaranteed.`);
  } finally {
    initLocale(null, ['zh-CN']);
  }
});

test('英文界面下未知警告 code 也回落英文 message', () => {
  try {
    initLocale(null, ['en-US']);
    const unknown = { kind: 'warning', line: 9, code: 'future-warning', message: 'future warning text' } as unknown as ShaderDiagnostic;
    renderEditor({ shaderParameterWarnings: [unknown] });
    const warning = document.querySelector<HTMLElement>('[data-slot="shader-parameter-warnings"]')!;
    expect(warning.textContent).toContain('Line 9: future warning text');
  } finally {
    initLocale(null, ['zh-CN']);
  }
});

test('keeps parameter warnings visible alongside compilation errors', () => {
  renderEditor({
    dirty: true,
    usingFallbackPipeline: true,
    shaderParameterWarnings: [{ kind: 'warning', line: 3, code: 'custom-gpu-binding', message: 'Custom GPU bindings are not part of Shader API v21; compatibility is not guaranteed.' }],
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
    const closeButton = header.querySelector<HTMLButtonElement>('[aria-label="关闭 Shader 编辑器"]')!;
    const opacityControl = modal.querySelector<HTMLElement>('[data-slot="shader-editor-opacity-control"]')!;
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
    if (getComputedStyle(headerActions).display !== 'contents') expectContained(headerActions, header);
    expectContained(closeButton, header);
    // The opacity control keeps the title row at narrow widths instead of taking a second row.
    const headerRect = header.getBoundingClientRect();
    const controlRect = opacityControl.getBoundingClientRect();
    expect(headerRect.height).toBeLessThan(48);
    expect(controlRect.top).toBeGreaterThanOrEqual(headerRect.top - 1);
    expect(controlRect.bottom).toBeLessThanOrEqual(headerRect.bottom + 1);
    expect(controlRect.left).toBeGreaterThanOrEqual(title.getBoundingClientRect().right - 1);
    expectCenterHit(peekButton());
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
      expectContained(button, button === closeButton ? header : footer);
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

  act(() => document.querySelector<HTMLButtonElement>('[aria-label="关闭 Shader 编辑器"]')!.click());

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
      expect(document.querySelector('[role="tablist"]')).toBeNull();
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

test('stacks mobile panes with independent scrolling and keeps code selection while adjusting parameters', async () => {
  await with360pxViewport(async () => {
    const onChange = vi.fn();
    const values = renderEditor({ draft: '// shader line\n'.repeat(200), renderParameters: ({ disabled, active }) => (
      <ShaderParamsPanel definitions={layoutDefinitions} values={layoutValues} getCurrentValue={(name) => layoutValues[name] ?? null} onChange={onChange} disabled={disabled} parentOpen={active} />
    ) });
    const textarea = document.querySelector<HTMLTextAreaElement>('textarea')!;
    const code = editorPane('code-pane');
    const parameters = editorPane('parameters-pane');
    const parameterViewport = editorPane('parameters-viewport');
    const panes = parameters.parentElement!;
    expect(document.querySelector('[role="tablist"]')).toBeNull();
    expect(code.getBoundingClientRect().bottom).toBeLessThanOrEqual(parameters.getBoundingClientRect().top);
    const availableHeight = panes.clientHeight - parseFloat(getComputedStyle(panes).paddingTop) - parseFloat(getComputedStyle(panes).paddingBottom);
    expect(parameters.getBoundingClientRect().height).toBeLessThanOrEqual(availableHeight * 0.35 + 1);
    expectContained(code, panes);
    expectContained(parameters, panes);
    const number = parameters.querySelector<HTMLButtonElement>('[role="slider"]')!;
    const toggle = parameters.querySelector<HTMLInputElement>('[role="switch"]')!;
    expect(number.disabled).toBe(false);
    expect(toggle.disabled).toBe(false);
    expectCenterHit(number);
    expectCenterHit(toggle);
    act(() => {
      textarea.focus();
      textarea.setSelectionRange(5, 12);
      textarea.scrollTop = 300;
    });
    const codeScroll = textarea.scrollTop;
    expect(codeScroll).toBeGreaterThan(0);
    act(() => number.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true })));
    expect(onChange).toHaveBeenCalledWith('n1_param_radius', 10);
    act(() => toggle.click());
    expect(onChange).toHaveBeenCalledWith('n1_param_option_0', true);
    expectContained(parameterViewport, parameters);
    expect(parameterViewport.scrollHeight).toBeGreaterThan(parameterViewport.clientHeight);
    // A trusted click also focuses the browser's runner iframe before sending keys.
    await act(async () => { await page.getByRole('region', { name: '参数', exact: true }).click({ position: { x: 8, y: 8 } }); });
    expect(document.activeElement).toBe(parameterViewport);
    await act(async () => { await userEvent.keyboard('{ArrowDown}'); });
    await vi.waitFor(() => expect(parameterViewport.scrollTop).toBeGreaterThan(0));
    parameterViewport.scrollTop = 200;
    const parameterScroll = parameterViewport.scrollTop;
    expect(parameterScroll).toBeGreaterThan(0);
    expect(textarea.value).toBe(values.draft);
    expect(textarea.selectionStart).toBe(5);
    expect(textarea.selectionEnd).toBe(12);
    expect(textarea.scrollTop).toBe(codeScroll);
    await vi.waitFor(() => expectLineNumbersAlignedWithCode(textarea));
    textarea.scrollTop += 50;
    expect(parameterViewport.scrollTop).toBe(parameterScroll);
    expectInViewport(document.querySelector<HTMLElement>('[data-apply-state]')!);
    expect(values.onDraftChange).not.toHaveBeenCalled();
  });
});

test('uses a compact wide parameter pane and stacks both panes when the editor itself narrows', async () => {
  const previous = { width: window.innerWidth, height: window.innerHeight };
  try {
    await page.viewport(1280, 800);
    renderEditor({ renderParameters: renderLayoutParameters });
    const code = editorPane('code-pane');
    const parameters = editorPane('parameters-pane');
    const number = parameters.querySelector<HTMLButtonElement>('[role="slider"]')!;
    const toggle = parameters.querySelector<HTMLInputElement>('[role="switch"]')!;
    expect(code.getBoundingClientRect().right).toBeLessThanOrEqual(parameters.getBoundingClientRect().left + 1);
    expect(parameters.getBoundingClientRect().width).toBeCloseTo(220, 0);
    expectInViewport(parameters);
    const modal = document.querySelector<HTMLElement>('[data-slot="shader-editor-modal"]')!;
    // Check both sides of the container breakpoint, including fractional widths.
    for (const width of ['calc(46rem + 1.6px)', '520px', 'calc(46rem + 2.4px)', '']) {
      modal.style.width = width;
      const stacked = width === '520px' || width === 'calc(46rem + 1.6px)';
      await vi.waitFor(() => {
        if (stacked) expect(code.getBoundingClientRect().bottom).toBeLessThanOrEqual(parameters.getBoundingClientRect().top);
        else expect(code.getBoundingClientRect().right).toBeLessThanOrEqual(parameters.getBoundingClientRect().left);
        expect(number.disabled).toBe(false);
        expect(toggle.disabled).toBe(false);
        expectContained(code, modal);
        expectContained(parameters, modal);
        expectCenterHit(number);
        expectCenterHit(toggle);
      });
    }
    expect(document.querySelector('[role="tablist"]')).toBeNull();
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
      shaderParameterWarnings: [{ kind: 'warning', line: 1, code: 'custom-gpu-binding', message: 'Custom GPU bindings are not part of Shader API v21; compatibility is not guaranteed.' }],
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
    expect(editorPane('parameters-viewport').getBoundingClientRect().height).toBeGreaterThan(0);
    expect(editorPane('parameters-viewport').scrollHeight).toBeGreaterThan(editorPane('parameters-viewport').clientHeight);
    const toggle = editorPane('parameters-pane').querySelector<HTMLInputElement>('[role="switch"]')!;
    expect(toggle.disabled).toBe(false);
    expectInViewport(document.querySelector<HTMLElement>('[data-apply-state]')!);
    expectFooterAlignment();
    expectInViewport(apply);
  });
});

test('keeps the color popup above the editor while mobile code remains accessible', async () => {
  await with360pxViewport(async () => {
    renderEditor({ renderParameters: renderLayoutParameters });
    act(() => document.querySelector<HTMLButtonElement>('[aria-label="编辑 tint"]')!.click());
    const color = document.querySelector<HTMLElement>('[data-slot="shader-color-popover"][data-open]')!;
    const modal = document.querySelector<HTMLElement>('[data-slot="shader-editor-modal"]')!;
    expect(color).not.toBeNull();
    expect(Number(getComputedStyle(color.parentElement!).zIndex)).toBeGreaterThan(Number(getComputedStyle(modal).zIndex));
    const hex = color.querySelector<HTMLInputElement>('input')!;
    expectCenterHit(hex);
    await act(async () => { await page.getByRole('textbox', { name: 'WGSL 草稿' }).click({ position: { x: 8, y: 8 } }); });
    await vi.waitFor(() => expect(document.querySelector('[data-slot="shader-color-popover"][data-open]')).toBeNull());
    expect(getComputedStyle(editorPane('code-pane')).display).not.toBe('none');
    expect(getComputedStyle(editorPane('parameters-pane')).display).not.toBe('none');
  });
});

test('lets a small parameter panel use only its content height on mobile', async () => {
  await with360pxViewport(async () => {
    renderEditor();
    const parameters = editorPane('parameters-pane');
    const emptyHeight = parameters.getBoundingClientRect().height;
    const code = editorPane('code-pane');
    expect(emptyHeight).toBeGreaterThan(0);
    expect(emptyHeight).toBeLessThan(80);
    expect(code.getBoundingClientRect().height).toBeGreaterThan(parameters.parentElement!.clientHeight * 0.65);
    expectContained(parameters, editorPane('body'));
  });
});
