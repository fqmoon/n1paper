// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { N1Paper } from 'n1paper';
import './style.css';
import { APP_VERSION } from './app-version';
import { RELEASE_NOTES_VERSION_STORAGE_KEY } from './release-notes/previous-version';
import { APP_MENU_LABEL } from './sidebar/app-menu';
import { SIDEBAR_STATE_STORAGE_KEY } from './sidebar/sidebar';
import { initLocale, t } from './i18n/i18n';
import { detectPrimaryPanModifier } from './input/canvas-input';
import { CurrentPaperSession } from './paper-workspace/current-paper-session';
import { ShaderTemplateLibraryDialog, type ShaderTemplateLibraryDialogProps } from './template-library';

const mocks = vi.hoisted(() => {
  const counters = {
    useAppRuntime: 0,
    canvasRenders: 0,
    canvasMounts: 0,
    canvasUnmounts: 0,
    panelRenders: 0,
  };
  const initialPaperNames = ['One', 'Two', 'Three', ...Array.from({ length: 21 }, (_, index) => `Paper ${index + 4}`)];
  let paperNames = [...initialPaperNames];
  const parameterDefinitions: never[] = [];
  const parameterValues = {};

  const material = {
    getShaderApiVersion: () => 3 as const,
    getShaderSource: () => 'test shader',
    setShaderSource: vi.fn(async () => undefined),
    getShaderMetadata: () => ({ acceptStrokes: true }),
    getParameterDefinitions: () => parameterDefinitions,
    getParameterValues: () => parameterValues,
    setParameter: vi.fn(),
    isUsingFallbackPipeline: () => false,
    getShaderCompilationDiagnostics: () => [],
    getShaderParameterWarnings: () => [],
  };
  const makeLayer = (id: string) => ({
    id,
    enabled: true,
    setEnabled: vi.fn(),
    clear: vi.fn(() => false),
    getBrushMaterial: () => material,
  });
  const layers = [makeLayer('layer-1'), makeLayer('layer-2')];
  let activeLayer = layers[0];

  const paper = {
    layers: {
      items: layers,
      get active() { return activeLayer; },
      activate: vi.fn((layer: (typeof layers)[number]) => { activeLayer = layer; }),
      add: vi.fn(),
      duplicate: vi.fn(async () => layers[0]),
      remove: vi.fn(),
      move: vi.fn(() => true),
    },
    get activeBrush() { return { baseWidth: 0.02 }; },
    setBrush: vi.fn(),
    canUndo: false,
    canRedo: false,
    undo: vi.fn(),
    redo: vi.fn(),
    viewLinked: true,
    setViewLinked: vi.fn(),
    getShaderFallbackLayers: () => [],
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    exportPaperFile: vi.fn(() => new Uint8Array([1, 2, 3])),
    importPaperFile: vi.fn(async () => ({ shaderVersionWarnings: [], shaderParameterWarnings: [] })),
    newPaper: vi.fn(async () => undefined),
    animation: { getTime: () => 0, setTime: vi.fn(), setFrameRate: vi.fn() },
    requestRender: vi.fn(),
    resize: vi.fn(),
    isStrokeActive: false,
  };

  const workspace = {
    initialize: vi.fn(async () => null),
    listPapers: vi.fn(async () => paperNames.map((name, index) => ({ id: `paper-${index + 1}`, name }))),
    loadPaper: vi.fn(async () => new Uint8Array()),
    setCurrentPaper: vi.fn(async () => undefined),
    savePaper: vi.fn(async () => undefined),
    createPaper: vi.fn(async () => ({ id: 'paper-new' })),
    renamePaper: vi.fn(async (id: string, name: string) => {
      const index = Number(id.split('-')[1]) - 1;
      if (index >= 0 && index < paperNames.length) paperNames[index] = name;
    }),
    movePaperToTop: vi.fn(async () => undefined),
    deletePaper: vi.fn(async () => null),
    clear: vi.fn(async () => undefined),
  };

  return {
    counters,
    material,
    layers,
    paper,
    workspace,
    create: vi.fn(async () => paper),
    runtime: { current: null as unknown },
    runWorkspaceOperation: async (operation: () => Promise<void>) => { await operation(); },
    reset() {
      counters.useAppRuntime = 0;
      counters.canvasRenders = 0;
      counters.canvasMounts = 0;
      counters.canvasUnmounts = 0;
      counters.panelRenders = 0;
      activeLayer = layers[0];
      layers[0].enabled = true;
      layers[1].enabled = true;
      paperNames = [...initialPaperNames];
    },
  };
});

vi.mock('n1paper', async (importOriginal) => {
  const actual = await importOriginal<typeof import('n1paper')>();
  return {
    ...actual,
    Brush: class Brush {
      baseWidth: number;
      constructor(options?: { baseWidth?: number }) {
        this.baseWidth = options?.baseWidth ?? 0.008;
      }
    },
    N1Paper: { version: 'test', create: mocks.create },
  };
});

// The composition root must see one stable ready runtime for the whole test.
vi.mock('./app-runtime', () => ({
  useAppRuntime: vi.fn(() => {
    mocks.counters.useAppRuntime++;
    return mocks.runtime.current;
  }),
}));

