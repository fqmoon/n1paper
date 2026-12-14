// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { cdp, page } from 'vitest/browser';
import type { PaperImportResult } from 'n1paper';
import '../style.css';
import { AutosaveScheduler } from '@/autosave-scheduler';
import { CurrentPaperSession } from '@/paper-workspace/current-paper-session';
import type { PaperWorkspace } from '@/paper-workspace/paper-workspace';
import { WorkspaceArea } from '@/paper-workspace/workspace-area';
import { GITHUB_REPOSITORY_URL } from './github-mark';
import { Sidebar, SIDEBAR_STATE_STORAGE_KEY } from './sidebar';
import { WorkspaceLayout } from './workspace-layout';
import { initLocale } from '@/i18n/i18n';

import { endTouch, expectInputHover, feedbackColors, hasMouseHover, tap } from '@/test-support/input-feedback.helpers';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The Layout docks the Paper Sidebar only while it can spare the Canvas minimum
// width. These fixtures change the measured root width, not the media queries.
const WIDE_WIDTH = 1200;
const NARROW_WIDTH = 360;

let reactRoot: Root | undefined;

function createStorage(initialValue: string | null = null) {
  const values = new Map<string, string>();
  if (initialValue !== null) values.set(SIDEBAR_STATE_STORAGE_KEY, initialValue);
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  };
}

function mountLayoutTree(width: number) {
  document.body.innerHTML = `
    <div id="root" class="app-shell" style="width: ${width}px">
      <div id="sidebar-react-root" style="display: contents"></div>
      <main class="main">
        <header class="topbar"><div id="trigger-root"></div></header>
        <div class="canvas-area"><canvas id="canvas"></canvas></div>
      </main>
    </div>
  `;
}

function collectHandles(storage: ReturnType<typeof createStorage>) {
  return {
    root: document.querySelector<HTMLElement>('#root')!,
    sidebarRoot: document.querySelector<HTMLElement>('#sidebar')!,
    toggle: document.querySelector<HTMLButtonElement>('.sidebar-toggle')!,
    close: document.querySelector<HTMLButtonElement>('[aria-label="关闭侧栏"]')!,
    canvas: document.querySelector<HTMLCanvasElement>('#canvas')!,
    storage,
  };
}

