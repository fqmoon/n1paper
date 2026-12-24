// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import './style.css';
import { act, useEffect, useState } from 'react';
import { page } from 'vitest/browser';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';

import indexHtml from '../index.html?raw';
import { OverlayStackProvider } from '@/components/overlay/OverlayStack';
import { BlockingFeedback, Notice, NoticeRegion } from '@/components/feedback/Feedback';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/menu/DropdownMenu';
import { PopoverContent, PopoverDescription, PopoverRoot, PopoverTrigger } from '@/components/popover/Popover';
import { mergeCollisionPadding, readSafeAreaInsets } from '@/components/overlay/safe-area-collision';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/dialog/AlertDialog';
import { initLocale } from '@/i18n/i18n';
import { ReleaseNotesPanel } from '@/release-notes/release-notes-panel';
import { InputGuidePanel } from '@/input-guide/input-guide-panel';
import { ShaderEditorWindow } from '@/shader-editor/shader-editor-window';
import { ShaderTemplateLibraryDialog } from '@/template-library';
import { SettingsDialog } from '@/settings/settings-dialog';
import { WorkspaceLayout, useWorkspaceSidebar } from '@/sidebar/workspace-layout';
import { LayerSidebarToggle } from '@/paper-editor/layer-sidebar-toggle';
import toolbarStyles from '@/toolbar/toolbar.module.css';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Insets = { top: number; right: number; bottom: number; left: number };
const SAFE: Insets = { top: 44, right: 18, bottom: 34, left: 21 };
const ZERO: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

let root: Root | undefined;
let host: HTMLDivElement | undefined;
let previousDocumentStyle: string | null;

function installSafeInsets(insets: Insets = SAFE) {
  initLocale();
  previousDocumentStyle = document.documentElement.getAttribute('style');
  document.documentElement.style.setProperty('--safe-area-top', `${insets.top}px`);
  document.documentElement.style.setProperty('--safe-area-right', `${insets.right}px`);
  document.documentElement.style.setProperty('--safe-area-bottom', `${insets.bottom}px`);
  document.documentElement.style.setProperty('--safe-area-left', `${insets.left}px`);
}

function restoreSafeInsets() {
  if (previousDocumentStyle == null) document.documentElement.removeAttribute('style');
  else document.documentElement.setAttribute('style', previousDocumentStyle);
}

function mount(render: () => React.ReactNode, style?: Partial<CSSStyleDeclaration>) {
  host = document.createElement('div');
  if (style) Object.assign(host.style, style);
  document.body.append(host);
  root = createRoot(host);
  void act(() => root!.render(<OverlayStackProvider>{render()}</OverlayStackProvider>));
}