vi.mock('./paper-editor/paper-canvas', async () => {
  const React = await import('react');
  return {
    PaperCanvas: React.forwardRef(function MockPaperCanvas(
      { onCanvasReady, paper }: { onCanvasReady(canvas: HTMLCanvasElement): void; paper?: unknown },
      ref,
    ) {
      mocks.counters.canvasRenders++;
      const canvasRef = React.useRef<HTMLCanvasElement>(null);
      React.useImperativeHandle(ref, () => ({ endActiveStroke: () => undefined }), []);
      React.useEffect(() => {
        mocks.counters.canvasMounts++;
        return () => { mocks.counters.canvasUnmounts++; };
      }, []);
      React.useEffect(() => {
        if (canvasRef.current) onCanvasReady(canvasRef.current);
      }, [onCanvasReady]);
      return React.createElement('canvas', {
        ref: canvasRef,
        id: 'webgpu-canvas',
        'data-testid': 'paper-canvas',
        'data-paper-bound': String(paper !== undefined),
      });
    }),
  };
});

// Keep the real PaperListPanel behavior; only count its renders.
vi.mock('./paper-list-panel/paper-list-panel', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./paper-list-panel/paper-list-panel')>();
  const React = await import('react');
  return {
    ...actual,
    PaperListPanel: (props: Parameters<typeof actual.PaperListPanel>[0]) => {
      mocks.counters.panelRenders++;
      return React.createElement(actual.PaperListPanel, props);
    },
  };
});

vi.mock('./templates/shader-template-manager', () => ({
  ShaderTemplateManager: class ShaderTemplateManager {},
}));

import { App, type AppTemplateStore } from './app';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let appStore: AppTemplateStore | undefined;

beforeEach(() => {
  mocks.reset();
  window.localStorage.removeItem(SIDEBAR_STATE_STORAGE_KEY);
  // Mounting the real App would otherwise announce this build's notes in the
  // first test that reaches `ready`, covering pointer and focus assertions.
  window.localStorage.setItem(RELEASE_NOTES_VERSION_STORAGE_KEY, APP_VERSION);
  const currentPaper = new CurrentPaperSession({
    paper: mocks.paper,
    persistence: mocks.workspace,
  });
  currentPaper.bind('paper-1');
  const autosave = {
    flush: vi.fn(async () => undefined),
    requestAutoSave: vi.fn(),
    discardPending: vi.fn(),
    waitForIdle: vi.fn(async () => undefined),
  };
  mocks.runtime.current = {
    paper: mocks.paper,
    workspaceSession: { workspace: mocks.workspace, autosave, currentPaper },
    paperLoadState: 'ready',
    deviceLost: false,
    deviceLostSaveState: null,
    error: '',
    loading: false,
    isPaperReady: () => true,
    runWorkspaceOperation: mocks.runWorkspaceOperation,
    onPaperLoaded: vi.fn(),
    onPaperLoadFailed: vi.fn(),
    reportError: vi.fn(),
    loadedPaper: { result: { shaderVersionWarnings: [], shaderParameterWarnings: [] } },
  };
});

afterEach(() => {
  if (root) act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
  window.localStorage.removeItem(SIDEBAR_STATE_STORAGE_KEY);
  window.localStorage.removeItem(RELEASE_NOTES_VERSION_STORAGE_KEY);
  vi.clearAllMocks();
});

function makeStore(): AppTemplateStore {
  return {
    initialize: vi.fn(async () => []),
    listTemplates: vi.fn(() => []),
    createTemplate: vi.fn(async (draft) => ({ uuid: 'created-1', source: 'user' as const, ...draft })),
    renameTemplate: vi.fn(async () => ({ uuid: 'renamed-1', source: 'user' as const, name: '', shaderSource: '', shaderApiVersion: 3 })),
    deleteTemplate: vi.fn(async () => undefined),
  };
}

async function clickButton(element: Element | null | undefined) {
  expect(element).toBeTruthy();
  await act(async () => { (element as HTMLElement).click(); });
}

async function clickAsUser(element: Element | null | undefined) {
  expect(element).toBeTruthy();
  // The preview provider's userEvent advances timers even with zero delay.
  // Keep animation frames real for the popup's asynchronous focus handling.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    await act(async () => { await userEvent.click(element!); });
  } finally {
    vi.useRealTimers();
  }
}

async function renderReadyApp(
  TemplateLibrary: ComponentType<ShaderTemplateLibraryDialogProps> = () => null,
  layoutWidth?: number,
) {
  const container = document.createElement('div');
  container.style.height = '100%';
  if (layoutWidth !== undefined) {
    container.style.width = `${layoutWidth}px`;
  }
  document.body.append(container);
  appStore = makeStore();
  await act(async () => {
    root = createRoot(container);
    root.render(<App templateStore={appStore} TemplateLibrary={TemplateLibrary} />);
    await Promise.resolve();
  });
  await vi.waitFor(() => expect(document.querySelector('#sidebar')).not.toBeNull());
  await vi.waitFor(() => expect(document.querySelector('#webgpu-canvas')).not.toBeNull());
  await vi.waitFor(() => expect(document.querySelector('[role="toolbar"]')).not.toBeNull());
  // Counted by the Paper's own id, not by an accessible name: some tests render this
  // app in English, where the labels around a Paper are translated and only the id stays.
  await vi.waitFor(() => expect(document.querySelectorAll('[data-paper-id]')).toHaveLength(24));
  // Flush the state updates caused by the ready runtime (canvas/layout/trigger roots).
  await act(async () => { await Promise.resolve(); });
  return container;
}

