// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { N1Paper } from 'n1paper';
import { SIDEBAR_STATE_STORAGE_KEY } from './sidebar/sidebar';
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
    importPaperFile: vi.fn(async () => ({ shaderVersionWarnings: [] })),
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

vi.mock('n1paper', () => ({
  Brush: class Brush {
    baseWidth: number;
    constructor(options?: { baseWidth?: number }) {
      this.baseWidth = options?.baseWidth ?? 0.003;
    }
  },
  N1Paper: { version: 'test', create: mocks.create },
}));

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
    loadedPaper: { result: { shaderVersionWarnings: [] } },
  };
});

afterEach(() => {
  if (root) act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
  window.localStorage.removeItem(SIDEBAR_STATE_STORAGE_KEY);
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

async function renderReadyApp(TemplateLibrary: ComponentType<ShaderTemplateLibraryDialogProps> = () => null) {
  const container = document.createElement('div');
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
  await vi.waitFor(() => expect(Array.from(document.querySelectorAll('[aria-label$="的菜单"]'))).toHaveLength(24));
  // Flush the state updates caused by the ready runtime (canvas/layout/trigger roots).
  await act(async () => { await Promise.resolve(); });
}

test('tool and layer popovers stay local to the drawing region', async () => {
  await renderReadyApp();
  const baseline = {
    runtimeCalls: mocks.counters.useAppRuntime,
    listPaperCalls: mocks.workspace.listPapers.mock.calls.length,
    canvasRenders: mocks.counters.canvasRenders,
    mounts: mocks.counters.canvasMounts,
    panelRenders: mocks.counters.panelRenders,
  };
  const canvas = document.querySelector('[data-testid="paper-canvas"]');
  const sidebar = document.querySelector('#sidebar');

  const layerParamsPopover = () => document.querySelector('[data-slot="layer-params-popover"][data-open]');
  const eraserPopover = () => document.querySelector('[data-slot="eraser-popover"][data-open]');
  const layerPopover = () => document.querySelector('[data-slot="layer-popover"][data-open]');

  await clickButton(document.querySelector('[aria-label="画笔"]'));
  await vi.waitFor(() => expect(layerParamsPopover()).not.toBeNull());
  expect(eraserPopover()).toBeNull();

  // Choosing the eraser is mutually exclusive with the open Layer Params panel.
  await clickButton(document.querySelector('[aria-label="橡皮擦"]'));
  await vi.waitFor(() => expect(layerParamsPopover()).toBeNull());
  expect(eraserPopover()).toBeNull();

  await clickButton(document.querySelector('[aria-label="橡皮擦"]'));
  await vi.waitFor(() => expect(eraserPopover()).not.toBeNull());

  // The Layer popover shares a single open slot with the drawing popovers.
  await clickButton(document.querySelector('[aria-label="图层 1"]'));
  await vi.waitFor(() => expect(layerPopover()).not.toBeNull());
  expect(eraserPopover()).toBeNull();

  await clickButton(document.querySelector('[aria-label="图层 1"]'));
  await vi.waitFor(() => expect(layerPopover()).toBeNull());

  expect(mocks.counters.useAppRuntime).toBe(baseline.runtimeCalls);
  expect(appStore?.initialize).toHaveBeenCalledTimes(1);
  expect(mocks.workspace.listPapers.mock.calls.length).toBe(baseline.listPaperCalls);
  expect(mocks.counters.panelRenders).toBe(baseline.panelRenders);
  expect(mocks.counters.canvasMounts).toBe(baseline.mounts);
  expect(mocks.counters.canvasUnmounts).toBe(0);
  expect(document.querySelector('[data-testid="paper-canvas"]')).toBe(canvas);
  expect(document.querySelector('#sidebar')).toBe(sidebar);
  expect(N1Paper.create).not.toHaveBeenCalled();
  expect(mocks.counters.canvasRenders).toBeGreaterThan(baseline.canvasRenders);
});

test('eraser clear uses the active PaperLayer entry', async () => {
  await renderReadyApp();
  act(() => mocks.paper.layers.activate(mocks.layers[1]));
  await clickButton(document.querySelector('[aria-label="橡皮擦"]'));
  await clickButton(document.querySelector('[aria-label="橡皮擦"]'));
  await vi.waitFor(() => expect(document.querySelector('[data-slot="eraser-popover"][data-open]')).not.toBeNull());
  const clear = [...document.querySelectorAll<HTMLButtonElement>('[data-slot="eraser-popover"] button')]
    .find((button) => button.textContent === '清空图层');
  await clickButton(clear ?? null);
  await vi.waitFor(() => expect(document.querySelector('[role="alertdialog"][data-open]')).not.toBeNull());
  await clickButton(document.querySelector('[data-slot="alert-dialog-action"]'));
  expect(mocks.layers[1].clear).toHaveBeenCalledOnce();
  expect(mocks.layers[0].clear).not.toHaveBeenCalled();
  expect(mocks.paper.layers.active).toBe(mocks.layers[1]);
});

test('Template library opening from the Layer Params panel restores the drawing tool focus after closing', async () => {
  // Exercise the real dialog while skipping its WASM preview session.
  await renderReadyApp((props) => <ShaderTemplateLibraryDialog {...props} wasmUrl={undefined} />);
  const draw = document.querySelector<HTMLButtonElement>('[aria-label="画笔"]')!;
  await clickAsUser(draw);
  await vi.waitFor(() => expect(document.querySelector('[data-slot="layer-params-popover"][data-open]')).not.toBeNull());

  const openLibrary = document.querySelector<HTMLButtonElement>('[aria-label="打开模板库"]')!;
  // Opening the popover schedules its initial focus on an animation frame.
  // Establish the panel-origin focus before exercising the return-focus contract.
  await expect.poll(() => document.activeElement).toBe(openLibrary);
  await clickAsUser(openLibrary);
  // Opening the library closes the Layer Params panel.
  await vi.waitFor(() => expect(document.querySelector('[data-slot="layer-params-popover"][data-open]')).toBeNull());
  await vi.waitFor(() => expect(document.querySelector('[role="dialog"][aria-label="模板库"]')).not.toBeNull());
  const library = document.querySelector<HTMLElement>('[role="dialog"][aria-label="模板库"]')!;
  await expect.poll(() => library.contains(document.activeElement)).toBe(true);

  await clickAsUser(library.querySelector('[aria-label="关闭模板库"]'));
  await vi.waitFor(() => expect(document.querySelector('[role="dialog"][aria-label="模板库"]')).toBeNull());
  await expect.poll(() => document.activeElement).toBe(draw);
});

test('Shader opening, draft editing, and closing do not update the Workspace or Canvas', async () => {
  await renderReadyApp();
  await clickButton(document.querySelector('[aria-label="画笔"]'));
  await vi.waitFor(() => expect(document.querySelector('[data-slot="layer-params-popover"][data-open]')).not.toBeNull());
  const baseline = { ...mocks.counters };
  const listCalls = mocks.workspace.listPapers.mock.calls.length;
  await clickButton(document.querySelector('[aria-label="打开 Shader Editor"]'));
  // Opening the Shader Editor closes the Layer Params panel.
  await vi.waitFor(() => expect(document.querySelector('[data-slot="layer-params-popover"][data-open]')).toBeNull());
  await vi.waitFor(() => expect(document.querySelector('[data-slot="shader-editor-modal"]')).not.toBeNull());
  const canvasRendersAfterOpening = mocks.counters.canvasRenders;
  const input = document.querySelector<HTMLTextAreaElement>('[aria-label="WGSL 草稿"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, 'new draft');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await clickButton(document.querySelector('[aria-label="关闭 Shader Editor"]'));
  await vi.waitFor(() => expect(document.querySelector('[role="alertdialog"]')).not.toBeNull());
  const confirm = Array.from(document.querySelectorAll<HTMLElement>('[role="alertdialog"] button'))
    .find((button) => button.textContent === '确认');
  await clickButton(confirm);
  await vi.waitFor(() => expect(document.querySelector('[data-slot="shader-editor-modal"]')).toBeNull());
  expect(mocks.counters.useAppRuntime).toBe(baseline.useAppRuntime);
  expect(mocks.counters.panelRenders).toBe(baseline.panelRenders);
  // Opening Shader also closes the Layer Params panel; only that panel update may render Canvas.
  expect(mocks.counters.canvasRenders).toBe(canvasRendersAfterOpening);
  expect(mocks.counters.canvasMounts).toBe(baseline.canvasMounts);
  expect(mocks.counters.canvasUnmounts).toBe(0);
  expect(mocks.workspace.listPapers).toHaveBeenCalledTimes(listCalls);
  expect(appStore?.initialize).toHaveBeenCalledTimes(1);
});

test('closing a clean Shader Editor restores focus to the drawing tool that opened its panel', async () => {
  await renderReadyApp();
  const draw = document.querySelector<HTMLButtonElement>('[aria-label="画笔"]')!;
  await clickButton(draw);
  await vi.waitFor(() => expect(document.querySelector('[data-slot="layer-params-popover"][data-open]')).not.toBeNull());

  await clickButton(document.querySelector('[aria-label="打开 Shader Editor"]'));
  await vi.waitFor(() => expect(document.querySelector('[data-slot="shader-editor-modal"]')).not.toBeNull());
  // A clean draft has no discard confirmation, so closing the dialog alone restores focus.
  await clickButton(document.querySelector('[aria-label="关闭 Shader Editor"]'));
  await vi.waitFor(() => expect(document.querySelector('[data-slot="shader-editor-modal"]')).toBeNull());
  await expect.poll(() => document.activeElement?.getAttribute('aria-label')).toBe('画笔');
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
