// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import '../style.css';
import { act } from 'react';
import { page } from 'vitest/browser';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { scanShaderParameters, selectLocalizedText, type PaperEvent } from 'n1paper';

import { OverlayStackProvider } from '@/components/overlay/OverlayStack';
import { initLocale, t } from '@/i18n/i18n';
import { EXPERIMENTAL_SHADER_TEMPLATES, SYSTEM_SHADER_TEMPLATES } from '@/templates/system-shader-templates';
import libraryCssSource from './template-library.module.css?raw';
import { SaveAsTemplateDialog, ShaderTemplateLibrary, ShaderTemplateLibraryDialog } from './template-library';
import type { ShaderTemplate } from './types';
import type { TemplatePreviewController } from './preview-controller';
import {
  COLLAPSED_GROUPS_STORAGE_KEY,
  PREVIEW_TIER_STORAGE_KEY,
  SCROLL_ANCHOR_STORAGE_KEY,
} from './library-preferences';
import { PREVIEW_TIERS, PREVIEW_TIER_SIZES } from './preview-tiers';

import { expectInputHover, feedbackColors, hasMouseHover, tap } from '@/test-support/input-feedback.helpers';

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
  vi.unstubAllGlobals();
  // Template-library view preferences persist per App; keep cases isolated.
  window.localStorage.removeItem(COLLAPSED_GROUPS_STORAGE_KEY);
  window.localStorage.removeItem(SCROLL_ANCHOR_STORAGE_KEY);
  window.localStorage.removeItem(PREVIEW_TIER_STORAGE_KEY);
});

function groupToggleLabels() {
  return Array.from(document.querySelectorAll<HTMLElement>('[data-group-id] > [aria-expanded]'), (toggle) => toggle.textContent);
}

function groupToggle(label: string) {
  const toggle = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-group-id] > [aria-expanded]'))
    .find((candidate) => candidate.textContent === label);
  if (!toggle) throw new Error(`No group named ${label}`);
  return toggle;
}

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