/** Resize the measured Workspace and wait for the Layout's ResizeObserver. */
async function resizeRoot(root: HTMLElement, width: number, settled: () => void) {
  await act(async () => {
    root.style.width = `${width}px`;
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
  await vi.waitFor(settled);
}

interface SidebarOptions {
  width?: number;
  storage?: ReturnType<typeof createStorage>;
  onOpenReleaseNotes?: (origin?: HTMLElement | null) => void;
  onOpenSettings?: (origin?: HTMLElement | null) => void;
  onOpenInputGuide?: (origin?: HTMLElement | null) => void;
}

function createSidebar({
  width = WIDE_WIDTH,
  storage = createStorage(),
  onOpenReleaseNotes = vi.fn(),
  onOpenSettings = vi.fn(),
  onOpenInputGuide = vi.fn(),
}: SidebarOptions = {}) {
  mountLayoutTree(width);
  act(() => {
    reactRoot = createRoot(document.querySelector('#sidebar-react-root')!);
    reactRoot.render(
      <WorkspaceLayout root={document.querySelector('#root')!} storage={storage}>
        <Sidebar
          triggerRoot={document.querySelector('#trigger-root')!}
          canvas={document.querySelector('#canvas')!}
          onOpenReleaseNotes={onOpenReleaseNotes}
          onOpenSettings={onOpenSettings}
          onOpenInputGuide={onOpenInputGuide}
        >
          <div data-testid="sidebar-children" />
        </Sidebar>
      </WorkspaceLayout>,
    );
  });
  return collectHandles(storage);
}

function createDefaultBusiness() {
  const workspace = {
    getCurrentPaperId: () => null,
    listPapers: () => new Promise<never[]>(() => {}),
  } as unknown as PaperWorkspace;
  const autosave = new AutosaveScheduler({
    saveCurrentPaper: async () => {},
    showError: () => {},
  });
  const paper = {
    animation: { getTime: () => 0, setTime: () => {} },
    exportPaperFile: () => new Uint8Array(),
    importPaperFile: async (): Promise<PaperImportResult> => ({ shaderVersionWarnings: [], shaderParameterWarnings: [] }),
    newPaper: () => {},
    newLogoPaper: () => {},
    isStrokeActive: false,
  };
  const currentPaper = new CurrentPaperSession({ paper, persistence: workspace });
  return {
    workspace,
    autosave,
    paper,
    currentPaper,
    onWorkspaceOperation: (operation: () => Promise<void>) => { void operation(); },
  };
}

function createWorkspaceArea({
  width = WIDE_WIDTH,
  storage = createStorage(),
  onOpenReleaseNotes = vi.fn(),
  onOpenSettings = vi.fn(),
  onOpenInputGuide = vi.fn(),
  business = createDefaultBusiness(),
}: {
  width?: number;
  storage?: ReturnType<typeof createStorage>;
  onOpenReleaseNotes?: () => void;
  onOpenSettings?: () => void;
  onOpenInputGuide?: () => void;
  business?: ReturnType<typeof createDefaultBusiness>;
} = {}) {
  mountLayoutTree(width);
  const root = document.querySelector<HTMLElement>('#root')!;
  act(() => {
    reactRoot = createRoot(document.querySelector('#sidebar-react-root')!);
    reactRoot.render(
      <WorkspaceLayout root={root} storage={storage}>
        <WorkspaceArea
          triggerRoot={document.querySelector('#trigger-root')!}
          canvas={document.querySelector('#canvas')!}
          onOpenReleaseNotes={onOpenReleaseNotes}
          onOpenSettings={onOpenSettings}
          onOpenInputGuide={onOpenInputGuide}
          autosave={business.autosave}
          currentPaper={business.currentPaper}
          onWorkspaceOperation={business.onWorkspaceOperation}
          paper={business.paper}
          workspace={business.workspace}
        />
      </WorkspaceLayout>,
    );
  });
  return { ...collectHandles(storage), business };
}

function expectHitTarget(element: HTMLElement) {
  const rect = element.getBoundingClientRect();
  expect(rect.width).toBeGreaterThan(0);
  expect(rect.height).toBeGreaterThan(0);
  const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
  expect(hit && (hit === element || element.contains(hit))).toBe(true);
}

function expectInsideSidebar(element: HTMLElement, sidebar: HTMLElement) {
  const rect = element.getBoundingClientRect();
  const sidebarRect = sidebar.getBoundingClientRect();
  expect(rect.left).toBeGreaterThanOrEqual(sidebarRect.left);
  expect(rect.right).toBeLessThanOrEqual(sidebarRect.right);
  expect(rect.left).toBeGreaterThanOrEqual(0);
  expect(rect.right).toBeLessThanOrEqual(window.innerWidth);
  expect(rect.top).toBeGreaterThanOrEqual(0);
  expect(rect.bottom).toBeLessThanOrEqual(window.innerHeight);
  expectHitTarget(element);
}

afterEach(() => {
  if (reactRoot) act(() => reactRoot?.unmount());
  reactRoot = undefined;
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

test('宽屏以 Dock 打开，用户收起后写入关闭偏好', () => {
  const { root, sidebarRoot, toggle, storage } = createSidebar();

  expect(root.dataset.paperMode).toBe('dock');
  expect(root.classList.contains('sidebar-open')).toBe(true);
  expect(root.classList.contains('sidebar-collapsed')).toBe(false);
  expect(sidebarRoot.dataset.mode).toBe('dock');
  expect(toggle.hidden).toBe(true);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  expect(sidebarRoot.getAttribute('aria-hidden')).toBe('false');
  expect(storage.getItem(SIDEBAR_STATE_STORAGE_KEY)).toBe(null);

  act(() => toggle.click());

  expect(root.dataset.paperMode).toBe('hidden');
  expect(root.classList.contains('sidebar-collapsed')).toBe(true);
  expect(toggle.hidden).toBe(false);
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(sidebarRoot.getAttribute('aria-hidden')).toBe('true');
  expect(storage.getItem(SIDEBAR_STATE_STORAGE_KEY)).toBe('false');
});

test('cleans layout state when the Sidebar unmounts', () => {
  const { root } = createSidebar();

  expect(root.classList.contains('sidebar-open')).toBe(true);
  expect(root.dataset.paperMode).toBe('dock');
  expect(root.dataset.sidebarOpen).toBe('true');

  act(() => {
    reactRoot?.unmount();
    reactRoot = undefined;
  });

  expect(root.classList.contains('sidebar-open')).toBe(false);
  expect(root.classList.contains('sidebar-collapsed')).toBe(false);
  expect(root.dataset.paperMode).toBeUndefined();
  expect(root.dataset.layerMode).toBeUndefined();
  expect(root.dataset.sidebarOpen).toBeUndefined();
  expect(root.style.getPropertyValue('--paper-dock-space')).toBe('');
});

test('renders the branded three-section sidebar and GitHub repository link', () => {
  createWorkspaceArea();

  // The wordmark is the app menu's trigger; it is not a title that
  // happens to have an icon beside it.
  const trigger = document.querySelector<HTMLElement>('.sidebar-header-menu')!;
  expect(trigger.querySelector('.sidebar-header-wordmark')?.textContent).toBe('-1paper');
  expect(document.querySelector('.sidebar-header h2')).toBeNull();
  expect(document.querySelector('.sidebar-content .paper-list-panel')).not.toBeNull();
  const repositoryLink = document.querySelector<HTMLAnchorElement>('.sidebar-footer a')!;
  expect(repositoryLink.href).toBe('https://github.com/fqmoon/n1paper');
  expect(repositoryLink.target).toBe('_blank');
  expect(repositoryLink.rel).toBe('noreferrer');
  expect(repositoryLink.getAttribute('aria-label')).toBe('在 GitHub 查看 -1paper 仓库');
  expect(repositoryLink.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
});

test('renders the Sidebar children inside the content section', () => {
  createSidebar();

  expect(document.querySelector('.sidebar-content [data-testid="sidebar-children"]')).not.toBeNull();
});

test('renders icon-only controls with accessible labels', () => {
  const { toggle, close } = createSidebar({ width: NARROW_WIDTH });

  expect(close.textContent?.trim()).toBe('');
  expect(close.getAttribute('aria-label')).toBe('关闭侧栏');
  expect(close.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  expect(toggle.textContent?.trim()).toBe('');
  expect(toggle.getAttribute('aria-label')).toBe('打开侧栏');
  expect(toggle.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  const settings = document.querySelector<HTMLButtonElement>('[aria-label="打开设置"]')!;
  expect(settings.textContent?.trim()).toBe('');
  expect(settings.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
});

test('the header wordmark and its icon press as one target', async () => {
  createSidebar();

  const trigger = document.querySelector<HTMLButtonElement>('.sidebar-header-menu')!;
  const wordmark = trigger.querySelector<HTMLElement>('.sidebar-header-wordmark')!;
  const word = wordmark.getBoundingClientRect();
  const icon = trigger.querySelector('svg')!.getBoundingClientRect();
  const surface = trigger.getBoundingClientRect();

  // The press surface spans the name, the gap and the icon, and the name keeps
  // the left edge the header's padding gives it.
  expect(surface.left).toBeCloseTo(word.left - 7, 0);
  expect(surface.right).toBeCloseTo(icon.right + 7, 0);
  expect(Math.round(word.left)).toBe(16);
  // Geometry that the shared Button classes would otherwise keep at their own
  // defaults: the header's own height, and a gap small enough to read as one item.
  const style = getComputedStyle(trigger);
  expect([style.height, style.gap]).toEqual(['32px', '8px']);
  // The icon is decoration for the name, so it is quieter than it. Only its own
  // color changes; the shared Button still owns hover, press, expanded and focus.
  expect(getComputedStyle(trigger.querySelector('svg')!).color).toBe('rgba(64, 73, 88, 0.62)');
  expect(getComputedStyle(wordmark).color).toBe('rgb(34, 40, 51)');
  const middle = word.top + word.height / 2;
  for (const x of [word.left + 2, (word.right + icon.left) / 2, icon.left + icon.width / 2]) {
    const hit = document.elementFromPoint(x, middle);
    expect(hit !== null && trigger.contains(hit)).toBe(true);
  }

  // Pressing the name is the same press as tapping the icon.
  await act(async () => wordmark.click());
  await vi.waitFor(() => expect(document.querySelector('[role="menu"]')).not.toBeNull());
});

test.each([
  { input: 'mouse', width: NARROW_WIDTH },
  { input: 'touch', width: NARROW_WIDTH },
  { input: 'mouse', width: WIDE_WIDTH },
  { input: 'touch', width: WIDE_WIDTH },
])('opens from the corner gutter with $input at width $width without Canvas input', async ({ input, width }) => {
  const { root, toggle, close, canvas } = createSidebar({ width, storage: createStorage('false') });
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
  const canvasInput = vi.fn();
  canvas.addEventListener('pointerdown', canvasInput);
  const rect = toggle.getBoundingClientRect();
  expect([rect.left, rect.top, rect.width, rect.height]).toEqual([16, 16, 32, 32]);
  for (const [x, y] of [[0, 0], [8, 32], [32, 8], [60, 32], [32, 60], [60, 60]]) {
    expect(document.elementFromPoint(x!, y!)).toBe(toggle);
  }
  expect(document.elementFromPoint(66, 32)).toBe(canvas);
  expect(document.elementFromPoint(32, 66)).toBe(canvas);

  await act(async () => {
    if (input === 'mouse') {
      await cdp().send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 });
      await cdp().send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 1, y: 1, button: 'left', buttons: 1, clickCount: 1 });
    } else {
      await cdp().send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 1, y: 1 }] });
    }
  });
  try {
    expect(root.dataset.paperMode).toBe('hidden');
    expect(toggle.hasAttribute('data-pressing')).toBe(true);
    await act(async () => {
      if (input === 'mouse') {
        await cdp().send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5, button: 'left', buttons: 1 });
      } else {
        await cdp().send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 5, y: 5 }] });
      }
    });
    expect(toggle.hasAttribute('data-pressing')).toBe(true);
  } finally {
    if (input === 'mouse') {
      await act(async () => {
        await cdp().send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 5, y: 5, button: 'left', buttons: 0, clickCount: 1 });
      });
    } else {
      await endTouch();
    }
  }
  expect(root.dataset.paperMode).toBe(width === WIDE_WIDTH ? 'dock' : 'overlay');
  expect(document.activeElement).toBe(close);
  expect(canvasInput).not.toHaveBeenCalled();
});