afterEach(() => {
  if (root) act(() => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
  restoreSafeInsets();
  vi.restoreAllMocks();
});

function expectInsideSafeArea(element: HTMLElement, label = element.dataset.slot ?? element.className) {
  const rect = element.getBoundingClientRect();
  expect(rect.width, `${label} width`).toBeGreaterThan(0);
  expect(rect.height, `${label} height`).toBeGreaterThan(0);
  expect(rect.left, `${label} left`).toBeGreaterThanOrEqual(SAFE.left - 0.5);
  expect(rect.right, `${label} right`).toBeLessThanOrEqual(window.innerWidth - SAFE.right + 0.5);
  expect(rect.top, `${label} top`).toBeGreaterThanOrEqual(SAFE.top - 0.5);
  expect(rect.bottom, `${label} bottom`).toBeLessThanOrEqual(window.innerHeight - SAFE.bottom + 0.5);
}

test('index.html opts into the full viewport and pads the static boot page with the safe insets', () => {
  const documentHtml = new DOMParser().parseFromString(indexHtml, 'text/html');
  expect(documentHtml.querySelector('meta[name="viewport"]')?.getAttribute('content')).toContain('viewport-fit=cover');
  const staticStyle = documentHtml.querySelector('style')!.textContent!;
  expect(staticStyle).toContain('env(safe-area-inset-top');
  expect(staticStyle).toContain('env(safe-area-inset-right');
  expect(staticStyle).toContain('env(safe-area-inset-bottom');
  expect(staticStyle).toContain('env(safe-area-inset-left');
});

test('edge-attached chrome stretches to physical edges while its content avoids the safe area', async () => {
  const originalViewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(900, 700);
  installSafeInsets();
  try {
    mount(() => <div className="app-shell" style={{ position: 'relative', width: '100vw', height: '100vh' }}>
      <div className="sidebar" data-mode="overlay">
        <div className="sidebar-header" data-testid="sidebar-header" />
        <div className="sidebar-content" />
        <div className="sidebar-footer" data-testid="sidebar-footer" />
      </div>
      <main className="main" style={{ position: 'relative', width: '100%', height: '100%' }}>
        <header className="topbar"><div data-testid="topbar" style={{ width: 32, height: 32 }} /></header>
        <div className="canvas-area" style={{ position: 'relative', width: '100%', height: '100%' }}>
          <div className="layer-dock" data-open="true" data-mode="overlay" data-testid="dock">
            <div className="layer-dock-body" style={{ height: '100%' }}>
              <div className="layer-sidebar" data-testid="layer-sidebar">
                <div className="layer-sidebar-header" data-testid="layer-header" />
                <div className="layer-sidebar-content" />
                <div className="layer-sidebar-footer" data-testid="layer-footer" />
              </div>
            </div>
          </div>
          <div className={toolbarStyles.toolbar} data-testid="toolbar">x</div>
          <div className="app-version" data-testid="version">-1paper</div>
        </div>
      </main>
    </div>);

    const sidebar = document.querySelector<HTMLElement>('.sidebar')!;
    const sidebarRect = sidebar.getBoundingClientRect();
    expect(sidebarRect.left).toBeCloseTo(0, 0);
    expect(sidebarRect.top).toBeCloseTo(0, 0);
    expect(sidebarRect.bottom).toBeCloseTo(700, 0);
    expect(sidebarRect.width).toBeCloseTo(280 + 1 + SAFE.left, 0);

    const headerRect = document.querySelector<HTMLElement>('[data-testid="sidebar-header"]')!.getBoundingClientRect();
    expect(headerRect.left).toBeCloseTo(SAFE.left, 0);
    expect(headerRect.top).toBeCloseTo(SAFE.top, 0);
    expect(headerRect.width).toBeCloseTo(280, 0);
    const footerRect = document.querySelector<HTMLElement>('[data-testid="sidebar-footer"]')!.getBoundingClientRect();
    expect(footerRect.bottom).toBeCloseTo(700 - SAFE.bottom, 0);

    const topbar = document.querySelector<HTMLElement>('[data-testid="topbar"]')!.getBoundingClientRect();
    expect(topbar.left).toBeCloseTo(SAFE.left + 16, 0);
    expect(topbar.top).toBeCloseTo(SAFE.top + 16, 0);

    const toolbarRect = document.querySelector<HTMLElement>('[data-testid="toolbar"]')!.getBoundingClientRect();
    expect(toolbarRect.bottom).toBeCloseTo(700 - Math.max(24, SAFE.bottom), 0);
    expect(toolbarRect.left + toolbarRect.width / 2).toBeCloseTo((SAFE.left + (900 - SAFE.right)) / 2, 0);
    expect(toolbarRect.left).toBeGreaterThanOrEqual(SAFE.left);
    expect(toolbarRect.right).toBeLessThanOrEqual(900 - SAFE.right);

    const versionRect = document.querySelector<HTMLElement>('[data-testid="version"]')!.getBoundingClientRect();
    expect(versionRect.right).toBeCloseTo(900 - SAFE.right - 16, 0);
    expect(versionRect.bottom).toBeCloseTo(700 - SAFE.bottom - 12, 0);
    expect(versionRect.bottom).toBeLessThanOrEqual(700 - SAFE.bottom + 0.5);

    const layerSidebarRect = document.querySelector<HTMLElement>('[data-testid="layer-sidebar"]')!.getBoundingClientRect();
    expect(layerSidebarRect.right).toBeCloseTo(900, 0);
    expect(layerSidebarRect.top).toBeCloseTo(0, 0);
    expect(layerSidebarRect.bottom).toBeCloseTo(700, 0);
    expect(layerSidebarRect.width).toBeCloseTo(280 + 1 + SAFE.right, 0);
    const layerHeaderRect = document.querySelector<HTMLElement>('[data-testid="layer-header"]')!.getBoundingClientRect();
    expect(layerHeaderRect.right).toBeLessThanOrEqual(900 - SAFE.right + 0.5);
    expect(layerHeaderRect.top).toBeCloseTo(SAFE.top, 0);
    expect(layerHeaderRect.width).toBeCloseTo(280, 0);
    const layerFooterRect = document.querySelector<HTMLElement>('[data-testid="layer-footer"]')!.getBoundingClientRect();
    expect(layerFooterRect.bottom).toBeCloseTo(700 - SAFE.bottom, 0);
  } finally {
    act(() => root?.unmount());
    root = undefined;
    host?.remove();
    host = undefined;
    restoreSafeInsets();
    await page.viewport(originalViewport.width, originalViewport.height);
  }
});

test('collapsed layer rail keeps its surface on the physical right edge while its content and toggle avoid the notch', async () => {
  const originalViewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(900, 700);
  installSafeInsets();
  try {
    mount(() => <div className="app-shell" style={{ position: 'relative', width: '100vw', height: '100vh' }}>
      <main className="main" style={{ position: 'relative', width: '100%', height: '100%' }}>
        <div className="canvas-area" style={{ position: 'relative', width: '100%', height: '100%' }}>
          <div className="layer-dock" data-open="false" data-mode="hidden">
            <LayerSidebarToggle expanded={false} onToggle={vi.fn()} scope={{}} />
            <div className="layer-dock-body">
              <div className={`${toolbarStyles.layerRail} ${toolbarStyles.layerRailDocked}`} data-testid="rail">
                <div data-testid="rail-content" style={{ width: 36, height: 700, minHeight: 0, flex: '0 1 auto', overflowY: 'auto' }} />
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>);

    const railRect = document.querySelector<HTMLElement>('[data-testid="rail"]')!.getBoundingClientRect();
    expect(railRect.right).toBeCloseTo(900, 0);
    expect(railRect.width).toBeCloseTo(36 + 5 + 5 + SAFE.right + 2, 0);
    expect(railRect.top).toBeGreaterThanOrEqual(SAFE.top);
    expect(railRect.bottom).toBeLessThanOrEqual(700 - SAFE.bottom + 0.5);
    expect(railRect.height).toBeGreaterThan(0);
    const contentRect = document.querySelector<HTMLElement>('[data-testid="rail-content"]')!.getBoundingClientRect();
    expect(contentRect.right).toBeLessThanOrEqual(900 - SAFE.right + 0.5);
    const toggle = document.querySelector<HTMLElement>('.layer-dock-toggle')!;
    const toggleRect = toggle.getBoundingClientRect();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggleRect.right).toBeCloseTo(railRect.left, 1);
  } finally {
    act(() => root?.unmount());
    root = undefined;
    host?.remove();
    host = undefined;
    restoreSafeInsets();
    await page.viewport(originalViewport.width, originalViewport.height);
  }
});