function layoutShell() {
  return document.querySelector<HTMLElement>('.app-shell')!;
}

function paperMode() {
  return layoutShell().dataset.paperMode;
}

function layerMode() {
  return layoutShell().dataset.layerMode;
}

async function openPaperSidebar() {
  if (paperMode() === 'hidden') await clickButton(document.querySelector('[aria-label="打开侧栏"]'));
  await vi.waitFor(() => expect(paperMode()).not.toBe('hidden'));
}

async function closePaperSidebar() {
  if (paperMode() !== 'hidden') await clickButton(document.querySelector('[aria-label="关闭侧栏"]'));
  await vi.waitFor(() => expect(paperMode()).toBe('hidden'));
}

async function ensureLayerSidebar() {
  if (layerMode() === 'hidden') await clickButton(document.querySelector('[aria-label="打开图层侧栏"]'));
  await vi.waitFor(() => expect(layerMode()).not.toBe('hidden'));
}

/** Resize the measured Workspace and let the Layout's ResizeObserver settle. */
async function resizeWorkspace(container: HTMLElement, width: number) {
  await page.viewport(width, 900);
  await act(async () => {
    container.style.width = `${width}px`;
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
}

async function openLayerSidebar() {
  await clickButton(document.querySelector('[aria-label="打开图层侧栏"]'));
  await vi.waitFor(() => expect(document.querySelector('.layer-sidebar')).not.toBeNull());
}

test('repeated tool and Rail clicks stay local and do not create panels', async () => {
  await renderReadyApp();
  const baseline = { ...mocks.counters };
  const listCalls = mocks.workspace.listPapers.mock.calls.length;
  const canvas = document.querySelector('[data-testid="paper-canvas"]');
  const sidebar = document.querySelector('#sidebar');
  const draw = document.querySelector('[aria-label="画笔"]');
  const erase = document.querySelector('[aria-label="橡皮擦"]');
  const layer = document.querySelector('[aria-label="图层 0"]');
  await clickButton(draw);
  await clickButton(erase);
  const rendersAfterSelection = mocks.counters.canvasRenders;
  await clickButton(erase);
  await clickButton(layer);
  await clickButton(layer);
  expect(mocks.counters.canvasRenders).toBe(rendersAfterSelection);
  expect(document.querySelector('[role="toolbar"] [aria-haspopup], [aria-label="图层列表"] [aria-haspopup]')).toBeNull();
  expect(document.querySelector('.layer-sidebar')).toBeNull();
  expect(mocks.counters.useAppRuntime).toBe(baseline.useAppRuntime);
  expect(appStore?.initialize).toHaveBeenCalledTimes(1);
  expect(mocks.workspace.listPapers).toHaveBeenCalledTimes(listCalls);
  expect(mocks.counters.panelRenders).toBe(baseline.panelRenders);
  expect(mocks.counters.canvasMounts).toBe(baseline.canvasMounts);
  expect(mocks.counters.canvasUnmounts).toBe(0);
  expect(document.querySelector('[data-testid="paper-canvas"]')).toBe(canvas);
  expect(document.querySelector('#sidebar')).toBe(sidebar);
  expect(N1Paper.create).not.toHaveBeenCalled();
});

test('Sidebar clear uses its explicit non-active PaperLayer entry', async () => {
  await renderReadyApp();
  await openLayerSidebar();
  await clickButton(document.querySelector('[aria-label="清空图层 1"]'));
  await vi.waitFor(() => expect(document.querySelector('[role="alertdialog"][data-open]')).not.toBeNull());
  await clickButton(document.querySelector('[data-slot="alert-dialog-action"]'));
  expect(mocks.layers[1].clear).toHaveBeenCalledOnce();
  expect(mocks.layers[0].clear).not.toHaveBeenCalled();
  expect(mocks.paper.layers.active).toBe(mocks.layers[0]);
});

test.each([false, true])('Template library restores Sidebar origin focus or Dock fallback when the origin is removed: %s', async (removeOrigin) => {
  // Exercise the real dialog while skipping its WASM preview session.
  await renderReadyApp((props) => <ShaderTemplateLibraryDialog {...props} wasmUrl={undefined} />);
  await openLayerSidebar();
  const origin = document.querySelector<HTMLButtonElement>('[aria-label="打开图层 1 模板库"]')!;
  await clickAsUser(origin);
  const librarySelector = '[role="dialog"][aria-label="模板库"]';
  await vi.waitFor(() => expect(document.querySelector(librarySelector)).not.toBeNull());
  const library = document.querySelector<HTMLElement>(librarySelector)!;
  await expect.poll(() => library.contains(document.activeElement)).toBe(true);
  if (removeOrigin) await clickButton(document.querySelector('[aria-label="关闭图层侧栏"]'));
  await clickAsUser(library.querySelector('[aria-label="关闭模板库"]'));
  await vi.waitFor(() => expect(document.querySelector(librarySelector)).toBeNull());
  const expected = removeOrigin ? document.querySelector('.layer-dock-toggle') : origin;
  await expect.poll(() => document.activeElement).toBe(expected);
  expect(document.activeElement?.isConnected).toBe(true);
});

test('Shader opening, draft editing, and closing do not update the Workspace or Canvas', async () => {
  await renderReadyApp();
  await openLayerSidebar();
  const baseline = { ...mocks.counters };
  const listCalls = mocks.workspace.listPapers.mock.calls.length;
  await clickButton(document.querySelector('[aria-label="编辑图层 1 Shader"]'));
  await vi.waitFor(() => expect(document.querySelector('[data-slot="shader-editor-modal"]')).not.toBeNull());
  const input = document.querySelector<HTMLTextAreaElement>('[aria-label="WGSL 草稿"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, 'new draft');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await clickButton(document.querySelector('[aria-label="关闭 Shader Editor"]'));
  await vi.waitFor(() => expect(document.querySelector('[role="alertdialog"]')).not.toBeNull());
  await clickButton(document.querySelector('[data-slot="alert-dialog-action"]'));
  await vi.waitFor(() => expect(document.querySelector('[data-slot="shader-editor-modal"]')).toBeNull());
  expect(mocks.counters.useAppRuntime).toBe(baseline.useAppRuntime);
  expect(mocks.counters.panelRenders).toBe(baseline.panelRenders);
  expect(mocks.counters.canvasRenders).toBe(baseline.canvasRenders);
  expect(mocks.counters.canvasMounts).toBe(baseline.canvasMounts);
  expect(mocks.counters.canvasUnmounts).toBe(0);
  expect(mocks.workspace.listPapers).toHaveBeenCalledTimes(listCalls);
  expect(appStore?.initialize).toHaveBeenCalledTimes(1);
});

test.each([false, true])('clean Shader Editor restores Sidebar origin focus or Dock fallback when the origin is removed: %s', async (removeOrigin) => {
  const originalViewport = { width: window.innerWidth, height: window.innerHeight };
  try {
    await page.viewport(1400, 900);
    await renderReadyApp();
    await openLayerSidebar();
    expect(layerMode()).toBe('dock');
    const origin = document.querySelector<HTMLButtonElement>('[aria-label="编辑图层 1 Shader"]')!;
    await clickAsUser(origin);
    await vi.waitFor(() => expect(document.querySelector('[data-slot="shader-editor-modal"]')).not.toBeNull());
    if (removeOrigin) await clickButton(document.querySelector('[aria-label="关闭图层侧栏"]'));
    await clickAsUser(document.querySelector('[aria-label="关闭 Shader Editor"]'));
    await vi.waitFor(() => expect(document.querySelector('[data-slot="shader-editor-modal"]')).toBeNull());
    const expected = removeOrigin ? document.querySelector('.layer-dock-toggle') : origin;
    await expect.poll(() => document.activeElement).toBe(expected);
    expect(document.activeElement?.isConnected).toBe(true);
  } finally {
    if (root) act(() => root?.unmount());
    root = undefined;
    await page.viewport(originalViewport.width, originalViewport.height);
  }
});

test('sidebar and Paper list interactions keep the drawing region and SDK idle', async () => {
  await renderReadyApp();
  const runtimeCallsBefore = mocks.counters.useAppRuntime;
  const shell = document.querySelector<HTMLElement>('.app-shell')!;
  const canvas = document.querySelector('[data-testid="paper-canvas"]');
  const toolbar = document.querySelector('[role="toolbar"]');
  const sidebar = document.querySelector('#sidebar');

  // Sidebar expand/collapse is layout-shell local.
  const setSidebarOpen = async (open: boolean) => {
    await clickButton(document.querySelector(`[aria-label="${open ? '打开侧栏' : '关闭侧栏'}"]`));
    await vi.waitFor(() => expect(shell.dataset.sidebarOpen).toBe(String(open)));
  };
  const initiallyOpen = shell.dataset.sidebarOpen === 'true';
  const canvasRendersBeforeSidebar = mocks.counters.canvasRenders;
  const canvasMountsBeforeSidebar = mocks.counters.canvasMounts;
  await setSidebarOpen(!initiallyOpen);
  await setSidebarOpen(initiallyOpen);

  expect(mocks.counters.canvasRenders).toBe(canvasRendersBeforeSidebar);
  expect(mocks.counters.canvasMounts).toBe(canvasMountsBeforeSidebar);
  expect(document.querySelector('[data-testid="paper-canvas"]')).toBe(canvas);
  expect(document.querySelector('[role="toolbar"]')).toBe(toolbar);
  expect(document.querySelector('#sidebar')).toBe(sidebar);

  // The real row menu and inline rename stay inside the Paper list.
  const canvasRendersBeforeRename = mocks.counters.canvasRenders;
  const canvasMountsBeforeRename = mocks.counters.canvasMounts;
  await clickButton(document.querySelector('[aria-label="One 的菜单"]'));
  await vi.waitFor(() => expect(document.querySelector('[role="menu"][data-open]')).not.toBeNull());
  const renameItem = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]'))
    .find((item) => item.textContent === '重命名');
  await clickButton(renameItem);
  await vi.waitFor(() => expect(document.querySelector('[aria-label^="重命名 "]')).not.toBeNull());
  const input = document.querySelector<HTMLInputElement>('[aria-label^="重命名 "]')!;
  await act(async () => {
    const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    valueSetter.call(input, 'Renamed');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => {
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
  await vi.waitFor(() => expect(mocks.workspace.renamePaper).toHaveBeenCalledWith('paper-1', 'Renamed'));
  await vi.waitFor(() => expect(document.querySelector('[aria-label="Renamed 的菜单"]')).not.toBeNull());

  expect(mocks.counters.canvasRenders).toBe(canvasRendersBeforeRename);
  expect(mocks.counters.canvasMounts).toBe(canvasMountsBeforeRename);
  expect(document.querySelector('[data-testid="paper-canvas"]')).toBe(canvas);
  expect(document.querySelector('[role="toolbar"]')).toBe(toolbar);
  expect(document.querySelector('#sidebar')).toBe(sidebar);
  expect(mocks.counters.useAppRuntime).toBe(runtimeCallsBefore);
  expect(appStore?.initialize).toHaveBeenCalledTimes(1);
  expect(N1Paper.create).not.toHaveBeenCalled();
});

// 281 + 281 + 620 means both Docks fit only above 1181px, and the Paper Dock
// alone needs at least 901px.
test('wide Workspace docks both sidebars and a 1400 to 1000 to 700 to 1400 resize preserves intent', async () => {
  const originalViewport = { width: window.innerWidth, height: window.innerHeight };
  try {
    await page.viewport(1400, 900);
    const container = await renderReadyApp(undefined, 1400);
    await openPaperSidebar();
    await ensureLayerSidebar();
    expect(paperMode()).toBe('dock');
    expect(layerMode()).toBe('dock');
    expect(layoutShell().style.getPropertyValue('--paper-dock-space')).toBe('281px');
    expect(layoutShell().style.getPropertyValue('--layer-dock-space')).toBe('281px');
    const sidebar = document.querySelector('#sidebar');
    const layerSidebar = document.querySelector('.layer-sidebar');

    await resizeWorkspace(container, 1000);
    await vi.waitFor(() => expect(paperMode()).toBe('dock'));
    expect(layerMode()).toBe('overlay');

    await resizeWorkspace(container, 700);
    await vi.waitFor(() => expect(paperMode()).toBe('hidden'));
    expect(layerMode()).toBe('overlay');

    await resizeWorkspace(container, 1400);
    await vi.waitFor(() => expect(paperMode()).toBe('dock'));
    expect(layerMode()).toBe('dock');
    expect(document.querySelector('#sidebar')).toBe(sidebar);
    expect(document.querySelector('.layer-sidebar')).toBe(layerSidebar);
  } finally {
    await page.viewport(originalViewport.width, originalViewport.height);
  }
});

test.each([900, 480])('long Layer content stays inside a %ipx Workspace across Dock and Overlay', async (height) => {
  const originalViewport = { width: window.innerWidth, height: window.innerHeight };
  const originalLayerCount = mocks.layers.length;
  mocks.layers.push(...Array.from({ length: 18 }, (_, index) => ({
    ...mocks.layers[0], id: `overflow-layer-${index}`,
  })));
  try {
    await page.viewport(1400, height);
    const container = await renderReadyApp(undefined, 1400);
    await openPaperSidebar();
    await ensureLayerSidebar();
    const panel = document.querySelector<HTMLElement>('.layer-sidebar')!;
    const content = panel.querySelector<HTMLElement>('.layer-sidebar-content')!;
    const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="paper-canvas"]')!;
    const toggle = document.querySelector<HTMLButtonElement>('.layer-dock-toggle')!;
    const addLayer = panel.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!;

    const expectBoundedLayout = () => {
      const bounds = layoutShell().getBoundingClientRect();
      expect(bounds.height).toBeCloseTo(height, 0);
      for (const element of [panel.parentElement!, panel, canvas]) {
        const rect = element.getBoundingClientRect();
        expect(rect.top).toBeCloseTo(bounds.top, 0);
        expect(rect.bottom).toBeCloseTo(bounds.bottom, 0);
      }
      // The toggle protrudes into Canvas and must remain clickable, not clipped.
      const toggleRect = toggle.getBoundingClientRect();
      expect(toggle.contains(document.elementFromPoint(
        toggleRect.left + toggleRect.width / 2,
        toggleRect.top + toggleRect.height / 2,
      ))).toBe(true);
    };

    for (const [width, mode] of [[1400, 'dock'], [1000, 'overlay'], [1400, 'dock']] as const) {
      await page.viewport(width, height);
      await act(async () => { container.style.width = `${width}px`; });
      await vi.waitFor(() => {
        expect(layerMode()).toBe(mode);
        expectBoundedLayout();
        expect(content.scrollHeight).toBeGreaterThan(content.clientHeight);
      });
      expect(content.contains(addLayer)).toBe(false);
      content.scrollTop = 0;
      const addBounds = addLayer.getBoundingClientRect();
      for (const fraction of [0, 0.5, 1]) {
        content.scrollTop = (content.scrollHeight - content.clientHeight) * fraction;
        const rect = addLayer.getBoundingClientRect();
        expect(rect.top).toBeCloseTo(addBounds.top, 1);
        expect(rect.bottom).toBeCloseTo(addBounds.bottom, 1);
        expect(rect.top).toBeGreaterThanOrEqual(content.getBoundingClientRect().bottom - 1);
        expect(rect.bottom).toBeLessThanOrEqual(panel.getBoundingClientRect().bottom);
        expect(addLayer.contains(document.elementFromPoint(
          rect.left + rect.width / 2, rect.top + rect.height / 2,
        ))).toBe(true);
      }
      expect(content.scrollTop).toBeGreaterThan(0);
    }

    const expandedHeight = content.scrollHeight;
    await clickButton(panel.querySelector('[aria-label="全部折叠"]'));
    await vi.waitFor(() => expect(panel.querySelector('.layer-section-panel')).toBeNull());
    expect(content.scrollHeight).toBeLessThan(expandedHeight);
    expectBoundedLayout();

    await clickButton(panel.querySelector('[aria-label="全部展开"]'));
    await vi.waitFor(() => {
      expect(content.scrollHeight).toBeGreaterThanOrEqual(expandedHeight - 1);
      expectBoundedLayout();
    });
  } finally {
    mocks.layers.splice(originalLayerCount);
    await page.viewport(originalViewport.width, originalViewport.height);
  }
});

test.each(['paper-first', 'layer-first'] as const)('at 1000 the second sidebar keeps the existing Dock and becomes an Overlay (%s)', async (order) => {
  const originalViewport = { width: window.innerWidth, height: window.innerHeight };
  try {
    await page.viewport(1000, 900);
    await renderReadyApp(undefined, 1000);
    if (order === 'layer-first') await closePaperSidebar();
    await ensureLayerSidebar();
    if (order === 'paper-first') {
      expect(paperMode()).toBe('dock');
      expect(layerMode()).toBe('overlay');
    } else {
      expect(layerMode()).toBe('dock');
      await openPaperSidebar();
      expect(layerMode()).toBe('dock');
      expect(paperMode()).toBe('overlay');
    }
  } finally {
    await page.viewport(originalViewport.width, originalViewport.height);
  }
});

test('at 700 opening the other Overlay replaces the first and widening does not restore it', async () => {
  const originalViewport = { width: window.innerWidth, height: window.innerHeight };
  try {
    await page.viewport(700, 900);
    const container = await renderReadyApp(undefined, 700);
    expect(paperMode()).toBe('hidden');
    const sidebar = document.querySelector('#sidebar');

    await openPaperSidebar();
    expect(paperMode()).toBe('overlay');
    await ensureLayerSidebar();
    await vi.waitFor(() => expect(layerMode()).toBe('overlay'));
    expect(paperMode()).toBe('hidden');

    await resizeWorkspace(container, 1400);
    await vi.waitFor(() => expect(layerMode()).toBe('dock'));
    expect(paperMode()).toBe('hidden');
    expect(document.querySelector('#sidebar')).toBe(sidebar);
    expect(sidebar?.getAttribute('aria-hidden')).toBe('true');
  } finally {
    await page.viewport(originalViewport.width, originalViewport.height);
  }
});

test('the first Canvas pointerdown dismisses only the Overlay and Escape leaves the Dock open', async () => {
  const originalViewport = { width: window.innerWidth, height: window.innerHeight };
  try {
    await page.viewport(1000, 900);
    await renderReadyApp(undefined, 1000);
    expect(paperMode()).toBe('dock');
    await ensureLayerSidebar();
    expect(layerMode()).toBe('overlay');

    const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="paper-canvas"]')!;
    const canvasInput = vi.fn();
    canvas.addEventListener('pointerdown', canvasInput);
    const pointerDown = new PointerEvent('pointerdown', { bubbles: true, cancelable: true });
    act(() => { canvas.dispatchEvent(pointerDown); });

    expect(canvasInput).not.toHaveBeenCalled();
    expect(pointerDown.defaultPrevented).toBe(true);
    expect(layerMode()).toBe('hidden');
    expect(paperMode()).toBe('dock');
    expect(document.querySelector('#sidebar')?.getAttribute('aria-hidden')).toBe('false');

    await ensureLayerSidebar();
    expect(layerMode()).toBe('overlay');
    act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect(layerMode()).toBe('hidden');
    expect(paperMode()).toBe('dock');
  } finally {
    await page.viewport(originalViewport.width, originalViewport.height);
  }
});

test('uses Workspace width inside a larger viewport and caps mobile panels to that Workspace', async () => {
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  try {
    await page.viewport(1400, 900);
    const container = await renderReadyApp(undefined, 1000);
    await ensureLayerSidebar();
    expect(paperMode()).toBe('dock');
    expect(layerMode()).toBe('overlay');
    await act(async () => {
      container.style.width = '1400px';
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    });
    await vi.waitFor(() => expect(layerMode()).toBe('dock'));
    expect(window.innerWidth).toBe(1400);
    await act(async () => {
      container.style.width = '300px';
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    });
    await vi.waitFor(() => expect(layerMode()).toBe('overlay'));
    expect(paperMode()).toBe('hidden');
    const panel = document.querySelector<HTMLElement>('.layer-sidebar')!;
    const panelRect = panel.getBoundingClientRect();
    expect(panel.clientWidth).toBe(252);
    expect(panelRect.right).toBeCloseTo(layoutShell().getBoundingClientRect().right, 0);
    expect(panelRect.left).toBeGreaterThanOrEqual(layoutShell().getBoundingClientRect().left);
  } finally {
    await page.viewport(viewport.width, viewport.height);
  }
});

test('repeated resizes across the Dock boundary settle without oscillation', async () => {
  const originalViewport = { width: window.innerWidth, height: window.innerHeight };
  try {
    await page.viewport(901, 900);
    const container = await renderReadyApp(undefined, 901);
    await openPaperSidebar();
    await vi.waitFor(() => expect(paperMode()).toBe('dock'));
    const canvas = document.querySelector('[data-testid="paper-canvas"]');
    const canvasMounts = mocks.counters.canvasMounts;

    for (const [width, expected] of [[900, 'overlay'], [901, 'dock'], [900, 'overlay'], [901, 'dock']] as const) {
      await resizeWorkspace(container, width);
      await vi.waitFor(() => expect(paperMode()).toBe(expected));
      expect(layoutShell().style.getPropertyValue('--paper-dock-space')).toBe(expected === 'dock' ? '281px' : '0px');
    }

    // No feedback loop: the settled layout must stay put frame after frame.
    const observed = new Set<string | undefined>();
    for (let frame = 0; frame < 8; frame++) {
      await act(async () => { await new Promise<void>((resolve) => requestAnimationFrame(() => resolve())); });
      observed.add(paperMode());
    }
    expect([...observed]).toEqual(['dock']);
    expect(document.querySelector('[data-testid="paper-canvas"]')).toBe(canvas);
    expect(mocks.counters.canvasMounts).toBe(canvasMounts);
  } finally {
    await page.viewport(originalViewport.width, originalViewport.height);
  }
});

test('an inline runtime error suppresses the announcement but not the menu entry', async () => {
  // The host stays mounted during an inline error so the standing entry keeps
  // working; only the launch announcement is withheld.
  (mocks.runtime.current as { error: string }).error = '渲染失败';
  await renderReadyApp();
  await openPaperSidebar();
  const notes = () => document.querySelector<HTMLElement>('[role="dialog"][aria-label="版本说明"]');
  await act(async () => { await Promise.resolve(); });
  expect(notes()).toBeNull();

  await clickButton(document.querySelector(`[aria-label="${APP_MENU_LABEL}"]`));
  await vi.waitFor(() => expect(document.querySelector('[role="menu"][data-open]')).not.toBeNull());
  const entry = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]'))
    .find((item) => item.textContent === '版本说明');
  await clickAsUser(entry);
  await vi.waitFor(() => expect(notes()).not.toBeNull());
});

test('the header app menu opens release notes and gives focus back to its trigger', async () => {
  await renderReadyApp();
  await openPaperSidebar();
  const trigger = () => document.querySelector<HTMLButtonElement>(`[aria-label="${APP_MENU_LABEL}"]`)!;
  const menuItem = (label: string) => Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]'))
    .find((item) => item.textContent === label);

  await clickButton(trigger());
  await vi.waitFor(() => expect(document.querySelector('[role="menu"][data-open]')).not.toBeNull());
  expect(Array.from(document.querySelectorAll('[role="menuitem"]')).map((item) => item.textContent))
    .toEqual(['版本说明', '操作说明', '项目地址']);

  const notes = () => document.querySelector<HTMLElement>('[role="dialog"][aria-label="版本说明"]');
  // Nothing has shown the panel yet, so its appearance can only come from the
  // menu press — otherwise an auto announcement would satisfy this test too.
  expect(notes()).toBeNull();
  // Recording is only observable if the stored version differs beforehand.
  window.localStorage.setItem(RELEASE_NOTES_VERSION_STORAGE_KEY, '0.50.0');
  await clickAsUser(menuItem('版本说明'));
  await vi.waitFor(() => expect(notes()).not.toBeNull());
  // The menu must not survive the item press as a portalled leftover; the exit
  // transition ends on its own, so removal is asynchronous.
  await vi.waitFor(() => expect(document.querySelector('[role="menu"]')).toBeNull());
  expect(window.localStorage.getItem(RELEASE_NOTES_VERSION_STORAGE_KEY)).toBe(APP_VERSION);

  await clickAsUser(notes()!.querySelector('[aria-label="关闭版本说明"]'));
  await vi.waitFor(() => expect(notes()).toBeNull());
  await expect.poll(() => document.activeElement).toBe(trigger());
});

test('the header app menu opens the input guide and gives focus back to its trigger', async () => {
  await renderReadyApp();
  await openPaperSidebar();
  const trigger = () => document.querySelector<HTMLButtonElement>(`[aria-label="${APP_MENU_LABEL}"]`)!;
  const guide = () => document.querySelector<HTMLElement>('[role="dialog"][aria-label="操作说明"]');

  await clickButton(trigger());
  await vi.waitFor(() => expect(document.querySelector('[role="menu"][data-open]')).not.toBeNull());
  // Nothing announces this panel, so its appearance can only come from the press.
  expect(guide()).toBeNull();
  await clickAsUser(Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]'))
    .find((item) => item.textContent === '操作说明'));
  await vi.waitFor(() => expect(guide()).not.toBeNull());
  await vi.waitFor(() => expect(document.querySelector('[role="menu"]')).toBeNull());
  // The panel describes this build, so the App's own platform modifier — the one
  // the Canvas pans with — has to be the one it names.
  expect(guide()!.textContent).toContain(detectPrimaryPanModifier() === 'meta' ? '⌘' : 'Ctrl');

  await clickAsUser(guide()!.querySelector('[aria-label="关闭操作说明"]'));
  await vi.waitFor(() => expect(guide()).toBeNull());
  await expect.poll(() => document.activeElement).toBe(trigger());
});