test('英文界面下应用菜单按英文取词，项目地址仍是外链', async () => {
  try {
    // The language is a startup parameter: setting it here is the path a reload takes.
    initLocale(null, ['en-US']);
    createSidebar();
    const trigger = document.querySelector<HTMLButtonElement>('.sidebar-header-menu')!;
    expect(trigger.getAttribute('aria-label')).toBe('-1paper app menu');
    await act(async () => trigger.click());
    const content = await vi.waitFor(() => {
      const found = document.querySelector<HTMLElement>('[role="menu"][data-open]');
      expect(found).not.toBeNull();
      return found!;
    });
    expect(content.getAttribute('aria-label')).toBe('App menu');
    expect(Array.from(content.querySelectorAll<HTMLElement>('[role="menuitem"]')).map((item) => item.textContent))
      .toEqual(['Release Notes', 'Input Guide', 'Project link']);
    const repository = content.querySelector<HTMLAnchorElement>('a[role="menuitem"]')!;
    expect(repository.getAttribute('aria-label')).toBe('Open the -1paper project on GitHub');
    expect(repository.getAttribute('target')).toBe('_blank');
  } finally {
    initLocale(null, ['zh-CN']);
  }
});

test('the header app menu lists its entries and passes its trigger as origin', async () => {
  const onOpenSettings = vi.fn();
  const onOpenReleaseNotes = vi.fn<(origin?: HTMLElement | null) => void>();
  const onOpenInputGuide = vi.fn<(origin?: HTMLElement | null) => void>();
  createSidebar({ onOpenReleaseNotes, onOpenSettings, onOpenInputGuide });

  // Both entries describe this build rather than the Paper, so they share one
  // menu. Each press must also name the trigger as the dialog's origin, and the
  // menu must be able to reopen right after an entry was chosen.
  for (const label of ['版本说明', '操作说明'] as const) {
    onOpenReleaseNotes.mockClear();
    onOpenInputGuide.mockClear();
    await act(async () => document.querySelector<HTMLButtonElement>('.sidebar-header-menu')!.click());
    const items = await vi.waitFor(() => {
      const found = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]'));
      expect(found.map((item) => item.textContent)).toEqual(['版本说明', '操作说明', '项目地址']);
      return found;
    });
    const action = label === '版本说明' ? onOpenReleaseNotes : onOpenInputGuide;
    const other = label === '版本说明' ? onOpenInputGuide : onOpenReleaseNotes;
    await act(async () => items.find((item) => item.textContent === label)!.click());
    // The action runs inside the press, so the dialog it opens records the
    // trigger rather than an item inside the leaving popup.
    await vi.waitFor(() => expect(action).toHaveBeenCalledOnce());
    expect(action.mock.calls[0]?.[0]).toBe(document.querySelector('.sidebar-header-menu'));
    expect(other).not.toHaveBeenCalled();
  }
  expect(onOpenSettings).not.toHaveBeenCalled();

  // The repository leaves the app, so it is a link rather than a menu action: it
  // opens in a new tab and never reaches the origin contract used above.
  await act(async () => document.querySelector<HTMLButtonElement>('.sidebar-header-menu')!.click());
  const repository = await vi.waitFor(() => {
    const found = Array.from(document.querySelectorAll<HTMLAnchorElement>('a[role="menuitem"]'));
    expect(found).toHaveLength(1);
    return found[0]!;
  });
  expect(repository.getAttribute('href')).toBe(GITHUB_REPOSITORY_URL);
  expect(repository.getAttribute('target')).toBe('_blank');
  // The mark carries the site; the name carries it again for readers who cannot
  // see the mark, so this stays independent of the visible word.
  expect(repository.getAttribute('aria-label')).toBe('在 GitHub 打开 -1paper 项目');
  // Two icons, one job each: the leading mark names the site, the trailing one
  // says the press leaves the app.
  expect(repository.querySelector(':scope > svg[aria-hidden="true"] ~ svg')).not.toBeNull();
});