const releaseFixture = { version: '0.51.0', date: '2026-12-10', groups: [{ name: '新增', items: ['安全区测试。'] }] };

function FloatingDialogs({ includeEditor }: { includeEditor: boolean }) {
  return <>
    <AlertDialog open onOpenChange={() => {}}>
      <AlertDialogContent>
        <AlertDialogHeader><AlertDialogTitle>确认删除？</AlertDialogTitle></AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogAction label="确认" />
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    <SettingsDialog
      open
      value="30"
      onValueChange={vi.fn()}
      renderResolution="auto"
      onRenderResolutionChange={vi.fn()}
      positionSmoothingStrength={20}
      onPositionSmoothingStrengthChange={vi.fn()}
      speedSmoothingStrength={20}
      onSpeedSmoothingStrengthChange={vi.fn()}
      fingerDrawingEnabled
      onFingerDrawingEnabledChange={vi.fn()}
      holdToEraseEnabled
      onHoldToEraseEnabledChange={vi.fn()}
      devicePixelRatio={2}
      onExportDiagnostics={() => {}}
      locale="zh-CN"
      onLocaleChange={() => Promise.resolve()}
      onOpenChange={vi.fn()}
    />
    <ReleaseNotesPanel open onOpenChange={vi.fn()} release={releaseFixture} previousVersion={null} />
    <InputGuidePanel open primary="ctrl" onOpenChange={vi.fn()} />
    <ShaderTemplateLibraryDialog open onOpenChange={vi.fn()} templates={[]} onApply={vi.fn()} />
    {includeEditor && <ShaderEditorWindow
      target={{ paperId: 'paper-1', layerId: 'layer-1' }}
      draft="@fragment fn fragment_main() {}"
      dirty={false}
      onDraftChange={vi.fn()}
      onApply={vi.fn()}
      onRequestClose={vi.fn(() => true)}
    />}
  </>;
}