test('the footer settings button opens settings directly and gives focus back', async () => {
  await renderReadyApp();
  await openPaperSidebar();
  const trigger = () => document.querySelector<HTMLButtonElement>('[aria-label="打开设置"]')!;
  const settings = () => document.querySelector<HTMLElement>(`[role="dialog"][aria-label="${t('settings.title')}"]`);

  await clickButton(trigger());
  await vi.waitFor(() => expect(settings()).not.toBeNull());
  await expect.poll(() => settings()!.contains(document.activeElement)).toBe(true);

  await clickAsUser(settings()!.querySelector('[aria-label="关闭设置"]'));
  await vi.waitFor(() => expect(settings()).toBeNull());
  // The button is the origin, so focus must land back on it; an event object
  // passed as origin fails the host's `isConnected` check and skips this path.
  await expect.poll(() => document.activeElement).toBe(trigger());
});

test('the header menu stays responsive while the release notes panel is opened and closed quickly', async () => {
  await renderReadyApp();
  await openPaperSidebar();
  const trigger = () => document.querySelector<HTMLButtonElement>(`[aria-label="${APP_MENU_LABEL}"]`)!;
  const notes = () => document.querySelector<HTMLElement>('[role="dialog"][aria-label="版本说明"]');
  const menuOpen = () => document.querySelector('[role="menu"][data-open]') !== null;
  const entry = () => Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]'))
    .find((item) => item.textContent === '版本说明')!;

  for (const round of [1, 2, 3]) {
    await clickAsUser(trigger());
    await vi.waitFor(() => expect(menuOpen(), `menu did not open in round ${round}`).toBe(true));
    await clickAsUser(entry());
    // The panel must not wait for the menu's exit transition: that deferral is
    // what made the item look dead when presses came quickly.
    expect(notes()).not.toBeNull();
    await clickAsUser(notes()!.querySelector('[aria-label="关闭版本说明"]'));
    // No waiting for the panel to finish exiting: the reported failure was the
    // menu ignoring presses that arrive right after closing the panel.
    const started = performance.now();
    await clickAsUser(trigger());
    await vi.waitFor(() => expect(menuOpen(), `menu ignored a press in round ${round}`).toBe(true));
    console.log(`round ${round}: menu reopened after ${Math.round(performance.now() - started)}ms`);
    await clickAsUser(entry());
    expect(notes()).not.toBeNull();
    await clickAsUser(notes()!.querySelector('[aria-label="关闭版本说明"]'));
    await vi.waitFor(() => expect(notes()).toBeNull());
  }
});