test('the footer settings button opens settings directly and passes itself as origin', async () => {
  const onOpenSettings = vi.fn<(origin?: HTMLElement | null) => void>();
  const onOpenReleaseNotes = vi.fn();
  createSidebar({ onOpenReleaseNotes, onOpenSettings });

  const settings = document.querySelector<HTMLButtonElement>('[aria-label="打开设置"]')!;
  await act(async () => settings.click());
  expect(onOpenSettings).toHaveBeenCalledOnce();
  // An event object here would silently fail the host's `isConnected` check and
  // leave focus resolution to the primitive's own default.
  expect(onOpenSettings.mock.calls[0]?.[0]).toBe(settings);
  expect(onOpenReleaseNotes).not.toHaveBeenCalled();
});

test('Escape closes the header menu before the Overlay Sidebar', async () => {
  const { root, toggle } = createSidebar({ width: NARROW_WIDTH });
  act(() => toggle.click());
  expect(root.dataset.paperMode).toBe('overlay');

  await act(async () => document.querySelector<HTMLButtonElement>('.sidebar-header-menu')!.click());
  await vi.waitFor(() => expect(document.querySelector('[role="menu"]')).not.toBeNull());

  act(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true })));
  await vi.waitFor(() => expect(document.querySelector('[role="menu"]')).toBeNull());
  expect(root.dataset.paperMode).toBe('overlay');

  act(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true })));
  expect(root.dataset.paperMode).toBe('hidden');
});