test('centered, top-anchored, and full-screen dialogs keep their surfaces inside the safe viewport', async () => {
  const originalViewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(900, 700);
  installSafeInsets();
  try {
    mount(() => <FloatingDialogs includeEditor />);

    const dialogs = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"], [role="alertdialog"]'));
    const modal = document.querySelector<HTMLElement>('[data-slot="shader-editor-modal"]')!;
    expect(dialogs.length).toBe(6);
    for (const element of [...dialogs, modal]) expectInsideSafeArea(element);
  } finally {
    act(() => root?.unmount());
    root = undefined;
    host?.remove();
    host = undefined;
    restoreSafeInsets();
    await page.viewport(originalViewport.width, originalViewport.height);
  }
});

test('floating dialogs stay inside the safe area on narrow and short viewports', async () => {
  const originalViewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(340, 460);
  installSafeInsets();
  try {
    mount(() => <FloatingDialogs includeEditor={false} />);
    const dialogs = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"], [role="alertdialog"]'));
    expect(dialogs.length).toBe(5);
    for (const element of dialogs) {
      expectInsideSafeArea(element);
      const close = element.querySelector<HTMLElement>('button');
      if (close) expectInsideSafeArea(close, 'close');
    }
    const releaseFooter = document.querySelector<HTMLElement>('[data-slot="dialog-footer"]');
    if (releaseFooter) expectInsideSafeArea(releaseFooter, 'release-footer');
  } finally {
    act(() => root?.unmount());
    root = undefined;
    host?.remove();
    host = undefined;
    restoreSafeInsets();
    await page.viewport(originalViewport.width, originalViewport.height);
  }
});

test('mobile full-screen Shader editor surface reaches physical edges while header, controls, and footer stay safe', async () => {
  const originalViewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(600, 700);
  installSafeInsets();
  try {
    mount(() => <ShaderEditorWindow
      target={{ paperId: 'paper-1', layerId: 'layer-1' }}
      draft="@fragment fn fragment_main() {}"
      dirty={false}
      onDraftChange={vi.fn()}
      onApply={vi.fn()}
      onRequestClose={vi.fn(() => true)}
    />);

    const surface = document.querySelector<HTMLElement>('[data-slot="shader-editor-surface"]')!;
    const surfaceRect = surface.getBoundingClientRect();
    expect(surfaceRect.left).toBeCloseTo(0, 0);
    expect(surfaceRect.top).toBeCloseTo(0, 0);
    expect(surfaceRect.right).toBeCloseTo(600, 0);
    expect(surfaceRect.bottom).toBeCloseTo(700, 0);
    const header = document.querySelector<HTMLElement>('[data-slot="shader-editor-header"]')!;
    const headerRect = header.getBoundingClientRect();
    // The surface keeps its 1px border; content starts just inside the safe inset.
    expect(headerRect.left).toBeGreaterThanOrEqual(SAFE.left);
    expect(headerRect.top).toBeGreaterThanOrEqual(SAFE.top);
    const footer = document.querySelector<HTMLElement>('[data-slot="shader-editor-footer"]')!;
    expect(footer.getBoundingClientRect().bottom).toBeLessThanOrEqual(700 - SAFE.bottom + 0.5);
    const close = header.querySelector<HTMLButtonElement>('button')!;
    expect(close.getBoundingClientRect().right).toBeLessThanOrEqual(600 - SAFE.right + 0.5);
  } finally {
    act(() => root?.unmount());
    root = undefined;
    host?.remove();
    host = undefined;
    restoreSafeInsets();
    await page.viewport(originalViewport.width, originalViewport.height);
  }
});