test('英文界面下工具按钮的选择不依赖随语言变化的可访问名', async () => {
  try {
    // The language is a startup parameter: fixing it here is the path a reload takes.
    initLocale(null, ['en-US']);
    await renderReadyApp();
    await clickButton(document.querySelector('[aria-label="Open layer sidebar"]'));
    await vi.waitFor(() => expect(document.querySelector('.layer-sidebar')).not.toBeNull());
    // A real press focuses the trigger first; the editor records that as its origin.
    await clickAsUser(document.querySelector('[aria-label="Edit Shader for layer 1"]'));
    await vi.waitFor(() => expect(document.querySelector('[data-slot="shader-editor-modal"]')).not.toBeNull());

    // The tool keeps the value the App selects on while its name follows the reader:
    // the App's own focus fallback looks the tool up this way, so it survives a
    // reload in either language.
    const draw = document.querySelector('[role="toolbar"] [data-selection-item][data-value="draw"]');
    expect(draw).not.toBeNull();
    expect(draw!.getAttribute('aria-label')).toBe('Brush');

    // Opening the editor collapses the Layer sidebar, so the origin is already gone
    // when it closes: focus takes the next step of the same chain — the Dock's toggle,
    // read in this language. The last step (the tool switch, which is what the App
    // looks up by value rather than by name) only runs when the Dock is unmounted,
    // which happens on device loss, where the editor is unmounted with it.
    await clickButton(document.querySelector('[aria-label="Close Shader Editor"]'));
    await vi.waitFor(() => expect(document.querySelector('[data-slot="shader-editor-modal"]')).toBeNull());
    await expect.poll(() => document.activeElement?.getAttribute('aria-label')).toBe('Open layer sidebar');
  } finally {
    initLocale(null, ['zh-CN']);
  }
});