test('a real Canvas press closes the header menu and leaves the Overlay Sidebar open', async () => {
  const { canvas, root, storage, toggle } = createSidebar({ width: NARROW_WIDTH });
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
  const canvasInput = vi.fn();
  canvas.addEventListener('pointerdown', canvasInput);
  act(() => toggle.click());
  expect(storage.getItem(SIDEBAR_STATE_STORAGE_KEY)).toBe('true');

  await act(async () => document.querySelector<HTMLButtonElement>('.sidebar-header-menu')!.click());
  await vi.waitFor(() => expect(document.querySelector('[role="menu"]')).not.toBeNull());

  // A real press, not a synthetic event on the Canvas element: the menu's own
  // layer has to be what stops it. The press that closes a menu closes only the
  // menu — the Sidebar stays open and needs a press of its own.
  const rect = canvas.getBoundingClientRect();
  const x = rect.right - 20;
  const y = rect.top + rect.height / 2;
  expect(document.elementFromPoint(x, y)).not.toBe(canvas);
  await act(async () => {
    await cdp().send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await cdp().send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  });
  expect(root.dataset.paperMode).toBe('overlay');
  expect(storage.getItem(SIDEBAR_STATE_STORAGE_KEY)).toBe('true');
  expect(canvasInput).not.toHaveBeenCalled();
  await vi.waitFor(() => expect(document.querySelector('[role="menu"]')).toBeNull());
});

test('a real Canvas press closes the header menu without reaching the Canvas in the Dock layout', async () => {
  const { canvas, root } = createSidebar();
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
  const canvasInput = vi.fn();
  canvas.addEventListener('pointerdown', canvasInput);
  expect(root.dataset.paperMode).toBe('dock');

  await act(async () => document.querySelector<HTMLButtonElement>('.sidebar-header-menu')!.click());
  await vi.waitFor(() => expect(document.querySelector('[role="menu"]')).not.toBeNull());

  const rect = canvas.getBoundingClientRect();
  // The wide fixture is laid out at 1200px regardless of the browser viewport,
  // so the press has to be clamped into what is actually on screen.
  const x = Math.min(rect.right - 20, window.innerWidth - 20);
  const y = Math.min(rect.top + rect.height / 2, window.innerHeight - 20);
  expect(document.elementFromPoint(x, y)).not.toBe(canvas);
  await act(async () => {
    await cdp().send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await cdp().send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  });

  // No stroke: a Dock Sidebar never closes on a Canvas press, so an unblocked
  // press here used to leave a mark on the page.
  expect(root.dataset.paperMode).toBe('dock');
  expect(canvasInput).not.toHaveBeenCalled();
  await vi.waitFor(() => expect(document.querySelector('[role="menu"]')).toBeNull());
});

test('uses the React trigger and close control for a narrow overlay', () => {
  const { root, sidebarRoot, toggle, close } = createSidebar({ width: NARROW_WIDTH });

  expect(root.dataset.paperMode).toBe('hidden');
  expect(toggle.hidden).toBe(false);

  act(() => toggle.click());
  expect(root.dataset.paperMode).toBe('overlay');
  expect(sidebarRoot.dataset.mode).toBe('overlay');
  expect(document.activeElement).toBe(close);

  act(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true })));
  expect(root.dataset.paperMode).toBe('hidden');
  expect(document.activeElement).toBe(toggle);
});

test('starts closed on a narrow Workspace even when a wide preference was saved', () => {
  const storage = createStorage('true');
  const { root, sidebarRoot, toggle } = createSidebar({ width: NARROW_WIDTH, storage });

  expect(root.dataset.paperMode).toBe('hidden');
  expect(root.classList.contains('sidebar-collapsed')).toBe(true);
  expect(sidebarRoot.getAttribute('aria-hidden')).toBe('true');
  expect(toggle.hidden).toBe(false);
  expect(storage.getItem(SIDEBAR_STATE_STORAGE_KEY)).toBe('true');
});

test('shrinking the Workspace keeps the open intent as an overlay without rewriting the preference', async () => {
  const { root, sidebarRoot, toggle, storage } = createSidebar();

  expect(root.dataset.paperMode).toBe('dock');
  expect(toggle.hidden).toBe(true);

  await resizeRoot(root, NARROW_WIDTH, () => expect(root.dataset.paperMode).toBe('overlay'));

  expect(root.classList.contains('sidebar-open')).toBe(true);
  expect(root.dataset.sidebarOpen).toBe('true');
  expect(sidebarRoot.dataset.mode).toBe('overlay');
  expect(sidebarRoot.getAttribute('aria-hidden')).toBe('false');
  expect(toggle.hidden).toBe(true);
  expect(storage.getItem(SIDEBAR_STATE_STORAGE_KEY)).toBe(null);

  await resizeRoot(root, WIDE_WIDTH, () => expect(root.dataset.paperMode).toBe('dock'));

  expect(sidebarRoot.dataset.mode).toBe('dock');
  expect(storage.getItem(SIDEBAR_STATE_STORAGE_KEY)).toBe(null);
});