test('full-screen feedback surfaces cover the viewport while their content stays inside the safe area', async () => {
  const originalViewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(900, 700);
  installSafeInsets();
  try {
    mount(() => <div className="app-shell" style={{ position: 'relative', width: '100vw', height: '100vh' }}>
      <div className="workspace-loading" data-testid="loading"><span data-testid="loading-text">载入中</span></div>
      <BlockingFeedback title="启动失败" data-testid="blocking"><span data-testid="blocking-body">原因</span></BlockingFeedback>
      <main className="main" style={{ position: 'relative', width: '100%', height: '100%' }}>
        <div className="canvas-area" style={{ position: 'relative', width: '100%', height: '100%' }}>
          <div className="paper-load-failure-overlay" data-testid="failure">
            <strong data-testid="failure-title">载入失败</strong>
          </div>
          <NoticeRegion label="提示">
            <Notice data-slot="canvas-notice">提示内容</Notice>
          </NoticeRegion>
        </div>
      </main>
    </div>);

    for (const id of ['loading', 'blocking', 'failure']) {
      const surface = document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
      const rect = surface.getBoundingClientRect();
      expect(rect.left, `${id} left`).toBeCloseTo(0, 0);
      expect(rect.top, `${id} top`).toBeCloseTo(0, 0);
      expect(rect.right, `${id} right`).toBeCloseTo(900, 0);
      expect(rect.bottom, `${id} bottom`).toBeCloseTo(700, 0);
    }
    for (const id of ['loading-text', 'blocking-body', 'failure-title']) {
      expectInsideSafeArea(document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!, id);
    }
    const region = document.querySelector<HTMLElement>('.canvas-area > .ui-notice-region')!;
    const regionRect = region.getBoundingClientRect();
    expect(regionRect.left).toBeCloseTo(SAFE.left, 0);
    expect(regionRect.right).toBeCloseTo(900 - SAFE.right, 0);
    expect(regionRect.top).toBeCloseTo(20 + SAFE.top, 0);
    expectInsideSafeArea(document.querySelector<HTMLElement>('[data-slot="canvas-notice"]')!, 'canvas-notice');
  } finally {
    act(() => root?.unmount());
    root = undefined;
    host?.remove();
    host = undefined;
    restoreSafeInsets();
    await page.viewport(originalViewport.width, originalViewport.height);
  }
});

test('landscape safe-area insets do not stack the toolbar margin or leave a bottom band', async () => {
  const originalViewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(900, 700);
  installSafeInsets({ top: 0, right: 59, bottom: 21, left: 59 });
  try {
    mount(() => <div className="app-shell" style={{ position: 'relative', width: '100vw', height: '100vh' }}>
      <main className="main" style={{ position: 'relative', width: '100%', height: '100%' }}>
        <div className="canvas-area" style={{ position: 'relative', width: '100%', height: '100%' }}>
          <div className={toolbarStyles.toolbar} data-testid="toolbar">x</div>
          <div className="app-version" data-testid="version">-1paper</div>
        </div>
      </main>
    </div>);

    const toolbar = document.querySelector<HTMLElement>('[data-testid="toolbar"]')!.getBoundingClientRect();
    expect(toolbar.bottom).toBeCloseTo(700 - 24, 0);
    const version = document.querySelector<HTMLElement>('[data-testid="version"]')!.getBoundingClientRect();
    expect(version.bottom).toBeCloseTo(700 - 21 - 12, 0);
    expect(version.bottom).toBeLessThanOrEqual(700 - 21 + 0.5);
  } finally {
    act(() => root?.unmount());
    root = undefined;
    host?.remove();
    host = undefined;
    restoreSafeInsets();
    await page.viewport(originalViewport.width, originalViewport.height);
  }
});