function menuItem(label: string) {
  return Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find((item) => item.textContent === label)!;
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

test('renders the library page through a viewport Portal', () => {
  const container = document.createElement('div');
  document.body.append(container);
  const onOpenChange = vi.fn();
  act(() => {
    root = createRoot(container);
    root.render(<OverlayStackProvider><ShaderTemplateLibraryDialog open onOpenChange={onOpenChange} templates={templates} onApply={vi.fn()} /></OverlayStackProvider>);
  });

  expect(container.querySelector('[data-slot="shader-template-library"]')).toBeNull();
  expect(document.querySelector('[role="dialog"][aria-label="模板库"]')).not.toBeNull();
  expect(document.querySelector('[data-slot="shader-template-library"]')).not.toBeNull();
  expect(Array.from(document.querySelectorAll('h1, h2')).map((heading) => heading.textContent)).toEqual(['模板库']);
  expect(groupToggleLabels()).toEqual(['我的模板', '系统预置']);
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
  act(() => menuItem('删除').click());

  const libraryPopup = document.querySelector<HTMLElement>('[role="dialog"][aria-label="模板库"]')!;
  const confirmation = document.querySelector<HTMLElement>('[role="alertdialog"]')!;
  expect(Number(getComputedStyle(confirmation).zIndex)).toBeGreaterThan(Number(getComputedStyle(libraryPopup).zIndex));

  const confirmButton = Array.from(confirmation.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === '确认')!;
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

for (const action of ['重命名', '删除']) {
  test(`${action} 子弹窗遮罩阻挡模板库点击，关闭后恢复交互`, async () => {
    const onOpenChange = vi.fn();
    const onApply = vi.fn();
    const onRenameTemplate = vi.fn();
    const onDeleteTemplate = vi.fn();
    const container = document.createElement('div');
    document.body.append(container);
    act(() => {
      root = createRoot(container);
      root.render(
        <OverlayStackProvider>
          <ShaderTemplateLibraryDialog open onOpenChange={onOpenChange} templates={templates} onApply={onApply} onRenameTemplate={onRenameTemplate} onDeleteTemplate={onDeleteTemplate} />
        </OverlayStackProvider>,
      );
    });

    const library = document.querySelector<HTMLElement>('[role="dialog"][aria-label="模板库"]')!;
    const userCard = library.querySelector<HTMLButtonElement>('[data-template-uuid="user-1"]')!;
    const systemCard = library.querySelector<HTMLButtonElement>('[data-template-uuid="system-1"]')!;
    const closeLibrary = library.querySelector<HTMLButtonElement>('[aria-label="关闭模板库"]')!;
    act(() => userCard.click());
    act(() => menuItem(action).click());

    const child = document.querySelector<HTMLElement>(action === '重命名' ? '[role="dialog"][aria-label="重命名模板"]' : '[role="alertdialog"]')!;
    const backdrop = Array.from(child.parentElement!.querySelectorAll<HTMLElement>('[role="presentation"]'))
      .find((element) => element.style.zIndex !== '')!;
    expect(backdrop).toBeDefined();
    expect(Number(getComputedStyle(backdrop).zIndex)).toBeGreaterThan(Number(getComputedStyle(library).zIndex));
    expect(Number(getComputedStyle(child).zIndex)).toBe(Number(getComputedStyle(backdrop).zIndex) + 1);

    // Hit testing must cover the parent's controls, not just the child's buttons.
    for (const control of [userCard, systemCard, closeLibrary]) {
      const rect = control.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      expect(hit === backdrop || (hit !== null && child.contains(hit))).toBe(true);
    }
    const closeRect = closeLibrary.getBoundingClientRect();
    expect(document.elementFromPoint(closeRect.left + closeRect.width / 2, closeRect.top + closeRect.height / 2)).toBe(backdrop);
    const backdropRect = backdrop.getBoundingClientRect();
    await act(async () => {
      await page.elementLocator(backdrop).click({ position: {
        x: closeRect.left + closeRect.width / 2 - backdropRect.left,
        y: closeRect.top + closeRect.height / 2 - backdropRect.top,
      } });
    });
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(onApply).not.toHaveBeenCalled();
    expect(onRenameTemplate).not.toHaveBeenCalled();
    expect(onDeleteTemplate).not.toHaveBeenCalled();
    expect(document.querySelector('[role="menu"]')).toBeNull();

    if (action === '删除') {
      // Confirmation dialogs keep their existing refusal to dismiss outside.
      expect(child.isConnected).toBe(true);
      const cancel = Array.from(child.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === '取消')!;
      await act(async () => { await page.elementLocator(cancel).click(); });
    }
    await vi.waitFor(() => expect(child.isConnected).toBe(false));
    await vi.waitFor(() => expect(document.activeElement).toBe(userCard));
    expectCenterHit(userCard);
    expectCenterHit(closeLibrary);
    await act(async () => { await page.elementLocator(userCard).click(); });
    expect(document.querySelector('[role="menu"]')).not.toBeNull();
  });
}

for (const close of ['取消', 'Escape', '保存']) {
  test(`重命名弹窗淡入，${close} 后淡出且保持层级，结束后恢复卡片焦点`, async () => {
    const onRenameTemplate = vi.fn();
    const container = document.createElement('div');
    document.body.append(container);
    act(() => {
      root = createRoot(container);
      root.render(
        <OverlayStackProvider>
          <ShaderTemplateLibraryDialog open onOpenChange={vi.fn()} templates={templates} onApply={vi.fn()} onRenameTemplate={onRenameTemplate} />
        </OverlayStackProvider>,
      );
    });
    const library = document.querySelector<HTMLElement>('[role="dialog"][aria-label="模板库"]')!;
    const card = library.querySelector<HTMLButtonElement>('[data-template-uuid="user-1"]')!;
    act(() => card.click());
    act(() => menuItem('重命名').click());
    const dialog = document.querySelector<HTMLElement>('[role="dialog"][aria-label="重命名模板"]')!;
    const backdrop = Array.from(dialog.parentElement!.querySelectorAll<HTMLElement>('[role="presentation"]'))
      .find((element) => element.style.zIndex !== '')!;
    expect(getComputedStyle(dialog).opacity).toBe('0');
    expect(getComputedStyle(backdrop).opacity).toBe('0');
    await vi.waitFor(() => expect(getComputedStyle(dialog).opacity).toBe('1'));
    const layer = Number(getComputedStyle(dialog).zIndex);
    const backdropLayer = Number(getComputedStyle(backdrop).zIndex);
    expect(backdropLayer).toBeGreaterThan(Number(getComputedStyle(library).zIndex));

    await act(async () => {
      if (close === 'Escape') {
        dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      } else {
        const label = close === '保存' ? '确认' : '取消';
        Array.from(dialog.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === label)!.click();
      }
    });
    expect(dialog.isConnected).toBe(true);
    expect(dialog.hasAttribute('data-closed')).toBe(true);
    expect(Number(getComputedStyle(dialog).zIndex)).toBe(layer);
    expect(Number(getComputedStyle(backdrop).zIndex)).toBe(backdropLayer);

    const animations = [...dialog.getAnimations(), ...backdrop.getAnimations()];
    expect(animations.length).toBeGreaterThan(0);
    for (const animation of animations) {
      animation.pause();
      animation.currentTime = Number(animation.effect!.getTiming().duration) / 2;
    }
    const opacity = Number(getComputedStyle(dialog).opacity);
    expect(opacity).toBeGreaterThan(0);
    expect(opacity).toBeLessThan(1);
    expect(dialog.querySelector<HTMLInputElement>('input')!.value).toBe(templates[1].name);
    await act(async () => {
      for (const animation of animations) animation.finish();
    });
    await vi.waitFor(() => {
      expect(dialog.isConnected).toBe(false);
      expect(backdrop.isConnected).toBe(false);
      expect(document.activeElement).toBe(card);
    });
    expect(library.hasAttribute('data-open')).toBe(true);
    if (close === '保存') expect(onRenameTemplate).toHaveBeenCalledExactlyOnceWith('user-1', templates[1].name);
    else expect(onRenameTemplate).not.toHaveBeenCalled();

    // A subsequent opening still fades in after the previous target was cleared.
    act(() => card.click());
    act(() => menuItem('重命名').click());
    const reopened = document.querySelector<HTMLElement>('[role="dialog"][aria-label="重命名模板"]')!;
    expect(getComputedStyle(reopened).opacity).toBe('0');
    expect(reopened.querySelector<HTMLInputElement>('input')!.value).toBe(templates[1].name);
  });
}

for (const result of ['成功', '失败']) {
  test(`退出中重新打开重命名，旧保存${result}不影响新会话`, async () => {
    let resolveRename!: () => void;
    let rejectRename!: (error: Error) => void;
    const pending = new Promise<void>((resolve, reject) => { resolveRename = resolve; rejectRename = reject; });
    const onRenameTemplate = vi.fn().mockReturnValueOnce(pending).mockResolvedValue(undefined);
    const { container } = renderLibrary({ onRenameTemplate });
    const card = container.querySelector<HTMLButtonElement>('[data-template-uuid="user-1"]')!;
    act(() => card.click());
    act(() => menuItem('重命名').click());
    const dialog = document.querySelector<HTMLElement>('[role="dialog"][aria-label="重命名模板"]')!;
    await vi.waitFor(() => expect(getComputedStyle(dialog).opacity).toBe('1'));
    act(() => Array.from(dialog.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === '确认')!.click());
    const pendingConfirm = dialog.querySelector<HTMLButtonElement>('[data-slot="dialog-actions"] button:last-child')!;
    expect(pendingConfirm.textContent?.trim()).toBe('确认');
    expect(pendingConfirm.getAttribute('aria-busy')).toBe('true');
    expect(pendingConfirm.disabled).toBe(true);
    act(() => dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    const animations = dialog.getAnimations();
    expect(animations.length).toBeGreaterThan(0);
    for (const animation of animations) animation.pause();
    const layer = dialog.style.zIndex;

    act(() => card.click());
    act(() => menuItem('重命名').click());
    expect(document.querySelector('[role="dialog"][aria-label="重命名模板"]')).toBe(dialog);
    expect(dialog.hasAttribute('data-open')).toBe(true);
    expect(dialog.style.zIndex).toBe(layer);
    const submit = Array.from(dialog.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === '确认')!;
    expect(submit.disabled).toBe(false);
    await act(async () => {
      if (result === '成功') resolveRename();
      else rejectRename(new Error('旧会话失败'));
    });
    expect(dialog.hasAttribute('data-open')).toBe(true);
    expect(dialog.querySelector('[role="alert"]')).toBeNull();
    if (result === '失败') expect(container.querySelector('[role="alert"]')?.textContent).toBe('旧会话失败');
    await vi.waitFor(() => expect(getComputedStyle(dialog).opacity).toBe('1'));
    await act(async () => { submit.click(); });
    expect(onRenameTemplate).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => expect(dialog.isConnected).toBe(false));
  });
}

test('groups templates by source with user templates first', () => {
  const { container } = renderLibrary();
  const groups = container.querySelectorAll('section[aria-label="我的模板"], section[aria-label="系统预置"]');

  expect(Array.from(groups, (group) => group.getAttribute('aria-label'))).toEqual(['我的模板', '系统预置']);
  expect(Array.from(groups[0].querySelectorAll('[data-template-uuid]'), (card) => card.getAttribute('data-template-uuid'))).toEqual(['user-1']);
  expect(Array.from(groups[1].querySelectorAll('[data-template-uuid]'), (card) => card.getAttribute('data-template-uuid'))).toEqual(['system-1']);
});

test('keeps system templates available when no user templates have been saved', () => {
  const { container } = renderLibrary({ templates: [templates[0]] });

  expect(container.querySelector('section[aria-label="我的模板"]')?.textContent).toContain('尚未保存模板');
  expect(container.querySelector('section[aria-label="系统预置"] [data-template-uuid="system-1"]')).not.toBeNull();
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

test('opens a card menu without applying or leaving the grid, and protects system templates', () => {
  const { container, values } = renderLibrary();
  act(() => container.querySelector<HTMLButtonElement>('[data-template-uuid="system-1"]')?.click());

  const menu = document.querySelector('[role="menu"]')!;
  expect(menu.getAttribute('aria-label')).toBe('System template 操作');
  expect(menu.textContent).toContain('Shader API 3');
  expect(menuItem('应用')).toBeDefined();
  expect(menu.textContent).not.toContain('system source');
  expect(menu.textContent).not.toContain('重命名');
  expect(menu.textContent).not.toContain('删除');
  expect(container.querySelector('[data-slot="shader-template-grid"]')).not.toBeNull();
  expect(container.querySelector('[data-slot="shader-template-detail"]')).toBeNull();
  expect(container.textContent).not.toContain('返回模板');
  expect(values.onApply).not.toHaveBeenCalled();
});

// The name and description come from the template's own source declaration, not from the template
// record. They only describe the effect, so the menu shows them without changing the card itself.
test('shows the effect name and description declared by the template source', () => {
  const declared: ShaderTemplate = {
    uuid: 'system-2',
    name: '模板名称',
    shaderSource: '/* @n1paper meta\ntitle name="墨水晕染" description="让笔迹边缘柔化，并保留纸面纹理。"\n*/',
    shaderApiVersion: 3,
    source: 'system',
  };
  const { container } = renderLibrary({ templates: [declared] });
  expect(container.querySelector('[data-template-uuid="system-2"]')?.textContent).toBe('模板名称');

  act(() => container.querySelector<HTMLButtonElement>('[data-template-uuid="system-2"]')?.click());

  const menu = document.querySelector('[role="menu"]')!;
  // The API version shares the name's line instead of taking a line of its own.
  expect(menu.querySelector('[data-slot="template-shader-heading"]')?.textContent).toBe('墨水晕染 · Shader API 3');
  expect(menu.querySelector('[data-slot="template-shader-description"]')?.textContent).toBe('让笔迹边缘柔化，并保留纸面纹理。');
  // The declared text is a display header, never a menu action.
  expect(Array.from(menu.querySelectorAll('[role="menuitem"]'), (item) => item.textContent)).toEqual(['应用']);
});

test('shows the effect name and description in the resolved interface language', () => {
  const declared: ShaderTemplate = {
    uuid: 'system-3',
    name: '模板名称',
    shaderSource: '/* @n1paper meta\ntitle name="Ink Bloom" name[zh-Hans]="墨水晕染" description="Softens edges." description[zh-Hans]="柔化笔迹边缘。"\n*/',
    shaderApiVersion: 3,
    source: 'system',
  };
  try {
    initLocale(null, ['en-US']);
    const english = renderLibrary({ templates: [declared] });
    act(() => english.container.querySelector<HTMLButtonElement>('[data-template-uuid="system-3"]')?.click());
    const englishMenu = document.querySelector('[role="menu"]')!;
    expect(englishMenu.querySelector('[data-slot="template-shader-heading"]')?.textContent).toBe('Ink Bloom · Shader API 3');
    expect(englishMenu.querySelector('[data-slot="template-shader-description"]')?.textContent).toBe('Softens edges.');
    act(() => root?.unmount());
    root = undefined;
    document.body.replaceChildren();

    initLocale(null, ['zh-CN']);
    const chinese = renderLibrary({ templates: [declared] });
    act(() => chinese.container.querySelector<HTMLButtonElement>('[data-template-uuid="system-3"]')?.click());
    const chineseMenu = document.querySelector('[role="menu"]')!;
    expect(chineseMenu.querySelector('[data-slot="template-shader-heading"]')?.textContent).toBe('墨水晕染 · Shader API 3');
    expect(chineseMenu.querySelector('[data-slot="template-shader-description"]')?.textContent).toBe('柔化笔迹边缘。');
  } finally {
    initLocale(null, ['zh-CN']);
  }
});

test('shows a variant-only declaration in both interface languages', () => {
  const variantOnly: ShaderTemplate = {
    uuid: 'system-3-variant',
    name: '模板名称',
    shaderSource: '/* @n1paper meta\ntitle name[zh-Hans]="只有简体" description[zh-Hans]="只有简体说明。"\n*/',
    shaderApiVersion: 3,
    source: 'system',
  };
  try {
    for (const languages of [['en-US'], ['zh-CN']]) {
      initLocale(null, languages);
      const { container } = renderLibrary({ templates: [variantOnly] });
      act(() => container.querySelector<HTMLButtonElement>('[data-template-uuid="system-3-variant"]')?.click());
      const menu = document.querySelector('[role="menu"]')!;
      expect(menu.querySelector('[data-slot="template-shader-heading"]')?.textContent).toBe('只有简体 · Shader API 3');
      expect(menu.querySelector('[data-slot="template-shader-description"]')?.textContent).toBe('只有简体说明。');
      act(() => root?.unmount());
      root = undefined;
      document.body.replaceChildren();
    }
  } finally {
    initLocale(null, ['zh-CN']);
  }
});

// Every menu leads with the version line; a description without a name sits below it.
test('keeps the API version above a description that declares no name', () => {
  const { container } = renderLibrary({
    templates: [{
      uuid: 'system-4',
      name: '模板名称',
      shaderSource: '/* @n1paper meta\ntitle description="只有说明。"\n*/',
      shaderApiVersion: 3,
      source: 'system',
    }],
  });
  act(() => container.querySelector<HTMLButtonElement>('[data-template-uuid="system-4"]')?.click());

  const menu = document.querySelector('[role="menu"]')!;
  const header = menu.firstElementChild!;
  expect(Array.from(header.children, (child) => child.textContent)).toEqual(['Shader API 3', '只有说明。']);
});

// Neither an absent declaration nor one rejected by metadata diagnostics may leave an empty header.
test('starts the menu at the API version when the source declares no name or description', () => {
  const cases = [
    '/* @n1paper meta\nn1_param_ink color #000000FF\n*/',
    '/* @n1paper meta\ntitle description="unclosed\n*/',
  ];
  for (const [index, shaderSource] of cases.entries()) {
    const { container } = renderLibrary({
      templates: [{ uuid: 'system-3', name: '模板名称', shaderSource, shaderApiVersion: 3, source: 'system' }],
    });
    act(() => container.querySelector<HTMLButtonElement>('[data-template-uuid="system-3"]')?.click());

    const menu = document.querySelector('[role="menu"]')!;
    expect(menu.querySelector('[data-slot="template-shader-description"]'), `case ${index}`).toBeNull();
    // No name and no description leaves the header as the version line alone.
    expect(document.querySelector('[data-slot="template-shader-heading"]')?.textContent, `case ${index}`).toBe('Shader API 3');

    act(() => root?.unmount());
    root = undefined;
    document.body.replaceChildren();
  }
});

for (const pointerType of ['mouse', 'touch']) {
  test(`${pointerType} 菜单目标同步，关闭时按实际指针恢复 hover`, async () => {
    const preview = {
      get: vi.fn(), setHost: vi.fn(), hover: vi.fn(), leave: vi.fn(), setMenuTarget: vi.fn(),
    };
    const { container } = renderLibrary({ previews: preview as unknown as TemplatePreviewController });
    const a = container.querySelector<HTMLButtonElement>('[data-template-uuid="system-1"]')!;
    const b = container.querySelector<HTMLButtonElement>('[data-template-uuid="user-1"]')!;
    act(() => {
      a.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType }));
      a.click();
    });
    expect(preview.setMenuTarget).toHaveBeenLastCalledWith('system-1');
    const rect = b.getBoundingClientRect();
    act(() => {
      window.dispatchEvent(new PointerEvent('pointermove', { pointerType, clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 }));
      menuItem('应用').click();
    });
    await vi.waitFor(() => expect(preview.setMenuTarget).toHaveBeenLastCalledWith(null));
    expect(preview.hover).toHaveBeenLastCalledWith(pointerType === 'touch' ? null : 'user-1');
  });
}

for (const closeAction of ['escape', 'outside']) {
  test(`${closeAction} 关闭菜单清除播放目标`, async () => {
    const preview = {
      get: vi.fn(), setHost: vi.fn(), hover: vi.fn(), leave: vi.fn(), setMenuTarget: vi.fn(),
    };
    const { container } = renderLibrary({ previews: preview as unknown as TemplatePreviewController });
    act(() => container.querySelector<HTMLElement>('[data-template-uuid="system-1"]')!.click());
    expect(preview.setMenuTarget).toHaveBeenLastCalledWith('system-1');
    act(() => {
      if (closeAction === 'escape') document.querySelector('[role="menu"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      else {
        const outside = container.querySelector<HTMLElement>('[data-slot="shader-template-library"]')!;
        outside.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse', button: 0 }));
        outside.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
        outside.click();
      }
    });
    await vi.waitFor(() => expect(preview.setMenuTarget).toHaveBeenLastCalledWith(null));
    expect(container.querySelector('[data-template-uuid="system-1"]')!.getAttribute('aria-expanded')).toBe('false');
  });
}

test('shows a template warning without disabling application', async () => {
  const { container, values } = renderLibrary({ templateWarning: '模板版本不兼容，可能存在风险。' });
  act(() => container.querySelector<HTMLButtonElement>('[data-template-uuid="user-1"]')?.click());

  const apply = menuItem('应用');
  expect(apply.hasAttribute('data-disabled')).toBe(false);
  expect(document.querySelector('[role="menu"]')!.textContent).toContain('模板版本不兼容，可能存在风险。');
  await act(async () => { apply.click(); await Promise.resolve(); });
  expect(values.onApply).toHaveBeenCalledWith(templates[1]);
});

test('keeps a late rename failure in the library after its name dialog has closed', async () => {
  let rejectRename!: (error: Error) => void;
  const pending = new Promise<void>((_resolve, reject) => { rejectRename = reject; });
  const onRenameTemplate = vi.fn(() => pending);
  const { container } = renderLibrary({ onRenameTemplate });
  act(() => container.querySelector<HTMLButtonElement>('[data-template-uuid="user-1"]')!.click());
  act(() => menuItem('重命名').click());
  const dialog = document.querySelector<HTMLElement>('[role="dialog"][aria-label="重命名模板"]')!;
  act(() => Array.from(dialog.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === '确认')!.click());
  expect(onRenameTemplate).toHaveBeenCalledOnce();
  act(() => dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
  await vi.waitFor(() => expect(document.querySelector('[role="dialog"][aria-label="重命名模板"]')).toBeNull());
  await act(async () => { rejectRename(new Error('迟到的重命名失败')); await Promise.resolve(); });
  expect(container.querySelector('[role="alert"]')?.textContent).toBe('迟到的重命名失败');
});

test('reports that a template was applied through the default pipeline', async () => {
  const onApply = vi.fn(async () => ({ usingFallbackPipeline: true }));
  const { container } = renderLibrary({ onApply });
  act(() => container.querySelector<HTMLButtonElement>('[data-template-uuid="system-1"]')?.click());

  await act(async () => {
    menuItem('应用').click();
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
  const apply = () => menuItem('应用');

  await act(async () => { apply().click(); await Promise.resolve(); });
  expect(container.textContent).toContain('目标 Layer 的 Shader 编译失败');
  act(() => container.querySelector<HTMLButtonElement>('[data-template-uuid="system-1"]')?.click());
  await act(async () => { apply().click(); await Promise.resolve(); });
  expect(container.textContent).not.toContain('目标 Layer 的 Shader 编译失败');
});

test('keeps the grid usable after an application failure', async () => {
  const error = new Error('应用失败');
  const onApply = vi.fn().mockRejectedValueOnce(error).mockResolvedValueOnce(undefined);
  const onError = vi.fn();
  const { container } = renderLibrary({ onApply, onError });
  const card = container.querySelector<HTMLButtonElement>('[data-template-uuid="user-1"]')!;
  act(() => card.click());
  await act(async () => { menuItem('应用').click(); await Promise.resolve(); });

  expect(container.querySelector('[role="alert"]')!.textContent).toBe('应用失败');
  expect(onError).toHaveBeenCalledWith(error);
  expect(card.disabled).toBe(false);
  act(() => card.click());
  await act(async () => { menuItem('应用').click(); await Promise.resolve(); });
  expect(container.querySelector('[role="alert"]')).toBeNull();
  expect(onApply).toHaveBeenCalledTimes(2);
});

test('confirms user-template deletion and leaves cancel side-effect free', async () => {
  const onDeleteTemplate = vi.fn();
  const { container } = renderLibrary({ onDeleteTemplate });
  act(() => container.querySelector<HTMLButtonElement>('[data-template-uuid="user-1"]')?.click());
  act(() => menuItem('删除').click());

  const dialog = document.querySelector<HTMLElement>('[role="alertdialog"]')!;
  const backdrop = document.querySelector<HTMLElement>('[data-slot="alert-dialog-overlay"]')!;
  expect(dialog.textContent).toContain('A very long user template name');
  expect(Number(getComputedStyle(backdrop).zIndex)).toBe(Number(getComputedStyle(dialog).zIndex) - 1);
  act(() => Array.from(dialog.querySelectorAll('button')).find((button) => button.textContent === '取消')?.click());
  expect(onDeleteTemplate).not.toHaveBeenCalled();

  act(() => container.querySelector<HTMLButtonElement>('[data-template-uuid="user-1"]')?.click());
  act(() => menuItem('删除').click());
  const confirm = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')).find((button) => button.textContent === '确认')!;
  await act(async () => {
    confirm.click();
    await Promise.resolve();
  });
  expect(onDeleteTemplate).toHaveBeenCalledWith('user-1');
});

test('keeps template deletion labeled confirm while the request is pending', async () => {
  let finishDelete!: () => void;
  const pending = new Promise<void>((resolve) => { finishDelete = resolve; });
  const onDeleteTemplate = vi.fn(() => pending);
  const { container } = renderLibrary({ onDeleteTemplate });
  act(() => container.querySelector<HTMLButtonElement>('[data-template-uuid="user-1"]')!.click());
  act(() => menuItem('删除').click());
  const dialog = document.querySelector<HTMLElement>('[role="alertdialog"]')!;
  const confirm = dialog.querySelector<HTMLButtonElement>('[data-slot="alert-dialog-action"]')!;
  act(() => confirm.click());
  expect(onDeleteTemplate).toHaveBeenCalledOnce();
  expect(confirm.textContent?.trim()).toBe('确认');
  expect(confirm.getAttribute('aria-busy')).toBe('true');
  expect(confirm.disabled).toBe(true);
  await act(async () => { finishDelete(); await pending; });
});

test('sizes the library shell by the visible viewport so a bottom browser toolbar stays clear', () => {
  // The test browser has no retractable browser UI, so vh and dvh resolve to the
  // same height here and no geometry assertion can tell them apart. The
  // declaration itself is the guard: static vh sized the shell by the larger
  // viewport, which let the shell's bottom edge fall behind a bottom toolbar.
  const shell = /\.libraryModal\s*\{([^}]*)\}/.exec(libraryCssSource)?.[1] ?? '';
  expect(shell).toContain('inset: calc(8dvh + var(--safe-area-top)) auto auto calc(50% + (var(--safe-area-left) - var(--safe-area-right)) / 2)');
  expect(shell).toContain('max-height: calc(84dvh - var(--safe-area-top) - var(--safe-area-bottom))');
  expect(shell).not.toMatch(/\d+vh/);
});

test('fits long-name cards, card menus, and the template name dialog at 360px', async () => {
  await with360pxViewport(async () => {
    const longName = '超长模板名称'.repeat(16);
    const userTemplate: ShaderTemplate = {
      uuid: 'long-user-template',
      name: longName,
      shaderSource: 'user source',
      shaderApiVersion: 3,
      source: 'user',
    };
    const container = document.createElement('div');
    document.body.append(container);
    act(() => {
      root = createRoot(container);
      root.render(
        <OverlayStackProvider>
          <ShaderTemplateLibraryDialog
            open
            onOpenChange={vi.fn()}
            templates={[templates[0], userTemplate]}
            onApply={vi.fn()}
            onRenameTemplate={vi.fn()}
            onDeleteTemplate={vi.fn()}
          />
        </OverlayStackProvider>,
      );
    });

    const library = document.querySelector<HTMLElement>('[role="dialog"][aria-label="模板库"]')!;
    const libraryHeader = library.querySelector<HTMLElement>('[data-slot="dialog-header"]')!;
    const closeLibrary = library.querySelector<HTMLButtonElement>('[aria-label="关闭模板库"]')!;
    const libraryRoot = library.querySelector<HTMLElement>('[data-slot="shader-template-library"]')!;
    const tierGroup = library.querySelector<HTMLElement>('[role="radiogroup"][aria-label="预览大小"]')!;
    const libraryBody = libraryRoot.parentElement as HTMLElement;
    const grid = library.querySelector<HTMLElement>('[data-slot="shader-template-grid"]')!;
    const longCard = library.querySelector<HTMLButtonElement>('[data-template-uuid="long-user-template"]')!;
    const cardName = longCard.querySelector<HTMLElement>('[data-slot="template-name"]')!;

    expectInViewport(library);
    expectContained(libraryHeader, library);
    expectContained(closeLibrary, libraryHeader);
    expectCenterHit(closeLibrary);
    expectContained(libraryBody, library);
    expectContained(libraryRoot, libraryBody);
    expectContained(grid, libraryBody);
    expectContained(longCard, grid);
    expectContained(cardName, longCard);
    // The tier control shares the title row and stays within the close button's height.
    expectContained(tierGroup, libraryHeader);
    expect(tierGroup.getBoundingClientRect().height)
      .toBeLessThanOrEqual(closeLibrary.getBoundingClientRect().height + 1);
    expect(tierGroup.querySelectorAll('[role="radio"]')).toHaveLength(3);
    expect(getComputedStyle(cardName).textOverflow).toBe('ellipsis');
    expect(cardName.scrollWidth).toBeGreaterThan(cardName.clientWidth);
    expectCenterHit(longCard);

    act(() => longCard.click());
    const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
    const apply = menuItem('应用');
    const rename = menuItem('重命名');
    const remove = menuItem('删除');

    await act(async () => { await vi.waitFor(() => {
      expectInViewport(menu);
      for (const item of [apply, rename, remove]) {
        expectContained(item, menu);
        expectCenterHit(item);
      }
    }); });
    expect(library.querySelector('[data-slot="shader-template-grid"]')).not.toBeNull();
    expect(library.querySelector('[data-slot="shader-template-detail"]')).toBeNull();

    act(() => rename.click());
    const nameDialog = document.querySelector<HTMLElement>('[role="dialog"][aria-label="重命名模板"]')!;
    const nameInput = nameDialog.querySelector<HTMLInputElement>('[aria-label="模板名称"]')!;
    const nameButtons = Array.from(nameDialog.querySelectorAll<HTMLButtonElement>('button'));
    const cancelRename = nameButtons.find((button) => button.textContent === '取消')!;
    const submitRename = nameButtons.find((button) => button.textContent === '确认')!;

    expectInViewport(nameDialog);
    expect(nameInput.value).toBe(longName);
    expectContained(nameInput, nameDialog);
    expectContained(cancelRename, nameDialog);
    expectContained(submitRename, nameDialog);
    expectCenterHit(nameInput);
    expectCenterHit(submitRename);

    expectCenterHit(cancelRename);
  });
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

test('真实 SDK 为菜单卡片生成静态图像，关闭释放并重新打开创建新会话', async () => {
  vi.stubGlobal('devicePixelRatio', 2);
  const { N1Paper, DEFAULT_WGSL_SOURCE } = await import('n1paper');
  const { default: wasmUrl } = await import('n1paper/n1paper-core.wasm?url');
  const create = vi.spyOn(N1Paper, 'create');
  const previewTemplates: ShaderTemplate[] = [
    { ...templates[0], shaderApiVersion: 8, shaderSource: '/* @n1paper meta\nn1_param_color color #FF0000FF\n*/\n@fragment fn n1_fragment_main() -> @location(0) vec4f { return n1_param_color(); }' },
    { ...templates[1], shaderApiVersion: 8, shaderSource: '/* @n1paper meta\nn1_param_tint color #0000FFFF\n*/\n@fragment fn n1_fragment_main() -> @location(0) vec4f { return n1_param_tint(); }' },
    { ...templates[0], uuid: 'strokes', name: '笔迹', shaderApiVersion: 8, shaderSource: DEFAULT_WGSL_SOURCE },
  ];
  const container = document.createElement('div');
  document.body.append(container);
  const render = (open: boolean) => act(() => {
    root ??= createRoot(container);
    root.render(<OverlayStackProvider><ShaderTemplateLibraryDialog open={open} onOpenChange={() => {}} templates={previewTemplates} wasmUrl={wasmUrl} resolutionScale={1.25} onApply={() => {}} /></OverlayStackProvider>);
  });
  const started = performance.now();
  render(true);
  // Keep the real pointer off cards so Hover does not interrupt static generation.
  await page.getByRole('heading', { name: '模板库', exact: true }).hover();
  await vi.waitFor(() => expect(create).toHaveBeenCalledOnce());
  const paper = await create.mock.results[0].value;
  expect(create.mock.calls[0][0]).toEqual({ canvas: paper.canvas, wasmUrl });
  const destroy = vi.spyOn(paper, 'destroy');
  const configure = vi.spyOn(paper.renderer!.context, 'configure');
  const color = (uuid: string) => {
    const canvas = document.querySelector<HTMLCanvasElement>(`[data-template-uuid="${uuid}"] canvas`)!;
    return Array.from(canvas.getContext('2d')!.getImageData(0, 0, 1, 1).data);
  };
  await vi.waitFor(() => {
    expect(color('system-1')).toEqual([255, 0, 0, 255]);
    expect(color('user-1')).toEqual([0, 0, 255, 255]);
    const strokes = document.querySelector<HTMLCanvasElement>('[data-template-uuid="strokes"] canvas')!;
    const image = strokes.getContext('2d')!.getImageData(0, 0, strokes.width, strokes.height).data;
    expect(image.filter((value, index) => index % 4 === 3 && value > 0).length).toBeGreaterThan(200);
  });
  console.info(`Static preview generation: ${Math.round(performance.now() - started)}ms (3 templates, ${paper.canvas.width}×${paper.canvas.height})`);
  expect(create).toHaveBeenCalledOnce();
  expect(configure).not.toHaveBeenCalled();
  const previewCanvas = document.querySelector<HTMLCanvasElement>('[data-template-uuid="strokes"] canvas')!;
  const area = previewCanvas.parentElement!;
  expect(paper.canvas.width).toBe(Math.max(1, Math.round(area.clientWidth * 1.25)));
  expect(paper.canvas.height).toBe(Math.max(1, Math.round(area.clientHeight * 1.25)));
  expect(previewCanvas.width).toBe(paper.canvas.width);
  expect(previewCanvas.height).toBe(paper.canvas.height);
  render(false);
  expect(destroy).toHaveBeenCalledOnce();
  expect(paper.canvas.isConnected).toBe(false);
  render(true);
  await vi.waitFor(() => expect(create).toHaveBeenCalledTimes(2));
  const second = await create.mock.results[1].value;
  expect(second).not.toBe(paper);
  const destroySecond = vi.spyOn(second, 'destroy');
  act(() => root!.unmount());
  root = undefined;
  // The factory promise may resolve before the controller adopts the Paper.
  await vi.waitFor(() => expect(destroySecond).toHaveBeenCalledOnce());
});

test.for([1, 1.5, 2])('真实预览 Shader 尺寸探针：%s 倍时 CSS 与渲染两组尺寸分别来自显示面积和倍率', async (scale) => {
  const { N1Paper } = await import('n1paper');
  const { default: wasmUrl } = await import('n1paper/n1paper-core.wasm?url');
  const create = vi.spyOn(N1Paper, 'create');
  // Quadrants: top-left render width, top-right render height, bottom-left CSS
  // width, bottom-right CSS height. Each channel pair is an exact 16-bit value.
  const probe = `@fragment fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let size = n1_resolution();
  let css = n1_css_resolution();
  let right = position.x >= size.x * 0.5;
  let bottom = position.y >= size.y * 0.5;
  let x = select(size.x, css.x, bottom);
  let y = select(size.y, css.y, bottom);
  let value = u32(select(x, y, right));
  return vec4f(f32(value & 255u) / 255.0, f32(value >> 8u) / 255.0, 0.0, 1.0);
}`;
  const value = { ...templates[0], shaderApiVersion: 14, shaderSource: probe };
  const container = document.createElement('div');
  document.body.append(container);
  act(() => {
    root = createRoot(container);
    root.render(<OverlayStackProvider><ShaderTemplateLibraryDialog open onOpenChange={() => {}} templates={[value]} wasmUrl={wasmUrl} resolutionScale={scale} onApply={() => {}} /></OverlayStackProvider>);
  });
  await page.getByRole('heading', { name: '模板库', exact: true }).hover();
  await vi.waitFor(() => expect(create).toHaveBeenCalledOnce());
  const paper = await create.mock.results[0].value;
  const card = document.querySelector<HTMLElement>('[data-template-uuid="system-1"]')!;
  const area = card.querySelector('canvas')!.parentElement!;
  const cssWidth = area.clientWidth;
  const cssHeight = area.clientHeight;
  const renderWidth = Math.max(1, Math.round(cssWidth * scale));
  const renderHeight = Math.max(1, Math.round(cssHeight * scale));
  const sample = (fx: number, fy: number) => {
    const canvas = card.querySelector('canvas')!;
    const data = canvas.getContext('2d')!.getImageData(Math.floor(canvas.width * fx), Math.floor(canvas.height * fy), 1, 1).data;
    return data[0] + data[1] * 256;
  };
  await vi.waitFor(() => {
    expect(sample(0.25, 0.25)).toBe(renderWidth);
    expect(sample(0.75, 0.25)).toBe(renderHeight);
    expect(sample(0.25, 0.75)).toBe(cssWidth);
    expect(sample(0.75, 0.75)).toBe(cssHeight);
  });
  expect(paper.canvas.width).toBe(renderWidth);
  expect(paper.canvas.height).toBe(renderHeight);
  expect(paper.canvas.clientWidth).toBe(cssWidth);
  expect(paper.canvas.clientHeight).toBe(cssHeight);
  expect(paper.canvas.parentElement?.style.width).toBe(`${cssWidth}px`);
  expect(paper.canvas.parentElement?.style.height).toBe(`${cssHeight}px`);
});

test('预览尺寸来自档位声明，不随布局测量、字号或 bitmap 尺寸变化', async () => {
  const onDeclaredPreviewSize = vi.fn();
  renderLibrary({ onDeclaredPreviewSize, previewTier: 'medium' });
  expect(onDeclaredPreviewSize).toHaveBeenLastCalledWith(PREVIEW_TIER_SIZES.medium);
  const area = document.querySelector<HTMLCanvasElement>('[data-template-uuid="user-1"] canvas')!.parentElement!;
  expect(area.clientWidth).toBe(PREVIEW_TIER_SIZES.medium.cssWidth);
  expect(area.clientHeight).toBe(PREVIEW_TIER_SIZES.medium.cssHeight);
  // The bitmap carries its own backing size and must not feed back into layout.
  const original = area.getBoundingClientRect();
  const canvas = area.querySelector('canvas')!;
  canvas.width = 1000;
  canvas.height = 1000;
  expect(area.getBoundingClientRect().width).toBe(original.width);
  expect(area.getBoundingClientRect().height).toBe(original.height);
  // Font size changes the card chrome around the preview box, not the box the
  // renderer is built from.
  const previousFontSize = document.documentElement.style.fontSize;
  try {
    document.documentElement.style.fontSize = '20px';
    await vi.waitFor(() => {
      expect(area.getBoundingClientRect().width).toBe(original.width);
      expect(onDeclaredPreviewSize).toHaveBeenLastCalledWith(PREVIEW_TIER_SIZES.medium);
    });
  } finally { document.documentElement.style.fontSize = previousFontSize; }
  // A tier change is what declares a new size, and therefore rebuilds the session.
  act(() => root!.render(<OverlayStackProvider><ShaderTemplateLibrary templates={templates} onApply={() => {}} previewTier="small" onDeclaredPreviewSize={onDeclaredPreviewSize} /></OverlayStackProvider>));
  expect(onDeclaredPreviewSize).toHaveBeenLastCalledWith(PREVIEW_TIER_SIZES.small);
  expect(area.clientWidth).toBe(PREVIEW_TIER_SIZES.small.cssWidth);
  expect(area.clientHeight).toBe(PREVIEW_TIER_SIZES.small.cssHeight);
});

test('真实 WebGPU Hover 播放与暂停：菜单可用、时间续播、单 canvas/context，无逐帧 readback', async () => {
  const { N1Paper } = await import('n1paper');
  const { default: wasmUrl } = await import('n1paper/n1paper-core.wasm?url');
  const create = vi.spyOn(N1Paper, 'create');
  const shader = `/* @n1paper meta
n1_animation_continuous bool true
*/
@fragment fn n1_fragment_main() -> @location(0) vec4f {
  return vec4f(f32(n1_animation_time().x % 256u) / 255.0, 0.0, 0.0, 1.0);
}`;
  const container = document.createElement('div');
  document.body.append(container);
  const value = { ...templates[0], shaderApiVersion: 8, shaderSource: shader };
  act(() => {
    root = createRoot(container);
    root.render(<OverlayStackProvider><ShaderTemplateLibraryDialog open onOpenChange={() => {}} templates={[value]} wasmUrl={wasmUrl} onApply={() => {}} /></OverlayStackProvider>);
  });
  await vi.waitFor(() => expect(create).toHaveBeenCalledOnce());
  const paper = await create.mock.results[0].value;
  const context = paper.renderer!.context;
  const configure = vi.spyOn(context, 'configure');
  const readbackMs: number[] = [];
  const captureImage = paper.captureImage.bind(paper);
  const capture = vi.spyOn(paper, 'captureImage').mockImplementation(async () => {
    const started = performance.now();
    try { return await captureImage(); }
    finally { readbackMs.push(performance.now() - started); }
  });
  const card = document.querySelector<HTMLElement>('[data-template-uuid="system-1"]')!;
  const area = card.querySelector('canvas')!.parentElement!;
  await vi.waitFor(() => expect(card.querySelector('canvas')!.width).toBe(paper.canvas.width), { timeout: 5000 });
  let renderedTime: number | undefined;
  paper.addEventListener('frame', (event: PaperEvent) => { if (event.type === 'frame') renderedTime = event.animationTimeUs; });
  const initial = paper.animation.getTime();
  const before = capture.mock.calls.length;
  act(() => { card.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'touch' })); });
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  expect(paper.canvas.parentElement).not.toBe(area);
  act(() => { card.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' })); });
  await vi.waitFor(() => expect(paper.canvas.parentElement).toBe(area));
  await vi.waitFor(() => expect(renderedTime).toBeGreaterThan(initial + 100000));
  expect(capture).toHaveBeenCalledTimes(before);
  const started = performance.now();
  act(() => { card.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, pointerType: 'mouse' })); });
  const pausedTime = paper.animation.getTime();
  await vi.waitFor(() => expect(paper.canvas.parentElement).not.toBe(area));
  const pauseMs = performance.now() - started;
  expect(capture).toHaveBeenCalledTimes(before + 1);
  expect(paper.animation.getTime()).toBe(pausedTime);
  const bitmapCanvas = card.querySelector('canvas')!;
  expect(bitmapCanvas.getContext('2d')!.getImageData(0, 0, 1, 1).data[0]).toBeCloseTo((pausedTime! % 0x1_0000_0000) % 256, -1);
  // A frozen ordinary request still uses the paused time.
  const frozenFrame = new Promise<void>((resolve) => {
    const frame = () => { paper.removeEventListener('frame', frame); resolve(); };
    paper.addEventListener('frame', frame);
    paper.requestRender();
  });
  const frameStarted = performance.now();
  await frozenFrame;
  console.info(`Hover pause readback: ${readbackMs[readbackMs.length - 1].toFixed(1)}ms; pause confirmation including test polling: ${pauseMs.toFixed(1)}ms; ordinary frame with preview paused: ${(performance.now() - frameStarted).toFixed(1)}ms`);
  expect(paper.animation.getTime()).toBe(pausedTime);
  act(() => { card.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' })); });
  await vi.waitFor(() => expect(paper.canvas.parentElement).toBe(area));
  expect(capture).toHaveBeenCalledTimes(before + 1);
  expect(paper.renderer!.context).toBe(context);
  expect(configure).not.toHaveBeenCalled();
  expect(create).toHaveBeenCalledOnce();
  const backingSize = [paper.canvas.width, paper.canvas.height];
  const previousFontSize = document.documentElement.style.fontSize;
  try {
    const cardWidth = card.getBoundingClientRect().width;
    document.documentElement.style.fontSize = '20px';
    // A larger font grows the card chrome around the preview box. The box is
    // declared by the tier, so the render target and the session stay put.
    await vi.waitFor(() => expect(card.getBoundingClientRect().width).toBeGreaterThan(cardWidth));
    expect(area.getBoundingClientRect().width).toBe(PREVIEW_TIER_SIZES.medium.cssWidth);
    expect(area.getBoundingClientRect().height).toBe(PREVIEW_TIER_SIZES.medium.cssHeight);
    expect(create).toHaveBeenCalledOnce();
    expect([paper.canvas.width, paper.canvas.height]).toEqual(backingSize);
    expect(paper.canvas.parentElement).toBe(area);
  } finally { document.documentElement.style.fontSize = previousFontSize; }

  const mainCanvas = document.createElement('canvas');
  mainCanvas.style.cssText = 'width:480px;height:300px';
  document.body.append(mainCanvas);
  const main = await N1Paper.create({ canvas: mainCanvas, wasmUrl });
  try {
    const mainStarted = performance.now();
    await new Promise<void>((resolve) => {
      const frame = () => { main.removeEventListener('frame', frame); resolve(); };
      main.addEventListener('frame', frame);
      main.beginStroke({ x: 0.25, y: 0.25, radius: 0.01 });
      main.addStrokePoint({ x: 0.75, y: 0.75, radius: 0.01 });
      main.endStroke();
    });
    console.info(`Main Paper stroke-to-frame while Hover plays: ${(performance.now() - mainStarted).toFixed(1)}ms`);
  } finally { main.destroy(); mainCanvas.remove(); }
  await act(async () => { card.click(); });
  expect(document.querySelector('[role="menuitem"]')).not.toBeNull();
});

test('输入能力：模板卡片 Hover 只突出外圈，触摸打开菜单且不残留外圈', async () => {
  renderLibrary();
  const card = document.querySelector<HTMLButtonElement>('[data-template-uuid="system-1"]')!;
  const before = await expectInputHover(card);
  expect(getComputedStyle(card).backgroundColor).toBe(before[0]);
  await tap(card);
  await vi.waitFor(() => expect(document.querySelector('[role="menu"]')).not.toBeNull());
  if (!hasMouseHover()) expect(feedbackColors(card)).toEqual(before);
});

/** The declared card chrome from ADR 0011: padding and border horizontally, plus gap and the name line vertically. */
const CARD_INLINE_CHROME = 21.2;
const CARD_BLOCK_CHROME = 45.2;

function manySystemTemplates(count: number): ShaderTemplate[] {
  return Array.from({ length: count }, (_, index) => ({
    uuid: `system-${index + 1}`,
    name: `模板 ${index + 1}`,
    shaderSource: 'system source',
    shaderApiVersion: 3,
    source: 'system' as const,
  }));
}

const experimentalTemplate: ShaderTemplate = {
  uuid: 'exp-1',
  name: '实验模板',
  shaderSource: 'experimental source',
  shaderApiVersion: 3,
  source: 'experimental',
};

function remountLibrary(overrides: Partial<React.ComponentProps<typeof ShaderTemplateLibrary>> = {}) {
  act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
  return renderLibrary(overrides);
}

function expectNoHorizontalOverflow(element: HTMLElement, container: HTMLElement) {
  const articleRect = element.getBoundingClientRect();
  const containerRect = container.getBoundingClientRect();
  expect(articleRect.left).toBeGreaterThanOrEqual(containerRect.left - 1);
  expect(articleRect.right).toBeLessThanOrEqual(containerRect.left + container.clientWidth + 1);
}

for (const tier of PREVIEW_TIERS) {
  test(`档位 ${tier} 在 360px 视口下按声明尺寸推导卡片与列数`, async () => {
    await with360pxViewport(async () => {
      const declared = PREVIEW_TIER_SIZES[tier];
      window.localStorage.setItem(PREVIEW_TIER_STORAGE_KEY, tier);
      const container = document.createElement('div');
      document.body.append(container);
      act(() => {
        root = createRoot(container);
        root.render(
          <OverlayStackProvider>
            <ShaderTemplateLibraryDialog open onOpenChange={vi.fn()} templates={manySystemTemplates(3)} onApply={vi.fn()} />
          </OverlayStackProvider>,
        );
      });

      const body = document.querySelector<HTMLElement>('[data-slot="dialog-body"]')!;
      const grid = document.querySelector<HTMLElement>('[data-slot="shader-template-grid"]')!;
      const cards = Array.from(grid.querySelectorAll<HTMLElement>('[data-template-uuid]'));
      expect(cards).toHaveLength(3);

      for (const card of cards) {
        const preview = card.querySelector('canvas')!.parentElement!;
        expect(preview.getBoundingClientRect().width).toBeCloseTo(declared.cssWidth, 1);
        expect(preview.getBoundingClientRect().height).toBeCloseTo(declared.cssHeight, 1);
        // The card is the preview plus its chrome, never an independent size.
        expect(card.getBoundingClientRect().width).toBeCloseTo(declared.cssWidth + CARD_INLINE_CHROME, 1);
        expect(card.getBoundingClientRect().height).toBeCloseTo(declared.cssHeight + CARD_BLOCK_CHROME, 1);
        expectNoHorizontalOverflow(card, body);
      }
      expect(grid.scrollWidth).toBeLessThanOrEqual(grid.clientWidth + 1);

      const firstTop = cards[0].getBoundingClientRect().top;
      const firstRow = cards.filter((card) => Math.abs(card.getBoundingClientRect().top - firstTop) < 1);
      expect(firstRow).toHaveLength(tier === 'small' ? 2 : 1);
    });
  });
}

test('没有实验模板时实验组整组不出现，用户组空态文案保持原样', () => {
  const { container } = renderLibrary({ templates: [templates[0]] });

  expect(container.querySelector('[data-group-id="experimental"]')).toBeNull();
  expect(container.querySelector('section[aria-label="我的模板"]')?.textContent).toContain('尚未保存模板');
  expect(container.querySelector('section[aria-label="系统预置"] [data-template-uuid="system-1"]')).not.toBeNull();
});

test('实验组默认收起，展开状态跨会话记忆', () => {
  const withExperimental = [...templates, experimentalTemplate];
  let view = renderLibrary({ templates: withExperimental });

  expect(groupToggle('实验功能').getAttribute('aria-expanded')).toBe('false');
  expect(view.container.querySelector('[data-template-uuid="exp-1"]')).toBeNull();
  // Merely opening must not write a preference; only a user collapse does.
  expect(window.localStorage.getItem(COLLAPSED_GROUPS_STORAGE_KEY)).toBeNull();

  act(() => groupToggle('实验功能').click());
  expect(groupToggle('实验功能').getAttribute('aria-expanded')).toBe('true');
  expect(view.container.querySelector('[data-template-uuid="exp-1"]')).not.toBeNull();
  expect(JSON.parse(window.localStorage.getItem(COLLAPSED_GROUPS_STORAGE_KEY)!)).toEqual([]);

  view = remountLibrary({ templates: withExperimental });
  expect(groupToggle('实验功能').getAttribute('aria-expanded')).toBe('true');
  expect(view.container.querySelector('[data-template-uuid="exp-1"]')).not.toBeNull();
});

test('收起的分组卸载卡片，也不为组内模板挂载预览宿主', () => {
  const preview = { get: vi.fn(), setHost: vi.fn(), hover: vi.fn(), leave: vi.fn(), setMenuTarget: vi.fn() };
  const { container } = renderLibrary({
    templates: [...templates, experimentalTemplate],
    previews: preview as unknown as TemplatePreviewController,
  });

  expect(container.querySelector('[data-template-uuid="exp-1"]')).toBeNull();
  expect(preview.setHost.mock.calls.some(([uuid]) => uuid === 'exp-1')).toBe(false);

  act(() => groupToggle('实验功能').click());
  expect(preview.setHost.mock.calls.some(([uuid, host]) => uuid === 'exp-1' && host !== null)).toBe(true);
});

test('用户组收起后卡片不在文档中，重新展开后恢复', () => {
  const { container } = renderLibrary();

  act(() => groupToggle('我的模板').click());
  expect(groupToggle('我的模板').getAttribute('aria-expanded')).toBe('false');
  expect(container.querySelector('[data-template-uuid="user-1"]')).toBeNull();
  expect(container.querySelector('[data-template-uuid="system-1"]')).not.toBeNull();
  expect(JSON.parse(window.localStorage.getItem(COLLAPSED_GROUPS_STORAGE_KEY)!)).toEqual(['experimental', 'user']);

  act(() => groupToggle('我的模板').click());
  expect(container.querySelector('[data-template-uuid="user-1"]')).not.toBeNull();
});

test('打开时按锚点恢复滚动位置，关闭时立即写回新的锚点', async () => {
  const many = manySystemTemplates(8);
  const container = document.createElement('div');
  document.body.append(container);
  const render = (open: boolean) => act(() => {
    root ??= createRoot(container);
    root.render(
      <OverlayStackProvider>
        <ShaderTemplateLibraryDialog open={open} onOpenChange={vi.fn()} templates={many} onApply={vi.fn()} />
      </OverlayStackProvider>,
    );
  });

  window.localStorage.setItem(SCROLL_ANCHOR_STORAGE_KEY, JSON.stringify({ kind: 'group', group: 'system', offset: -60 }));
  render(true);

  const body = document.querySelector<HTMLElement>('[data-slot="dialog-body"]')!;
  const systemGroup = document.querySelector<HTMLElement>('[data-group-id="system"]')!;
  expect(body.scrollTop).toBeGreaterThan(0);
  expect(systemGroup.getBoundingClientRect().top - body.getBoundingClientRect().top).toBeCloseTo(-60, 0);

  // Leaving at the top records a card anchor without waiting for the debounce.
  body.scrollTop = 0;
  render(false);
  const stored = JSON.parse(window.localStorage.getItem(SCROLL_ANCHOR_STORAGE_KEY)!);
  expect(stored).toMatchObject({ kind: 'card', uuid: 'system-1', group: 'system' });

  await vi.waitFor(() => expect(document.querySelector('[role="dialog"][aria-label="模板库"]')).toBeNull());
  render(true);
  const reopenedBody = document.querySelector<HTMLElement>('[data-slot="dialog-body"]')!;
  const reopenedCard = document.querySelector<HTMLElement>('[data-template-uuid="system-1"]')!;
  expect(reopenedCard.getBoundingClientRect().top - reopenedBody.getBoundingClientRect().top).toBeCloseTo(stored.offset, 0);
});

test('换档按新声明尺寸重建预览会话并记住档位', async () => {
  // The controller hosts each session's canvas in an offscreen element under
  // <body>; a disposed session removes its host, so this observes the live
  // session without depending on how many Papers the SDK created.
  const livePreviewCanvases = () => Array.from(document.body.querySelectorAll<HTMLCanvasElement>(':scope > div > canvas'))
    .filter((canvas) => (canvas.parentElement as HTMLElement | null)?.style.left === '-10000px');
  const { default: wasmUrl } = await import('n1paper/n1paper-core.wasm?url');
  const container = document.createElement('div');
  document.body.append(container);
  act(() => {
    root = createRoot(container);
    root.render(
      <OverlayStackProvider>
        <ShaderTemplateLibraryDialog open onOpenChange={vi.fn()} templates={[templates[0]]} wasmUrl={wasmUrl} resolutionScale={2} onApply={vi.fn()} />
      </OverlayStackProvider>,
    );
  });

  await vi.waitFor(() => {
    const canvases = livePreviewCanvases();
    expect(canvases).toHaveLength(1);
    expect([canvases[0].width, canvases[0].height])
      .toEqual([PREVIEW_TIER_SIZES.medium.cssWidth * 2, PREVIEW_TIER_SIZES.medium.cssHeight * 2]);
  });

  act(() => document.querySelector<HTMLElement>('[role="radio"][aria-label="大"]')!.click());
  // The old session is released rather than resized, and the new one is built
  // from the newly declared size.
  await vi.waitFor(() => {
    const canvases = livePreviewCanvases();
    expect(canvases).toHaveLength(1);
    expect([canvases[0].width, canvases[0].height])
      .toEqual([PREVIEW_TIER_SIZES.large.cssWidth * 2, PREVIEW_TIER_SIZES.large.cssHeight * 2]);
  });
  expect(window.localStorage.getItem(PREVIEW_TIER_STORAGE_KEY)).toBe('large');

  act(() => { document.querySelector<HTMLElement>('[role="radio"][aria-label="小"]')!.click(); });
  expect(document.querySelector('[role="radio"][aria-label="小"]')!.getAttribute('aria-checked')).toBe('true');
  await vi.waitFor(() => {
    const canvases = livePreviewCanvases();
    expect(canvases).toHaveLength(1);
    expect(canvases[0].width).toBe(PREVIEW_TIER_SIZES.small.cssWidth * 2);
  });
});

test('档位选项在精确悬停输入下有反馈，与工具栏切换项一致', async () => {
  const container = document.createElement('div');
  document.body.append(container);
  act(() => {
    root = createRoot(container);
    root.render(
      <OverlayStackProvider>
        <ShaderTemplateLibraryDialog open onOpenChange={vi.fn()} templates={templates} onApply={vi.fn()} />
      </OverlayStackProvider>,
    );
  });

  const option = document.querySelector<HTMLElement>('[role="radio"][aria-label="大"]')!;
  const before = feedbackColors(option);
  await expectInputHover(option);
  // The shared selection item answers fine-pointer hover with its own background;
  // a selected item keeps its indicator-drawn background and does not change.
  expect(feedbackColors(option)[0]).not.toBe(before[0]);
});

test('英文界面下模板库按英文取词', () => {
  try {
    // The language is a startup parameter: fixing it here is the same path a reload takes.
    initLocale(null, ['en-US']);
    const container = document.createElement('div');
    document.body.append(container);
    act(() => {
      root = createRoot(container);
      root.render(
        <OverlayStackProvider>
          <ShaderTemplateLibraryDialog open onOpenChange={vi.fn()} templates={templates} onApply={vi.fn()} onDeleteTemplate={vi.fn()} onRenameTemplate={vi.fn()} />
        </OverlayStackProvider>,
      );
    });

    // The library shell: the heading, the preview size group and the close affordance.
    expect(document.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('Template Library');
    expect(Array.from(document.querySelectorAll('h1, h2')).map((heading) => heading.textContent)).toEqual(['Template Library']);
    expect(document.querySelector('[aria-label="Preview size"]')).not.toBeNull();
    // The header row is 36px per option, so the visible label is one letter while
    // the accessible name and the tooltip keep the whole word.
    expect(Array.from(document.querySelectorAll('[role="radio"]'), (option) => option.textContent)).toEqual(['S', 'M', 'L']);
    expect(Array.from(document.querySelectorAll('[role="radio"]'), (option) => option.getAttribute('aria-label'))).toEqual(['Small', 'Medium', 'Large']);
    expect(Array.from(document.querySelectorAll('[role="radio"]'), (option) => option.getAttribute('title'))).toEqual(['Small', 'Medium', 'Large']);
    expect(document.querySelector('[aria-label="Close Template Library"]')).not.toBeNull();

    // The groups, their grids and the card menu, where the template name is a parameter.
    expect(groupToggleLabels()).toEqual(['My Templates', 'Built-in']);
    expect(document.querySelector('[data-template-uuid="user-1"]')?.getAttribute('aria-label')).toBe('Menu for A very long user template name');
    act(() => document.querySelector<HTMLButtonElement>('[data-template-uuid="user-1"]')?.click());
    expect(document.querySelector('[role="menu"]')?.getAttribute('aria-label')).toBe('A very long user template name actions');
    expect(Array.from(document.querySelectorAll('[role="menuitem"]'), (item) => item.textContent)).toEqual(['Apply', 'Rename', 'Delete']);

    // The rename dialog, including the field name and the confirm/cancel pair.
    act(() => menuItem('Rename').click());
    const renameDialog = document.querySelector<HTMLElement>('[role="dialog"][aria-label="Rename Template"]')!;
    expect(renameDialog).not.toBeNull();
    expect(renameDialog.querySelector<HTMLInputElement>('input')?.getAttribute('aria-label')).toBe('Template name');
    expect(Array.from(renameDialog.querySelectorAll('button'), (button) => button.textContent)).toContain('Cancel');

    // The delete confirmation: quoting policy is "no quotes, ASCII punctuation", the name is content.
    act(() => menuItem('Delete').click());
    const confirmation = document.querySelector<HTMLElement>('[role="alertdialog"]')!;
    expect(confirmation.textContent).toContain(t('template.delete.title', 'A very long user template name'));
    expect(confirmation.textContent).toContain('Delete A very long user template name?');
    expect(confirmation.textContent).toContain('This cannot be undone.');
    expect(Array.from(confirmation.querySelectorAll('button'), (button) => button.textContent)).toEqual(['Cancel', 'Confirm']);
  } finally {
    initLocale(null, ['zh-CN']);
  }
});

test('内置模板名按 UUID 查 App 字典，用户模板名与未知模板保持记录名', () => {
  const builtinNamesZh = ['水性笔', '网格纸', 'HUD', '落叶特效', '彩虹', '重影笔', '描边笔'];
  const builtinNamesEn = ['Ink Pen', 'Grid Paper', 'HUD', 'Falling Leaves', 'Rainbow', 'Ghost Pen', 'Outline Pen'];
  const builtinTemplates: ShaderTemplate[] = SYSTEM_SHADER_TEMPLATES.map((template) => ({ ...template, source: 'system' as const }));
  const experimentalTemplates: ShaderTemplate[] = EXPERIMENTAL_SHADER_TEMPLATES.map((template) => ({ ...template, source: 'experimental' as const }));
  const fallbackSystem: ShaderTemplate = {
    uuid: 'system-unknown', name: 'Unknown Built-in', shaderSource: 'system source', shaderApiVersion: 3, source: 'system',
  };
  const fallbackExperimental: ShaderTemplate = {
    uuid: 'experimental-unknown', name: 'Cornell Box Path Tracer', shaderSource: 'experimental source', shaderApiVersion: 3, source: 'experimental',
  };
  const userNamedLikeBuiltin: ShaderTemplate = {
    uuid: 'user-ink', name: '水性笔', shaderSource: 'user source', shaderApiVersion: 3, source: 'user',
  };
  const localizedTemplates = [...builtinTemplates, ...experimentalTemplates, fallbackSystem, fallbackExperimental, userNamedLikeBuiltin];
  const cardName = (uuid: string) => document.querySelector<HTMLElement>(`[data-template-uuid="${uuid}"] [data-slot="template-name"]`)!;
  const menuAria = (uuid: string) => document.querySelector<HTMLElement>(`[data-template-uuid="${uuid}"]`)?.getAttribute('aria-label');

  try {
    initLocale(null, ['en-US']);
    renderLibrary({ templates: localizedTemplates });
    builtinTemplates.forEach((template, index) => {
      const name = cardName(template.uuid);
      expect(name.textContent, template.name).toBe(builtinNamesEn[index]);
      expect(name.title, template.name).toBe(builtinNamesEn[index]);
      expect(menuAria(template.uuid)).toBe(`Menu for ${builtinNamesEn[index]}`);
      const sourceName = selectLocalizedText(scanShaderParameters(template.shaderSource).metadata, 'name', '');
      expect(sourceName, template.name).toBe(builtinNamesEn[index]);
    });
    // The user record is content: even a name equal to a built-in Chinese name stays verbatim.
    const userCollision = cardName(userNamedLikeBuiltin.uuid);
    expect(userCollision.textContent).toBe('水性笔');
    expect(userCollision.title).toBe('水性笔');
    expect(menuAria(userNamedLikeBuiltin.uuid)).toBe('Menu for 水性笔');
    const unknownCard = cardName(fallbackSystem.uuid);
    expect(unknownCard.textContent).toBe('Unknown Built-in');
    expect(unknownCard.title).toBe('Unknown Built-in');
    expect(menuAria(fallbackSystem.uuid)).toBe('Menu for Unknown Built-in');
    // The opened card menu's accessible name uses the same resolved display name.
    act(() => document.querySelector<HTMLButtonElement>(`[data-template-uuid="${builtinTemplates[0].uuid}"]`)!.click());
    expect(document.querySelector('[role="menu"]')?.getAttribute('aria-label')).toBe('Ink Pen actions');
    // The experimental template is collapsed by default; open it to check its localized name too.
    if (groupToggle('Experimental').getAttribute('aria-expanded') === 'false') act(() => groupToggle('Experimental').click());
    const experimentalName = cardName(experimentalTemplates[0].uuid);
    expect(experimentalName.textContent).toBe('Cornell Box Path Tracer');
    expect(experimentalName.title).toBe('Cornell Box Path Tracer');
    expect(menuAria(experimentalTemplates[0].uuid)).toBe('Menu for Cornell Box Path Tracer');
    const fallbackExperimentalCard = cardName(fallbackExperimental.uuid);
    expect(fallbackExperimentalCard.textContent).toBe('Cornell Box Path Tracer');
    expect(fallbackExperimentalCard.title).toBe('Cornell Box Path Tracer');

    initLocale(null, ['zh-CN']);
    remountLibrary({ templates: localizedTemplates });
    builtinTemplates.forEach((template, index) => {
      const name = cardName(template.uuid);
      expect(name.textContent, template.name).toBe(builtinNamesZh[index]);
      expect(name.title, template.name).toBe(builtinNamesZh[index]);
      expect(menuAria(template.uuid)).toBe(t('template.card.menuAria', builtinNamesZh[index]));
    });
    expect(cardName(userNamedLikeBuiltin.uuid).textContent).toBe('水性笔');
    expect(cardName(userNamedLikeBuiltin.uuid).title).toBe('水性笔');
    expect(cardName(fallbackSystem.uuid).textContent).toBe('Unknown Built-in');
    expect(cardName(fallbackSystem.uuid).title).toBe('Unknown Built-in');
    // The group preference remembered from the English render keeps it open; the mapped name is Chinese while an unknown experimental UUID falls back.
    if (groupToggle('实验功能').getAttribute('aria-expanded') === 'false') act(() => groupToggle('实验功能').click());
    const experimentalZh = cardName(experimentalTemplates[0].uuid);
    expect(experimentalZh.textContent).toBe('康奈尔盒路径追踪');
    expect(experimentalZh.title).toBe('康奈尔盒路径追踪');
    expect(menuAria(experimentalTemplates[0].uuid)).toBe(t('template.card.menuAria', '康奈尔盒路径追踪'));
    expect(cardName(fallbackExperimental.uuid).textContent).toBe('Cornell Box Path Tracer');
    expect(cardName(fallbackExperimental.uuid).title).toBe('Cornell Box Path Tracer');

    // A user record carrying a built-in UUID is still user content: source decides, not the map.
    initLocale(null, ['en-US']);
    remountLibrary({ templates: [{ ...builtinTemplates[0], source: 'user' }] });
    const collidingUser = cardName(builtinTemplates[0].uuid);
    expect(collidingUser.textContent).toBe('水性笔');
    expect(collidingUser.title).toBe('水性笔');
    expect(menuAria(builtinTemplates[0].uuid)).toBe('Menu for 水性笔');
  } finally {
    initLocale(null, ['zh-CN']);
  }
});

// The words are longer than the Chinese single characters they replace, so the
// row that holds them is the case worth pinning: no option may clip its label and
// the header may not scroll sideways at the narrowest phone width.
test('英文界面下档位标签在 360 宽下不被裁切', async () => {
  await with360pxViewport(async () => {
    try {
      initLocale(null, ['en-US']);
      const container = document.createElement('div');
      document.body.append(container);
      act(() => {
        root = createRoot(container);
        root.render(
          <OverlayStackProvider>
            <ShaderTemplateLibraryDialog open onOpenChange={vi.fn()} templates={templates} onApply={vi.fn()} />
          </OverlayStackProvider>,
        );
      });

      const options = Array.from(document.querySelectorAll<HTMLElement>('[role="radio"]'));
      expect(options.map((option) => option.textContent)).toEqual(['S', 'M', 'L']);
      for (const option of options) expect(option.scrollWidth).toBeLessThanOrEqual(option.clientWidth + 1);
      const header = document.querySelector<HTMLElement>('[role="dialog"] [class*="libraryHeader"]')!;
      expect(header).not.toBeNull();
      expect(header.scrollWidth).toBeLessThanOrEqual(header.clientWidth + 1);
    } finally {
      initLocale(null, ['zh-CN']);
    }
  });
});