test('an explicit close is not restored by growing the Workspace again', async () => {
  const storage = createStorage();
  const { root, toggle } = createSidebar({ width: NARROW_WIDTH, storage });

  act(() => toggle.click());
  expect(root.dataset.paperMode).toBe('overlay');
  expect(storage.getItem(SIDEBAR_STATE_STORAGE_KEY)).toBe('true');

  act(() => toggle.click());
  expect(root.dataset.paperMode).toBe('hidden');
  expect(storage.getItem(SIDEBAR_STATE_STORAGE_KEY)).toBe('false');

  await resizeRoot(root, WIDE_WIDTH, () => expect(root.dataset.paperMode).toBe('hidden'));

  expect(root.classList.contains('sidebar-collapsed')).toBe(true);
  expect(toggle.hidden).toBe(false);
  expect(storage.getItem(SIDEBAR_STATE_STORAGE_KEY)).toBe('false');
});

test('manual overlay operations record the Paper intent in storage', () => {
  const storage = createStorage();
  const { root, toggle } = createSidebar({ width: NARROW_WIDTH, storage });

  expect(storage.getItem(SIDEBAR_STATE_STORAGE_KEY)).toBe(null);

  act(() => toggle.click());
  expect(root.dataset.paperMode).toBe('overlay');
  expect(storage.getItem(SIDEBAR_STATE_STORAGE_KEY)).toBe('true');

  act(() => document.querySelector<HTMLButtonElement>('[aria-label="关闭侧栏"]')!.click());
  expect(root.dataset.paperMode).toBe('hidden');
  expect(storage.getItem(SIDEBAR_STATE_STORAGE_KEY)).toBe('false');

  act(() => toggle.click());
  expect(root.dataset.paperMode).toBe('overlay');
  expect(storage.getItem(SIDEBAR_STATE_STORAGE_KEY)).toBe('true');
});

test('the first overlay Canvas pointerdown only dismisses the Sidebar and records a close', () => {
  const storage = createStorage();
  const { canvas, toggle, root } = createSidebar({ width: NARROW_WIDTH, storage });
  const canvasInputListener = vi.fn();
  canvas.addEventListener('pointerdown', canvasInputListener);
  act(() => toggle.click());
  expect(storage.getItem(SIDEBAR_STATE_STORAGE_KEY)).toBe('true');

  const event = new PointerEvent('pointerdown', { bubbles: true, cancelable: true });
  act(() => canvas.dispatchEvent(event));

  expect(event.defaultPrevented).toBe(true);
  expect(canvasInputListener).not.toHaveBeenCalled();
  expect(root.dataset.paperMode).toBe('hidden');
  expect(storage.getItem(SIDEBAR_STATE_STORAGE_KEY)).toBe('false');
});

test.each([3, 4])('closes the narrow Sidebar without suppressing mouse events for side button %s', (button) => {
  const { canvas, toggle, root } = createSidebar({ width: NARROW_WIDTH });
  const canvasInputListener = vi.fn();
  canvas.addEventListener('pointerdown', canvasInputListener);
  act(() => toggle.click());

  const event = new PointerEvent('pointerdown', { pointerType: 'mouse', button, bubbles: true, cancelable: true });
  act(() => canvas.dispatchEvent(event));

  expect(root.dataset.paperMode).toBe('hidden');
  expect(canvasInputListener).not.toHaveBeenCalled();
  expect(event.defaultPrevented).toBe(false);
});

test('does not intercept Canvas input in the wide Dock layout', () => {
  const { canvas, root } = createSidebar();
  const canvasInputListener = vi.fn();
  canvas.addEventListener('pointerdown', canvasInputListener);

  expect(root.dataset.paperMode).toBe('dock');
  const event = new PointerEvent('pointerdown', { bubbles: true, cancelable: true });
  act(() => canvas.dispatchEvent(event));

  expect(event.defaultPrevented).toBe(false);
  expect(canvasInputListener).toHaveBeenCalledOnce();
});

test('a responsive resize neither fires Canvas input nor disables the Sidebar transition', async () => {
  const { root, sidebarRoot, canvas } = createSidebar();
  const canvasInputListener = vi.fn();
  canvas.addEventListener('pointerdown', canvasInputListener);

  expect(root.dataset.paperMode).toBe('dock');
  await resizeRoot(root, NARROW_WIDTH, () => expect(root.dataset.paperMode).toBe('overlay'));

  expect(root.classList.contains('sidebar-open')).toBe(true);
  expect(canvasInputListener).not.toHaveBeenCalled();
  expect(sidebarRoot.style.transition).toBe('');
});