test('zero safe-area insets keep the original desktop geometry', async () => {
  const originalViewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(900, 700);
  installSafeInsets(ZERO);
  try {
    mount(() => <div className="app-shell" style={{ position: 'relative', width: '100vw', height: '100vh' }}>
      <div className="sidebar" data-mode="overlay"><div className="sidebar-header" data-testid="sidebar-header" /></div>
      <main className="main" style={{ position: 'relative', width: '100%', height: '100%' }}>
        <header className="topbar"><div data-testid="topbar" style={{ width: 32, height: 32 }} /></header>
        <div className="canvas-area" style={{ position: 'relative', width: '100%', height: '100%' }}>
          <div className="layer-dock" data-open="true" data-mode="overlay">
            <div className="layer-dock-body" style={{ height: '100%' }}>
              <div className="layer-sidebar" data-testid="layer-sidebar"><div className="layer-sidebar-header" data-testid="layer-header" /></div>
            </div>
          </div>
          <div className={toolbarStyles.toolbar} data-testid="toolbar">x</div>
        </div>
      </main>
    </div>);

    const sidebarRect = document.querySelector<HTMLElement>('.sidebar')!.getBoundingClientRect();
    expect(sidebarRect.width).toBeCloseTo(281, 0);
    const headerRect = document.querySelector<HTMLElement>('[data-testid="sidebar-header"]')!.getBoundingClientRect();
    expect(headerRect.left).toBeCloseTo(0, 0);
    expect(headerRect.top).toBeCloseTo(0, 0);
    const topbar = document.querySelector<HTMLElement>('[data-testid="topbar"]')!.getBoundingClientRect();
    expect(topbar.left).toBeCloseTo(16, 0);
    expect(topbar.top).toBeCloseTo(16, 0);
    const layerSidebar = document.querySelector<HTMLElement>('[data-testid="layer-sidebar"]')!.getBoundingClientRect();
    expect(layerSidebar.right).toBeCloseTo(900, 0);
    expect(layerSidebar.width).toBeCloseTo(281, 0);
    const toolbar = document.querySelector<HTMLElement>('[data-testid="toolbar"]')!.getBoundingClientRect();
    expect(toolbar.left + toolbar.width / 2).toBeCloseTo(450, 0);
    expect(toolbar.bottom).toBeCloseTo(676, 0);
  } finally {
    act(() => root?.unmount());
    root = undefined;
    host?.remove();
    host = undefined;
    restoreSafeInsets();
    await page.viewport(originalViewport.width, originalViewport.height);
  }
});

test('safe-area collision helpers read the CSS insets and merge explicit padding without weakening them', () => {
  installSafeInsets();
  const inset = readSafeAreaInsets();
  expect(inset).toEqual(SAFE);
  expect(mergeCollisionPadding(undefined, { top: 44, right: 18, bottom: 34, left: 21 }))
    .toEqual({ top: 44, right: 18, bottom: 34, left: 21 });
  expect(mergeCollisionPadding(30, { top: 44, right: 18, bottom: 34, left: 21 }))
    .toEqual({ top: 44, right: 30, bottom: 34, left: 30 });
  expect(mergeCollisionPadding({ top: 8, left: 50 }, { top: 44, right: 18, bottom: 34, left: 21 }))
    .toEqual({ top: 44, right: 18, bottom: 34, left: 50 });
});

test('anchored popovers avoid the safe area', async () => {
  const originalViewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(900, 700);
  installSafeInsets();
  try {
    mount(() => <PopoverRoot open onOpenChange={() => {}}>
      <PopoverTrigger style={{ position: 'fixed', left: SAFE.left, top: SAFE.top, width: 32, height: 32 }}>?</PopoverTrigger>
      <PopoverContent side="left" sideOffset={8} style={{ transition: 'none' }}>
        <PopoverDescription>安全区提示说明文字。</PopoverDescription>
      </PopoverContent>
    </PopoverRoot>);
    await vi.waitFor(() => expect(document.querySelector('[data-slot="popover-content"]')).not.toBeNull());
    const popup = document.querySelector<HTMLElement>('[data-slot="popover-content"]')!;
    await vi.waitFor(() => expectInsideSafeArea(popup, 'popover'));
  } finally {
    act(() => root?.unmount());
    root = undefined;
    host?.remove();
    host = undefined;
    restoreSafeInsets();
    await page.viewport(originalViewport.width, originalViewport.height);
  }
});

test('anchored menus avoid the safe area on every side', async () => {
  const originalViewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(900, 700);
  installSafeInsets();
  try {
    mount(() => <DropdownMenu open modal={false}>
      <DropdownMenuTrigger style={{ position: 'fixed', right: SAFE.right, bottom: SAFE.bottom, width: 32, height: 32 }}>⋯</DropdownMenuTrigger>
      <DropdownMenuContent style={{ transition: 'none' }}>
        <DropdownMenuItem>测试菜单项</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>);
    await vi.waitFor(() => expect(document.querySelector('[role="menu"][data-open]')).not.toBeNull());
    const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
    await vi.waitFor(() => expectInsideSafeArea(menu, 'menu'));
  } finally {
    act(() => root?.unmount());
    root = undefined;
    host?.remove();
    host = undefined;
    restoreSafeInsets();
    await page.viewport(originalViewport.width, originalViewport.height);
  }
});

function ShellPanels() {
  const paper = useWorkspaceSidebar('paper');
  const layer = useWorkspaceSidebar('layer');
  return <>
    {paper.mode !== 'hidden' && <div className="sidebar" data-mode={paper.mode} data-testid="paper-panel">
      <div className="sidebar-header" data-testid="paper-header" />
    </div>}
    <main className="main" style={{ position: 'relative' }}>
      <header className="topbar"><div data-testid="topbar" style={{ width: 32, height: 32 }} /></header>
      <div className="canvas-area">
        <div className="paper-load-failure-overlay" data-testid="failure">
          <strong data-testid="failure-title">载入失败</strong>
        </div>
        <NoticeRegion label="提示">
          <Notice data-slot="canvas-notice">提示内容</Notice>
        </NoticeRegion>
        <div className={toolbarStyles.toolbar} data-testid="toolbar">x</div>
      </div>
    </main>
    {layer.mode !== 'hidden' && <div className="layer-dock" data-open="true" data-mode={layer.mode} data-testid="layer-panel">
      <div className="layer-dock-body" style={{ height: '100%' }}>
        <div className="layer-sidebar" data-testid="layer-sidebar">
          <div className="layer-sidebar-header" data-testid="layer-header" />
        </div>
      </div>
    </div>}
    <DockedLayer />
  </>;
}

function DockSpaceHarness({ onRoot }: { onRoot(root: HTMLDivElement | null): void }) {
  const [shell, setShell] = useState<HTMLDivElement | null>(null);
  useEffect(() => { onRoot(shell); }, [shell, onRoot]);
  return <div ref={setShell} className="app-shell" style={{ width: '100vw', height: '100vh' }}>
    {shell && <WorkspaceLayout root={shell} storage={null} initialPaperOpen>
      <ShellPanels />
    </WorkspaceLayout>}
  </div>;
}

function DockedLayer() {
  const { setOpen } = useWorkspaceSidebar('layer');
  useEffect(() => { setOpen(true); }, [setOpen]);
  return null;
}