test('falls back safely when sidebar storage is unavailable', () => {
  const failingStorage = {
    getItem: () => { throw new Error('storage unavailable'); },
    setItem: () => { throw new Error('storage unavailable'); },
  };
  const { toggle, root } = createSidebar({ storage: failingStorage });

  expect(root.dataset.paperMode).toBe('dock');
  expect(() => act(() => toggle.click())).not.toThrow();
  expect(root.dataset.paperMode).toBe('hidden');
});

test('fits the open narrow Sidebar and its controls inside the 360px app layout', async () => {
  const originalViewport = { width: window.innerWidth, height: window.innerHeight };
  try {
    await page.viewport(360, 800);
    const { root, sidebarRoot, toggle, close } = createWorkspaceArea({ width: NARROW_WIDTH });
    const shellRect = root.getBoundingClientRect();
    expect(shellRect.width).toBe(360);
    expect(shellRect.height).toBe(800);
    expect(toggle.hidden).toBe(false);
    expectHitTarget(toggle);

    act(() => toggle.click());
    await vi.waitFor(() => expect(sidebarRoot.getBoundingClientRect().right).toBeCloseTo(281, 0));
    expect(root.dataset.paperMode).toBe('overlay');
    expectInsideSidebar(close, sidebarRoot);

    const create = Array.from(sidebarRoot.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent?.trim() === '新建')!;
    const workspaceMenu = sidebarRoot.querySelector<HTMLButtonElement>('[aria-label="Workspace 菜单"]')!;
    const repository = sidebarRoot.querySelector<HTMLAnchorElement>('.sidebar-footer a')!;
    const settings = sidebarRoot.querySelector<HTMLButtonElement>('[aria-label="打开设置"]')!;
    const infoMenu = sidebarRoot.querySelector<HTMLButtonElement>('.sidebar-header-menu')!;
    [create, workspaceMenu, repository, settings, infoMenu].forEach((control) => expectInsideSidebar(control, sidebarRoot));

    act(() => close.click());
    await vi.waitFor(() => expect(sidebarRoot.getBoundingClientRect().right).toBeCloseTo(0, 0));
    expect(toggle.hidden).toBe(false);
    expectHitTarget(toggle);
  } finally {
    await page.viewport(originalViewport.width, originalViewport.height);
  }
});

test('loads and operates on Papers through the WorkspaceArea', async () => {
  let currentPaperId = 'one';
  const papers = [
    { id: 'one', name: 'One', bytes: new Uint8Array([1]) },
    { id: 'two', name: 'Two', bytes: new Uint8Array([2]) },
  ];
  const workspace = {
    getCurrentPaperId: () => currentPaperId,
    listPapers: async () => papers.map(({ id, name }) => ({ id, name })),
    loadPaper: async (id: string) => papers.find((paper) => paper.id === id)!.bytes,
    setCurrentPaper: async (id: string) => { currentPaperId = id; },
    createPaper: async (bytes: Uint8Array) => {
      papers.push({ id: 'three', name: 'Three', bytes: new Uint8Array(bytes) });
      currentPaperId = 'three';
      return { id: 'three', name: 'Three' };
    },
    renamePaper: async (id: string, name: string) => {
      papers.find((paper) => paper.id === id)!.name = name;
    },
    deletePaper: async (id: string) => {
      papers.splice(papers.findIndex((paper) => paper.id === id), 1);
      currentPaperId = 'two';
      return currentPaperId;
    },
  } as unknown as PaperWorkspace;
  const autosave = new AutosaveScheduler({ saveCurrentPaper: async () => {}, showError: () => {} });
  const paper = { animation: { getTime: () => 0, setTime: () => {} }, exportPaperFile: () => new Uint8Array(), importPaperFile: async (): Promise<PaperImportResult> => ({ shaderVersionWarnings: [], shaderParameterWarnings: [] }), newPaper: () => {}, newLogoPaper: () => {}, isStrokeActive: false };
  const currentPaper = new CurrentPaperSession({ paper, persistence: workspace });
  currentPaper.bind('one');
  const flush = vi.spyOn(autosave, 'flush');
  createWorkspaceArea({
    business: {
      workspace,
      autosave,
      paper,
      currentPaper,
      onWorkspaceOperation: (operation: () => Promise<void>) => { void operation(); },
    },
  });

  await act(async () => { await Promise.resolve(); });

  const paperButtons = document.querySelectorAll<HTMLButtonElement>('[data-paper-id]');
  expect(Array.from(paperButtons).map((button) => button.textContent)).toEqual(['One', 'Two']);
  expect(paperButtons[0].getAttribute('aria-current')).toBe('true');

  act(() => paperButtons[1].click());
  await act(async () => { await Promise.resolve(); });
  expect(document.querySelector('[data-paper-id="two"]')?.getAttribute('aria-current')).toBe('true');

  const create = Array.from(document.querySelectorAll<HTMLButtonElement>('button'))
    .find((button) => button.textContent === '新建');
  act(() => create?.click());
  await act(async () => { await Promise.resolve(); });
  expect(document.querySelector('[data-paper-id="three"]')?.getAttribute('aria-current')).toBe('true');

  act(() => document.querySelector<HTMLButtonElement>('[aria-label="Three 的菜单"]')?.click());
  const rename = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]'))
    .find((button) => button.textContent === '重命名');
  act(() => rename?.click());
  const input = document.querySelector<HTMLInputElement>('[aria-label="重命名 Three"]')!;
  const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  act(() => {
    valueSetter?.call(input, 'Renamed');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
  await act(async () => { await Promise.resolve(); });
  expect(document.querySelector('[data-paper-id="three"]')?.textContent).toBe('Renamed');

  act(() => document.querySelector<HTMLButtonElement>('[aria-label="Renamed 的菜单"]')?.click());
  const remove = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]'))
    .find((button) => button.textContent === '删除');
  act(() => remove?.click());
  const confirm = Array.from(document.querySelectorAll<HTMLButtonElement>('button'))
    .find((button) => button.textContent === '确认' && button.closest('[role="alertdialog"]'));
  act(() => confirm?.click());
  await act(async () => { await Promise.resolve(); });
  expect(document.querySelector('[data-paper-id="three"]')).toBeNull();
  expect(document.querySelector('[data-paper-id="two"]')?.getAttribute('aria-current')).toBe('true');
  expect(flush).toHaveBeenCalledTimes(4);
});

test('输入能力：顶栏应用菜单与 footer 入口无触摸 Hover 残留，关闭后入口可继续打开', async () => {
  const onOpenSettings = vi.fn();
  const handles = createSidebar({ onOpenSettings });
  const infoMenu = document.querySelector<HTMLButtonElement>('.sidebar-header-menu')!;
  const settings = document.querySelector<HTMLButtonElement>('[aria-label="打开设置"]')!;
  const link = document.querySelector<HTMLAnchorElement>('.sidebar-footer a')!;
  await expectInputHover(link);
  await expectInputHover(settings);
  await expectInputHover(handles.close);
  const before = await expectInputHover(infoMenu);
  await tap(infoMenu);
  await vi.waitFor(() => expect(document.querySelector('[role="menu"]')).not.toBeNull());
  act(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true })));
  await vi.waitFor(() => expect(document.querySelector('[role="menu"]')).toBeNull());
  await tap(settings);
  await vi.waitFor(() => expect(onOpenSettings).toHaveBeenCalledOnce());
  if (!hasMouseHover()) expect(feedbackColors(infoMenu)).toEqual(before);
  await tap(handles.close);
  expect(handles.toggle.hidden).toBe(false);
  await tap(handles.toggle);
  expect(handles.toggle.hidden).toBe(true);
});

test('英文界面下侧栏外壳按英文取词', () => {
  try {
    // The language is a startup parameter: fixing it here is the path a reload takes.
    initLocale(null, ['en-US']);
    // Collected handles look the shell up by its Chinese names, so they are not used
    // here; the classes below are the geometry's own names, which no language moves.
    // The narrowest width where the Paper sidebar still docks: English is the longer language here.
    createSidebar({ width: NARROW_WIDTH });
    const sidebar = document.querySelector<HTMLElement>('#sidebar')!;
    expect(sidebar.getAttribute('aria-label')).toBe('Workspace sidebar');
    expect(document.querySelector<HTMLButtonElement>('.sidebar-header-close')!.getAttribute('aria-label')).toBe('Close sidebar');
    const toggle = document.querySelector<HTMLButtonElement>('.sidebar-toggle')!;
    // Narrow enough that the Paper sidebar starts hidden, so both wordings show up here.
    expect(toggle.getAttribute('aria-label')).toBe('Open sidebar');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelector<HTMLAnchorElement>('.sidebar-footer a')!.getAttribute('aria-label'))
      .toBe('View the -1paper repository on GitHub');
    expect(document.querySelectorAll<HTMLButtonElement>('.sidebar-footer button')[0]!.getAttribute('aria-label'))
      .toBe('Open settings');

    // The two sidebars keep their own wording: this one collapses, the Layer sidebar closes.
    act(() => toggle.click());
    expect(toggle.getAttribute('aria-label')).toBe('Collapse sidebar');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const chrome = [sidebar, ...sidebar.querySelectorAll('.sidebar-header, .sidebar-footer')];
    for (const element of chrome) expect(element.textContent).not.toMatch(/[一-龥]/);
    // Measured, not assumed: these labels are icon-only, so the shell can only fail
    // by the header or footer running out of width.
    for (const region of sidebar.querySelectorAll<HTMLElement>('.sidebar-header, .sidebar-footer')) {
      expect(region.scrollWidth).toBeLessThanOrEqual(region.clientWidth);
    }
  } finally {
    initLocale(null, ['zh-CN']);
  }
});