test('docked sidebars reserve the surface width including safe insets and canvas chrome does not double-count them', async () => {
  const originalViewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(1400, 700);
  installSafeInsets();
  let shell: HTMLDivElement | null = null;
  try {
    mount(() => <DockSpaceHarness onRoot={(node) => { shell = node; }} />);
    const appShell = () => document.querySelector<HTMLElement>('.app-shell')!;
    await vi.waitFor(() => expect(appShell().style.getPropertyValue('--paper-dock-space')).toBe(`${281 + SAFE.left}px`));
    await vi.waitFor(() => expect(appShell().style.getPropertyValue('--layer-dock-space')).toBe(`${281 + SAFE.right}px`));
    await vi.waitFor(() => expect(appShell().dataset.paperMode).toBe('dock'));
    expect(appShell().dataset.layerMode).toBe('dock');
    expect(getComputedStyle(appShell()).getPropertyValue('--canvas-safe-left').trim()).toBe('0px');
    expect(getComputedStyle(appShell()).getPropertyValue('--canvas-safe-right').trim()).toBe('0px');

    const paperPanel = document.querySelector<HTMLElement>('[data-testid="paper-panel"]')!;
    const paperRect = paperPanel.getBoundingClientRect();
    expect(paperRect.left).toBeCloseTo(0, 0);
    expect(paperRect.width).toBeCloseTo(281 + SAFE.left, 0);
    const paperHeader = document.querySelector<HTMLElement>('[data-testid="paper-header"]')!.getBoundingClientRect();
    expect(paperHeader.left).toBeCloseTo(SAFE.left, 0);
    expect(paperHeader.width).toBeCloseTo(280, 0);

    const layerSidebar = document.querySelector<HTMLElement>('[data-testid="layer-sidebar"]')!;
    const layerRect = layerSidebar.getBoundingClientRect();
    expect(layerRect.right).toBeCloseTo(1400, 0);
    expect(layerRect.width).toBeCloseTo(281 + SAFE.right, 0);
    const layerHeader = document.querySelector<HTMLElement>('[data-testid="layer-header"]')!.getBoundingClientRect();
    expect(layerHeader.right).toBeLessThanOrEqual(1400 - SAFE.right + 0.5);
    expect(layerHeader.width).toBeCloseTo(280, 0);

    const main = document.querySelector<HTMLElement>('.main')!.getBoundingClientRect();
    expect(main.left).toBeCloseTo(281 + SAFE.left, 0);
    expect(main.right).toBeCloseTo(1400 - (281 + SAFE.right), 0);

    const topbar = document.querySelector<HTMLElement>('[data-testid="topbar"]')!.getBoundingClientRect();
    expect(topbar.left).toBeCloseTo(main.left + 16, 0);
    expect(topbar.top).toBeCloseTo(SAFE.top + 16, 0);

    const toolbar = document.querySelector<HTMLElement>('[data-testid="toolbar"]')!.getBoundingClientRect();
    expect(toolbar.left + toolbar.width / 2).toBeCloseTo(main.left + main.width / 2, 0);
    expect(toolbar.bottom).toBeCloseTo(700 - Math.max(24, SAFE.bottom), 0);
    expect(toolbar.width).toBeLessThanOrEqual(main.width - 32 + 0.5);

    const region = document.querySelector<HTMLElement>('.canvas-area > .ui-notice-region')!.getBoundingClientRect();
    expect(region.left).toBeCloseTo(main.left, 0);
    expect(region.width).toBeCloseTo(main.width, 0);
    expect(region.top).toBeCloseTo(20 + SAFE.top, 0);

    const failure = document.querySelector<HTMLElement>('[data-testid="failure"]')!;
    const failureStyle = getComputedStyle(failure);
    expect(failureStyle.paddingLeft).toBe('24px');
    expect(failureStyle.paddingRight).toBe('24px');
    expectInsideSafeArea(document.querySelector<HTMLElement>('[data-testid="failure-title"]')!, 'failure-title');
    expectInsideSafeArea(document.querySelector<HTMLElement>('[data-slot="canvas-notice"]')!, 'canvas-notice');
  } finally {
    act(() => root?.unmount());
    root = undefined;
    host?.remove();
    host = undefined;
    restoreSafeInsets();
    await page.viewport(originalViewport.width, originalViewport.height);
  }
});
