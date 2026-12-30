// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { page } from 'vitest/browser';
import './style.css';
import { APP_VERSION } from './app-version';
import { RELEASE_NOTES_VERSION_STORAGE_KEY } from './release-notes/previous-version';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { N1Paper, SHADER_API_VERSION, type PaperImportResult, type ShaderDiagnostic, type ShaderCompilationDiagnostic, type ShaderParamDefinition, type ShaderParamValue } from 'n1paper';
import { ANIMATION_FRAME_RATE_STORAGE_KEY, HOLD_TO_ERASE_STORAGE_KEY, RENDER_RESOLUTION_STORAGE_KEY, POSITION_SMOOTHING_STORAGE_KEY, SHADER_EDITOR_OPACITY_STORAGE_KEY, SPEED_SMOOTHING_STORAGE_KEY } from './settings/app-settings';
import { PAPER_HUD_SHADER_SOURCE } from './paper-hud';
import type { DrawingBlockedFeedback, DrawingBlockedListener } from './input/drawing-feedback';
import indexHtml from '../index.html?raw';
import { t } from './i18n/i18n';

type MockSaveCurrentPaper = () => Promise<'saved' | 'deferred' | void>;

const mocks = vi.hoisted(() => {
  const deviceLostListeners = new Set<(event: unknown) => void>();
  const paperListeners = new Map<string, Set<(event: unknown) => void>>();
  const parameterDefinitions: ShaderParamDefinition[] = [];
  const parameterValues: Record<string, ShaderParamValue> = {};
  const material = {
    getShaderApiVersion: vi.fn(() => 3),
    getShaderSource: vi.fn(() => 'committed shader'),
    setShaderSource: vi.fn(async (_source: string): Promise<void> => undefined),
    getShaderMetadata: vi.fn(() => ({ acceptStrokes: true })),
    getParameterDefinitions: vi.fn(() => parameterDefinitions),
    getParameterValues: vi.fn(() => parameterValues),
    setParameter: vi.fn(),
    isUsingFallbackPipeline: vi.fn(() => false),
    getShaderCompilationDiagnostics: vi.fn(() => [] as ShaderCompilationDiagnostic[]),
    getShaderParameterWarnings: () => [] as ShaderDiagnostic[],
  };
  const makeLayer = (id: string, layerMaterial = material) => ({
    id,
    enabled: true,
    clear: vi.fn(() => false),
    getBrushMaterial: () => layerMaterial,
  });
  const firstLayer = makeLayer('layer-1');
  const paper = {
    layers: {
      items: [firstLayer],
      active: firstLayer,
      add: vi.fn(() => firstLayer),
      // The real Layer list activates a Layer; keeping that behavior here lets a
      // test observe which Layers the Logo replay visited and where it returned.
      activate: vi.fn((layer: ReturnType<typeof makeLayer>) => {
        paper.layers.active = layer;
      }),
    },
    getShaderFallbackLayers: vi.fn(() => [] as { id: string }[]),
    activeBrush: { baseWidth: 0.02 },
    setBrush: vi.fn(),
    addEventListener: vi.fn((type: string, listener: (event: unknown) => void) => {
      if (type === 'devicelost') deviceLostListeners.add(listener);
      else {
        const listeners = paperListeners.get(type) ?? new Set<(event: unknown) => void>();
        listeners.add(listener);
        paperListeners.set(type, listeners);
      }
    }),
    removeEventListener: vi.fn((type: string, listener: (event: unknown) => void) => {
      if (type === 'devicelost') deviceLostListeners.delete(listener);
      else paperListeners.get(type)?.delete(listener);
    }),
    emitDeviceLost: async (event: unknown) => {
      for (const listener of [...deviceLostListeners]) listener(event);
      await Promise.resolve();
    },
    deviceLostListenerCount: () => deviceLostListeners.size,
    clearDeviceLostListeners: () => deviceLostListeners.clear(),
    emit: (type: 'contentchange' | 'viewchange') => {
      for (const listener of [...(paperListeners.get(type) ?? [])]) listener({ type, source: 'local' });
    },
    exportPaperFile: vi.fn(() => new Uint8Array([1, 2, 3])),
    importPaperFile: vi.fn(async (): Promise<PaperImportResult> => ({ shaderVersionWarnings: [], shaderParameterWarnings: [] })),
    newPaper: vi.fn(),
    beginStroke: vi.fn(),
    addStrokePoint: vi.fn(),
    endStroke: vi.fn(),
    animation: { setFrameRate: vi.fn() },
    requestRender: vi.fn(),
    resize: vi.fn(),
    canUndo: false,
    canRedo: false,
    undo: vi.fn(),
    redo: vi.fn(),
    isStrokeActive: false,
  };
  const autosaveInstances: unknown[] = [];
  const statusPanels: { destroy(): void }[] = [];
  // The mocked Canvas keeps the real Editor chain reachable while letting a test
  // stand in for the Input Machine's blocked-gesture callback.
  const drawingBlocked = { listener: null as DrawingBlockedListener | null };
  const workspace = {
    initialize: vi.fn(async () => null),
    createPaper: vi.fn(async () => ({ id: 'paper-1' })),
    getCurrentPaperId: vi.fn((): string | null => 'paper-1'),
    loadPaper: vi.fn(async () => new Uint8Array()),
    savePaper: vi.fn(async () => undefined),
  };
  // Lets the mocked Workspace trigger a later load with its own import result.
  const laterPaperLoad = { result: undefined as PaperImportResult | undefined };
  return { material, paper, workspace, autosaveInstances, statusPanels, drawingBlocked, makeLayer, laterPaperLoad };
});

vi.mock('n1paper', async (importOriginal) => {
  const actual = await importOriginal<typeof import('n1paper')>();
  return {
    ...actual,
    Brush: class Brush {
      baseWidth: number;
      constructor({ baseWidth = 0.003 }: { baseWidth?: number } = {}) {
        this.baseWidth = baseWidth;
      }
    },
    N1Paper: {
      version: 'test',
      create: vi.fn(async () => mocks.paper),
    },
  };
});

vi.mock('./paper-editor/paper-canvas', async () => {
  const React = await import('react');
  return {
    PaperCanvas: React.forwardRef(function MockPaperCanvas(
      { onCanvasReady, speedWindowMs, positionWindowMs, onDrawingBlocked }: {
        onCanvasReady(canvas: HTMLCanvasElement): void;
        speedWindowMs: number;
        positionWindowMs: number;
        onDrawingBlocked?: DrawingBlockedListener;
      },
      _ref,
    ) {
      mocks.drawingBlocked.listener = onDrawingBlocked ?? null;
      const canvasRef = React.useRef<HTMLCanvasElement>(null);
      React.useEffect(() => {
        if (canvasRef.current) onCanvasReady(canvasRef.current);
      }, [onCanvasReady]);
      return React.createElement('canvas', { ref: canvasRef, 'data-speed-window-ms': speedWindowMs, 'data-position-window-ms': positionWindowMs });
    }),
  };
});

vi.mock('./paper-workspace/paper-workspace', () => ({
  PaperWorkspace: class PaperWorkspace {
    initialize = mocks.workspace.initialize;
    createPaper = mocks.workspace.createPaper;
    getCurrentPaperId = mocks.workspace.getCurrentPaperId;
    loadPaper = mocks.workspace.loadPaper;
    savePaper = mocks.workspace.savePaper;
  },
}));
vi.mock('./templates/shader-template-manager', () => ({
  ShaderTemplateManager: class ShaderTemplateManager {},
}));

vi.mock('./toolbar/toolbar', () => ({
  Toolbar: () => <div data-testid="toolbar" />,
}));
vi.mock('./toolbar/layer-rail', () => ({ LayerRail: () => null }));
vi.mock('./paper-workspace/workspace-area', () => ({
  WorkspaceArea: vi.fn(({
    onOpenSettings,
    onPaperLoadFailed,
    onPaperLoaded,
    onWorkspaceOperation,
    paper,
    paperLoadState,
    workspace,
  }: {
    onOpenSettings?: () => void;
    onPaperLoadFailed?: () => void;
    onPaperLoaded?: (result?: PaperImportResult) => void;
    onWorkspaceOperation?: (operation: () => Promise<void>) => Promise<void>;
    paper: { exportPaperFile(): Uint8Array };
    paperLoadState?: 'loading' | 'ready' | 'failed';
    workspace: {
      createPaper(bytes: Uint8Array): Promise<unknown>;
      loadPaper(id: string): Promise<Uint8Array>;
    };
  }) => (
    <div data-testid="sidebar" data-paper-load-state={paperLoadState}>
      <button type="button" data-testid="open-settings" onClick={() => onOpenSettings?.()}>打开设置</button>
      <button
        type="button"
        data-testid="paper-switch"
        disabled={paperLoadState === 'loading'}
        onClick={() => void workspace.loadPaper('other')}
      >
        切换 Paper
      </button>
      <button
        type="button"
        data-testid="paper-create"
        disabled={paperLoadState === 'loading'}
        onClick={() => void workspace.createPaper(paper.exportPaperFile())}
      >
        新建 Paper
      </button>
      <button type="button" data-testid="paper-failed" onClick={() => onPaperLoadFailed?.()}>标记 Paper 加载失败</button>
      <button type="button" data-testid="paper-loaded" onClick={() => onPaperLoaded?.(mocks.laterPaperLoad.result)}>重新打开 Paper</button>
      <button
        type="button"
        data-testid="workspace-failing-operation"
        onClick={() => void onWorkspaceOperation?.(async () => { throw new Error('操作失败示例'); })}
      >
        触发失败的 Workspace 操作
      </button>
    </div>
  )),
}));
vi.mock('./autosave-scheduler', () => ({
  AutosaveScheduler: class AutosaveScheduler {
    saveCurrentPaper: MockSaveCurrentPaper = () => Promise.resolve('saved' as const);
    discardPending = vi.fn();
    requestAutoSave = vi.fn();
    waitForIdle = vi.fn(async () => undefined);
    constructor(options: { saveCurrentPaper: MockSaveCurrentPaper }) {
      this.saveCurrentPaper = options.saveCurrentPaper;
      mocks.autosaveInstances.push(this);
    }
  },
}));
vi.mock('./autosave-page-lifecycle', () => ({ installAutosavePageLifecycle: vi.fn(() => vi.fn()) }));
vi.mock('./paper-status-panel', () => ({
  PaperStatusPanel: class PaperStatusPanel {
    destroy = vi.fn();
    constructor() {
      mocks.statusPanels.push(this);
    }
  },
  dispatchPaperStatus: vi.fn(),
}));

import { App, type AppTemplateStore } from './app';
import { WorkspaceArea as Sidebar } from './paper-workspace/workspace-area';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;

beforeEach(() => {
  try {
    // Mounting the real App would otherwise announce this build's notes in the
    // first test that reaches `ready`, covering pointer and focus assertions.
    window.localStorage.setItem(RELEASE_NOTES_VERSION_STORAGE_KEY, APP_VERSION);
    window.localStorage.removeItem(POSITION_SMOOTHING_STORAGE_KEY);
    window.localStorage.removeItem(SHADER_EDITOR_OPACITY_STORAGE_KEY);
  } catch {
    // The settings helper is responsible for tolerating unavailable storage.
  }
});

afterEach(() => {
  if (root) act(() => root?.unmount());
  root = undefined;
  try {
    window.localStorage.removeItem(ANIMATION_FRAME_RATE_STORAGE_KEY);
    window.localStorage.removeItem(RENDER_RESOLUTION_STORAGE_KEY);
    window.localStorage.removeItem(SPEED_SMOOTHING_STORAGE_KEY);
    window.localStorage.removeItem(POSITION_SMOOTHING_STORAGE_KEY);
    window.localStorage.removeItem(SHADER_EDITOR_OPACITY_STORAGE_KEY);
    window.localStorage.removeItem(HOLD_TO_ERASE_STORAGE_KEY);
    window.localStorage.removeItem(RELEASE_NOTES_VERSION_STORAGE_KEY);
  } catch {
    // The settings helper is responsible for tolerating unavailable storage.
  }
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  mocks.autosaveInstances.length = 0;
  mocks.statusPanels.length = 0;
  mocks.drawingBlocked.listener = null;
  mocks.laterPaperLoad.result = undefined;
  mocks.paper.clearDeviceLostListeners();
  mocks.paper.getShaderFallbackLayers.mockImplementation(() => []);
  mocks.paper.layers.items = [mocks.makeLayer('layer-1')];
  mocks.paper.layers.active = mocks.paper.layers.items[0];
});

function installBootMarkup() {
  const parsed = new DOMParser().parseFromString(indexHtml, 'text/html');
  document.body.innerHTML = parsed.body.innerHTML;
}

function makeStore() {
  return {
    initialize: vi.fn(async () => []),
    listTemplates: vi.fn(() => []),
    createTemplate: vi.fn(async (draft) => ({ uuid: 'created-1', source: 'user' as const, ...draft })),
    renameTemplate: vi.fn(),
    deleteTemplate: vi.fn(),
  } satisfies AppTemplateStore;
}

function openActiveLayerShaderAction(kind: 'editor' | 'library') {
  if (!document.querySelector('.layer-sidebar')) act(() => document.querySelector<HTMLButtonElement>('[aria-label="打开图层侧栏"]')!.click());
  const number = mocks.paper.layers.items.indexOf(mocks.paper.layers.active);
  const label = kind === 'editor' ? `编辑图层 ${number} Shader` : `打开图层 ${number} 模板库`;
  const button = document.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!;
  act(() => { button.focus(); button.click(); });
}

async function renderReadyApp(store: AppTemplateStore, openShaderEditor = true) {
  if (!mocks.paper.layers.items.includes(mocks.paper.layers.active)) mocks.paper.layers.active = mocks.paper.layers.items[0];
  vi.spyOn(N1Paper, 'create').mockResolvedValue(mocks.paper as never);
  const container = document.createElement('div');
  document.body.append(container);
  await act(async () => {
    root = createRoot(container);
    root.render(<App templateStore={store} />);
    await Promise.resolve();
    await Promise.resolve();
  });
  await vi.waitFor(() => expect(document.querySelector('[data-testid="toolbar"]')).not.toBeNull());
  if (openShaderEditor) {
    openActiveLayerShaderAction('editor');
    await vi.waitFor(() => expect(document.querySelector('[data-slot="shader-editor-modal"]')).not.toBeNull());
  }
  return container;
}

/** Reaches the Editor's blocked-gesture callback through the real Drawing Surface chain. */
function emitDrawingBlocked(feedback: DrawingBlockedFeedback | null) {
  const listener = mocks.drawingBlocked.listener;
  expect(listener).not.toBeNull();
  act(() => { listener?.(feedback); });
}

function drawingBlockedNotice() {
  return document.querySelector<HTMLElement>('[data-slot="paper-drawing-blocked"]');
}

function expectMobileBounds(element: Element, parent: Element | null = null) {
  const rect = element.getBoundingClientRect();
  const bounds = parent?.getBoundingClientRect();
  expect(rect.width).toBeGreaterThan(0);
  expect(rect.height).toBeGreaterThan(0);
  expect(rect.left).toBeGreaterThanOrEqual((bounds?.left ?? 0) - 0.5);
  expect(rect.right).toBeLessThanOrEqual((bounds?.right ?? window.innerWidth) + 0.5);
}

/** React tracks the native range value, so drive the prototype setter before dispatching input. */
function changeRangeValue(slider: HTMLInputElement, value: string | number) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(slider, String(value));
    slider.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function dispatchHistoryMouse(target: Element, type: string, button: number) {
  const event = new MouseEvent(type, { button, bubbles: true, cancelable: true });
  act(() => { target.dispatchEvent(event); });
  return event;
}

test('maps canvas side buttons to one history command per press and cancels navigation', async () => {
  await renderReadyApp(makeStore(), false);
  const canvas = document.querySelector('canvas')!;
  // Empty history must still consume navigation; the SDK decides whether a
  // history command changes anything.
  expect(mocks.paper.canUndo).toBe(false);
  expect(mocks.paper.canRedo).toBe(false);
  for (const button of [3, 4]) {
    for (const type of ['mousedown', 'mouseup', 'auxclick']) {
      expect(dispatchHistoryMouse(canvas, type, button).defaultPrevented).toBe(true);
    }
  }
  expect(mocks.paper.undo).toHaveBeenCalledOnce();
  expect(mocks.paper.redo).toHaveBeenCalledOnce();

  act(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, cancelable: true })));
  act(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Z', ctrlKey: true, shiftKey: true, cancelable: true })));
  expect(mocks.paper.undo).toHaveBeenCalledTimes(2);
  expect(mocks.paper.redo).toHaveBeenCalledTimes(2);
});

test('leaves side buttons on UI and editable targets to the browser', async () => {
  await renderReadyApp(makeStore(), false);
  const input = document.createElement('textarea');
  const editable = document.createElement('div');
  editable.contentEditable = 'true';
  document.body.append(input, editable);
  const targets = [document.querySelector('[data-testid="open-settings"]')!, document.querySelector('[data-testid="sidebar"]')!, input, editable, document.body];
  for (const target of targets) {
    for (const button of [3, 4]) {
      for (const type of ['mousedown', 'mouseup', 'auxclick']) {
        expect(dispatchHistoryMouse(target, type, button).defaultPrevented).toBe(false);
      }
    }
  }
  expect(mocks.paper.undo).not.toHaveBeenCalled();
  expect(mocks.paper.redo).not.toHaveBeenCalled();
});

test('leaves other mouse buttons alone throughout the page', async () => {
  await renderReadyApp(makeStore(), false);
  for (const target of [document.querySelector('canvas')!, document.querySelector('[data-testid="open-settings"]')!, document.body]) {
    for (const button of [0, 1, 2]) {
      for (const type of ['mousedown', 'mouseup', 'auxclick']) {
        expect(dispatchHistoryMouse(target, type, button).defaultPrevented).toBe(false);
      }
    }
  }
  expect(mocks.paper.undo).not.toHaveBeenCalled();
  expect(mocks.paper.redo).not.toHaveBeenCalled();
});

test('does not intercept side buttons on a modal or its backdrop', async () => {
  await renderReadyApp(makeStore(), false);
  act(() => document.querySelector<HTMLButtonElement>('[data-testid="open-settings"]')!.click());
  await vi.waitFor(() => expect(document.querySelector(`[role="dialog"][aria-label="${t('settings.title')}"]`)).not.toBeNull());
  const dialog = document.querySelector(`[role="dialog"][aria-label="${t('settings.title')}"]`)!;
  const backdrop = document.querySelector('[role="presentation"][data-open]')!;
  expect(backdrop).not.toBeNull();
  for (const target of [dialog, backdrop]) {
    for (const button of [3, 4]) {
      for (const type of ['mousedown', 'mouseup', 'auxclick']) {
        expect(dispatchHistoryMouse(target, type, button).defaultPrevented).toBe(false);
      }
    }
  }
  expect(mocks.paper.undo).not.toHaveBeenCalled();
  expect(mocks.paper.redo).not.toHaveBeenCalled();
});

test('cancels standalone canvas side-button releases and auxclicks without running history', async () => {
  await renderReadyApp(makeStore(), false);
  const canvas = document.querySelector('canvas')!;
  for (const button of [3, 4]) {
    for (const type of ['mouseup', 'auxclick']) {
      expect(dispatchHistoryMouse(canvas, type, button).defaultPrevented).toBe(true);
    }
  }
  expect(mocks.paper.undo).not.toHaveBeenCalled();
  expect(mocks.paper.redo).not.toHaveBeenCalled();
});

test('a canvas press does not claim a later release on another element', async () => {
  await renderReadyApp(makeStore(), false);
  expect(dispatchHistoryMouse(document.querySelector('canvas')!, 'mousedown', 3).defaultPrevented).toBe(true);
  for (const type of ['mouseup', 'auxclick']) {
    expect(dispatchHistoryMouse(document.body, type, 3).defaultPrevented).toBe(false);
  }
  expect(mocks.paper.undo).toHaveBeenCalledOnce();
  expect(mocks.paper.redo).not.toHaveBeenCalled();
});

test('blocks side-button navigation during a stroke without changing history or ending the stroke', async () => {
  await renderReadyApp(makeStore(), false);
  const canvas = document.querySelector('canvas')!;
  mocks.paper.isStrokeActive = true;
  try {
    for (const button of [3, 4]) {
      for (const type of ['mousedown', 'mouseup', 'auxclick']) {
        expect(dispatchHistoryMouse(canvas, type, button).defaultPrevented).toBe(true);
      }
    }
    expect(mocks.paper.undo).not.toHaveBeenCalled();
    expect(mocks.paper.redo).not.toHaveBeenCalled();
    expect(mocks.paper.isStrokeActive).toBe(true);
  } finally {
    mocks.paper.isStrokeActive = false;
  }
});

test('blocks canvas history while Workspace operations are busy and leaves retargeted events alone', async () => {
  await renderReadyApp(makeStore(), false);
  const canvas = document.querySelector('canvas')!;
  act(() => document.querySelector<HTMLButtonElement>('[data-testid="workspace-failing-operation"]')!.click());
  expect(document.querySelector('.app-shell')!.hasAttribute('inert')).toBe(true);
  for (const button of [3, 4]) {
    for (const type of ['mousedown', 'mouseup', 'auxclick']) {
      expect(dispatchHistoryMouse(canvas, type, button).defaultPrevented).toBe(true);
      expect(dispatchHistoryMouse(document.body, type, button).defaultPrevented).toBe(false);
    }
  }
  expect(mocks.paper.undo).not.toHaveBeenCalled();
  expect(mocks.paper.redo).not.toHaveBeenCalled();
  await vi.waitFor(() => expect(document.querySelector('.app-shell')!.hasAttribute('inert')).toBe(false));
  dispatchHistoryMouse(canvas, 'mousedown', 3);
  expect(mocks.paper.undo).toHaveBeenCalledOnce();
});

test('blocks side-button navigation before the Paper runtime exists and removes listeners on unmount', async () => {
  let resolvePaper!: (paper: typeof mocks.paper) => void;
  vi.spyOn(N1Paper, 'create').mockReturnValueOnce(new Promise((resolve) => { resolvePaper = resolve; }) as never);
  const container = document.createElement('div');
  document.body.append(container);
  await act(async () => {
    root = createRoot(container);
    root.render(<App templateStore={makeStore()} />);
  });
  const canvas = document.querySelector('canvas')!;
  for (const type of ['mousedown', 'mouseup', 'auxclick']) {
    expect(dispatchHistoryMouse(canvas, type, 3).defaultPrevented).toBe(true);
  }
  expect(mocks.paper.undo).not.toHaveBeenCalled();
  act(() => root?.unmount());
  root = undefined;
  expect(dispatchHistoryMouse(canvas, 'mousedown', 3).defaultPrevented).toBe(false);
  await act(async () => { resolvePaper(mocks.paper); });
});

test('keeps navigation blocked when the runtime initializes between a press and release', async () => {
  let resolvePaper!: (paper: typeof mocks.paper) => void;
  vi.spyOn(N1Paper, 'create').mockReturnValueOnce(new Promise((resolve) => { resolvePaper = resolve; }) as never);
  const container = document.createElement('div');
  document.body.append(container);
  await act(async () => {
    root = createRoot(container);
    root.render(<App templateStore={makeStore()} />);
  });
  expect(dispatchHistoryMouse(document.querySelector('canvas')!, 'mousedown', 3).defaultPrevented).toBe(true);
  await act(async () => { resolvePaper(mocks.paper); });
  await vi.waitFor(() => expect(document.querySelector('[data-testid="toolbar"]')).not.toBeNull());
  for (const type of ['mouseup', 'auxclick']) {
    expect(dispatchHistoryMouse(document.querySelector('canvas')!, type, 3).defaultPrevented).toBe(true);
  }
  expect(mocks.paper.undo).not.toHaveBeenCalled();
  expect(mocks.paper.redo).not.toHaveBeenCalled();
});

test('destroys the persistence status presenter when the App unmounts', async () => {
  await renderReadyApp(makeStore(), false);
  expect(mocks.statusPanels).toHaveLength(1);
  const panel = mocks.statusPanels[0];
  expect(panel.destroy).not.toHaveBeenCalled();

  act(() => root?.unmount());
  root = undefined;

  expect(panel.destroy).toHaveBeenCalledOnce();
});

test('keeps a long Shader warning and its close button within the 360px Canvas', async () => {
  const originalViewport = { width: window.innerWidth, height: window.innerHeight };
  try {
    await page.viewport(360, 800);
    await document.fonts.ready;
    mocks.paper.layers.items = ['layer-1', 'layer-2', 'layer-3'].map((id) => mocks.makeLayer(id));
    // Version and fallback warnings share the same layout; use the longer message.
    mocks.paper.importPaperFile.mockResolvedValueOnce({
      shaderParameterWarnings: [],
      shaderVersionWarnings: [
        { layerId: 'layer-1', fileShaderApiVersion: 1, materialShaderApiVersion: 3 },
        { layerId: 'layer-3', fileShaderApiVersion: 2, materialShaderApiVersion: 3 },
      ],
    });
    const container = await renderReadyApp(makeStore(), false);
    container.style.height = '100dvh';
    const canvasArea = document.querySelector('.canvas-area')!;
    const warning = document.querySelector('[data-slot="paper-shader-version-warning"]')!;
    expectMobileBounds(warning, canvasArea);
    for (const child of warning.children) expectMobileBounds(child, warning);
    expect(warning.scrollWidth).toBeLessThanOrEqual(warning.clientWidth + 1);
    const close = warning.querySelector<HTMLButtonElement>('button')!;
    const rect = close.getBoundingClientRect();
    expect(close.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2))).toBe(true);
  } finally {
    await page.viewport(originalViewport.width, originalViewport.height);
  }
});

test('Layer 错误经完整组件链进入顶部 Notice，滚动后仍可见且仅手动关闭', async () => {
  mocks.paper.layers.items = Array.from({ length: 24 }, (_, index) => mocks.makeLayer(`layer-${index + 1}`));
  const container = await renderReadyApp(makeStore(), false);
  container.style.height = '100dvh';
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="打开图层侧栏"]')!.click());
  const content = document.querySelector<HTMLElement>('.layer-sidebar-content')!;
  content.scrollTop = content.scrollHeight;
  expect(content.scrollTop).toBeGreaterThan(0);
  mocks.paper.layers.add.mockImplementationOnce(() => { throw new Error('Layer add failed'); });
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    act(() => document.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!.click());
    const notice = document.querySelector<HTMLElement>('[data-slot="paper-error"]')!;
    expect(notice.textContent).toContain('Layer add failed');
    expect(document.querySelector('[data-slot="notice-region"]')!.contains(notice)).toBe(true);
    expect(document.querySelectorAll('[role="alert"]')).toHaveLength(1);
    expect(content.querySelector('[role="alert"]')).toBeNull();
    expectMobileBounds(notice, document.querySelector('.canvas-area'));
    const close = notice.querySelector<HTMLButtonElement>('[aria-label="关闭错误提示"]')!;
    const rect = close.getBoundingClientRect();
    expect(close.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2))).toBe(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(document.querySelector('[data-slot="paper-error"]')).toBe(notice);
    act(() => close.click());
    expect(document.querySelector('[data-slot="paper-error"]')).toBeNull();
    expect(content.querySelector('[role="alert"]')).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

test('stacks the area error and Shader warnings in one normal-flow notice region', async () => {
  mocks.paper.getShaderFallbackLayers.mockReturnValue([{ id: 'layer-1' }]);
  await renderReadyApp(makeStore(), false);

  await act(async () => {
    document.querySelector<HTMLButtonElement>('[data-testid="workspace-failing-operation"]')!.click();
    await Promise.resolve();
  });
  await vi.waitFor(() => expect(document.querySelector('[data-slot="paper-error"]')).not.toBeNull());

  const region = document.querySelector<HTMLElement>('[data-slot="notice-region"]')!;
  const error = document.querySelector<HTMLElement>('[data-slot="paper-error"]')!;
  const warning = document.querySelector<HTMLElement>('[data-slot="paper-shader-fallback-warning"]')!;
  expect(error.id).toBe('error-message');
  expect(error.textContent).toContain('操作失败示例');
  expect(region.contains(error)).toBe(true);
  expect(region.contains(warning)).toBe(true);

  // Notices keep normal flow inside the region, so they cannot overlap each other.
  expect(getComputedStyle(error).position).toBe('static');
  expect(getComputedStyle(warning).position).toBe('static');
  const errorRect = error.getBoundingClientRect();
  const warningRect = warning.getBoundingClientRect();
  expect(errorRect.height).toBeGreaterThan(0);
  expect(warningRect.height).toBeGreaterThan(0);
  expect(errorRect.bottom).toBeLessThanOrEqual(warningRect.top + 0.5);
  const canvasArea = document.querySelector('.canvas-area')!;
  expectMobileBounds(error, canvasArea);
  expectMobileBounds(warning, canvasArea);

  // The presenter is mocked in this suite: exercise both slots' shared class
  // contract to check their order, wrapping and coexistence with long messages.
  const status = document.querySelector<HTMLElement>('#paper-status')!;
  const viewLink = document.querySelector<HTMLElement>('#paper-view-link-status')!;
  for (const slot of [status, viewLink]) {
    expect(region.contains(slot)).toBe(true);
    expect(getComputedStyle(slot).display).toBe('none');
  }
  const originalViewport = { width: window.innerWidth, height: window.innerHeight };
  try {
    for (const width of [240, 360, 1280]) {
      await page.viewport(width, 800);
      status.textContent = '正在保存…';
      viewLink.textContent = '已取消联动：仅移动和缩放当前图层';
      for (const slot of [status, viewLink]) slot.classList.add('ui-status', 'ui-status--visible');
      const statusRect = status.getBoundingClientRect();
      const viewLinkRect = viewLink.getBoundingClientRect();
      expect(statusRect.height).toBeGreaterThan(0);
      expect(viewLinkRect.height).toBeGreaterThan(0);
      expect(statusRect.bottom).toBeLessThanOrEqual(viewLinkRect.top);
      expect(viewLinkRect.bottom).toBeLessThanOrEqual(error.getBoundingClientRect().top);
      expect(error.getBoundingClientRect().bottom).toBeLessThanOrEqual(warning.getBoundingClientRect().top);
      for (const slot of [status, viewLink]) expectMobileBounds(slot, canvasArea);
      expect(viewLink.scrollWidth).toBeLessThanOrEqual(viewLink.clientWidth);
      status.classList.replace('ui-status--visible', 'ui-status--fading');
      expect(status.getBoundingClientRect().height).toBe(statusRect.height);
      expect(viewLink.getBoundingClientRect().top).toBe(viewLinkRect.top);
      status.classList.remove('ui-status--fading');
      expect(getComputedStyle(status).display).toBe('none');
      expect(viewLink.getBoundingClientRect().top).toBeLessThan(viewLinkRect.top);
      viewLink.classList.remove('ui-status--visible');
      expect(getComputedStyle(viewLink).display).toBe('none');
    }
  } finally {
    await page.viewport(originalViewport.width, originalViewport.height);
  }
});

test('当前编辑区被阻止书写时，经画布链路在 NoticeRegion 显示可关闭的原因提示', async () => {
  await renderReadyApp(makeStore(), false);

  emitDrawingBlocked({ reason: 'layer-disabled' });
  const disabled = drawingBlockedNotice();
  expect(disabled).not.toBeNull();
  expect(disabled!.getAttribute('role')).toBe('status');
  expect(disabled!.getAttribute('aria-live')).toBe('polite');
  expect(disabled!.getAttribute('data-tone')).toBe('info');
  expect(disabled!.textContent).toContain('当前图层已禁用，请启用图层或切换到其他可绘制图层后书写。');
  expect(document.querySelector('[data-slot="notice-region"]')!.contains(disabled)).toBe(true);
  // A legal activation that only lacks stroke input is not an SDK error.
  expect(document.querySelector('[data-slot="paper-error"]')).toBeNull();

  act(() => disabled!.querySelector<HTMLButtonElement>('[aria-label="关闭书写提示"]')!.click());
  expect(drawingBlockedNotice()).toBeNull();

  emitDrawingBlocked({ reason: 'shader-does-not-accept-strokes' });
  const strokes = drawingBlockedNotice();
  expect(strokes).not.toBeNull();
  expect(strokes!.getAttribute('role')).toBe('status');
  expect(strokes!.textContent).toContain('当前图层效果不使用本层笔画，请切换到笔画图层后书写。');
  expect(strokes!.querySelector('[role="alert"]')).toBeNull();

  emitDrawingBlocked(null);
  expect(drawingBlockedNotice()).toBeNull();
});

test('书写阻止提示 2.5 秒后自动清除，重复反馈刷新时长且不堆叠', async () => {
  await renderReadyApp(makeStore(), false);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    emitDrawingBlocked({ reason: 'layer-disabled' });
    const notice = drawingBlockedNotice();
    expect(notice).not.toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(2499); });
    expect(drawingBlockedNotice()).toBe(notice);
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(drawingBlockedNotice()).toBeNull();

    emitDrawingBlocked({ reason: 'layer-disabled' });
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    emitDrawingBlocked({ reason: 'shader-does-not-accept-strokes' });
    expect(document.querySelectorAll('[data-slot="paper-drawing-blocked"]')).toHaveLength(1);
    const refreshed = drawingBlockedNotice()!;
    expect(refreshed.textContent).toContain('不使用本层笔画');
    // The later gesture restarts the lifetime instead of expiring the earlier one.
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(drawingBlockedNotice()).toBe(refreshed);
    await act(async () => { await vi.advanceTimersByTimeAsync(500); });
    expect(drawingBlockedNotice()).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

test('重新加载 Paper 后清除书写阻止提示，未就绪时不接受旧反馈', async () => {
  await renderReadyApp(makeStore(), false);

  emitDrawingBlocked({ reason: 'layer-disabled' });
  expect(drawingBlockedNotice()).not.toBeNull();

  // Reopening the Paper replaces the loaded document that owns the notice lifetime.
  act(() => document.querySelector<HTMLButtonElement>('[data-testid="paper-loaded"]')!.click());
  expect(drawingBlockedNotice()).toBeNull();

  act(() => document.querySelector<HTMLButtonElement>('[data-testid="paper-failed"]')!.click());
  emitDrawingBlocked({ reason: 'shader-does-not-accept-strokes' });
  expect(drawingBlockedNotice()).toBeNull();

  act(() => document.querySelector<HTMLButtonElement>('[data-testid="paper-loaded"]')!.click());
  emitDrawingBlocked({ reason: 'shader-does-not-accept-strokes' });
  expect(drawingBlockedNotice()).not.toBeNull();
});

test('书写阻止提示不替换或清除已有的错误与 Shader 提示', async () => {
  mocks.paper.getShaderFallbackLayers.mockReturnValue([{ id: 'layer-1' }]);
  await renderReadyApp(makeStore(), false);

  await act(async () => {
    document.querySelector<HTMLButtonElement>('[data-testid="workspace-failing-operation"]')!.click();
    await Promise.resolve();
  });
  await vi.waitFor(() => expect(document.querySelector('[data-slot="paper-error"]')).not.toBeNull());
  await vi.waitFor(() => expect(document.querySelector('.app-shell')!.hasAttribute('inert')).toBe(false));
  const error = document.querySelector<HTMLElement>('[data-slot="paper-error"]')!;
  const warning = document.querySelector<HTMLElement>('[data-slot="paper-shader-fallback-warning"]')!;
  expect(error.textContent).toContain('操作失败示例');
  expect(error.getAttribute('role')).toBe('alert');

  emitDrawingBlocked({ reason: 'shader-does-not-accept-strokes' });
  const notice = drawingBlockedNotice()!;
  expect(notice).not.toBeNull();
  expect(document.querySelector('[data-slot="paper-error"]')).toBe(error);
  expect(document.querySelector('[data-slot="paper-shader-fallback-warning"]')).toBe(warning);

  act(() => notice.querySelector<HTMLButtonElement>('[aria-label="关闭书写提示"]')!.click());
  expect(drawingBlockedNotice()).toBeNull();
  expect(document.querySelector('[data-slot="paper-error"]')).toBe(error);
  expect(document.querySelector('[data-slot="paper-shader-fallback-warning"]')).toBe(warning);
});

test('keeps the boot barrier and explains a fatal initialization error', async () => {
  installBootMarkup();
  vi.spyOn(N1Paper, 'create').mockRejectedValueOnce(new Error('WebGPU unavailable'));

  const appContainer = document.querySelector('#root')!;
  await act(async () => {
    root = createRoot(appContainer);
    root.render(<App templateStore={makeStore()} />);
    await Promise.resolve();
  });

  await vi.waitFor(() => expect(document.querySelector('#boot-overlay')?.getAttribute('data-state')).toBe('error'));

  // A failure nobody classified keeps the barrier and swaps the loading line for
  // the explanation page; the raw sentence only appears as quoted detail.
  const failure = document.querySelector<HTMLElement>('#boot-failure')!;
  expect(failure.hidden).toBe(false);
  expect(document.activeElement).toBe(failure);
  expect(document.querySelector('#boot-failure-title')?.textContent).toBe('应用没能启动');
  expect(document.querySelector('#boot-failure-lead')?.textContent).toContain('未预期的错误');
  expect(document.querySelector('#boot-failure-steps-list')?.textContent).toContain('刷新页面再试一次');
  expect(document.querySelector('#boot-failure-detail-text')?.textContent).toBe('WebGPU unavailable');
  // Only a named WebGPU reason carries a browser-version table.
  expect(document.querySelector<HTMLElement>('#boot-failure-versions')!.hidden).toBe(true);
  // The one-line status would repeat the page's heading, so it is hidden.
  expect(document.querySelector('#boot-status')?.hasAttribute('hidden')).toBe(true);
  expect(document.querySelector<HTMLAnchorElement>('#boot-failure-report')?.href)
    .toContain(encodeURIComponent('[site] 应用没能启动'));
  expect(appContainer.hasAttribute('inert')).toBe(true);
});

test('releases the boot barrier when the initial Paper is recoverable', async () => {
  installBootMarkup();
  mocks.workspace.loadPaper.mockRejectedValueOnce(new Error('corrupt Paper'));
  vi.spyOn(N1Paper, 'create').mockResolvedValueOnce(mocks.paper as never);

  const appContainer = document.querySelector('#root')!;
  await act(async () => {
    root = createRoot(appContainer);
    root.render(<App templateStore={makeStore()} />);
    await Promise.resolve();
    await Promise.resolve();
  });

  await vi.waitFor(() => expect(document.querySelector('[data-slot="paper-load-failure"]')).not.toBeNull());
  await vi.waitFor(() => expect(document.querySelector('#boot-overlay')).toBeNull());
  expect(appContainer.hasAttribute('inert')).toBe(false);
  expect(document.querySelector('[data-testid="paper-switch"]')).not.toBeNull();
  expect(document.querySelector('[data-testid="paper-create"]')).not.toBeNull();
});

test('reports normal boot phases and closes after the initial Paper is ready', async () => {
  installBootMarkup();

  let resolveWorkspace!: () => void;
  const workspaceReady = new Promise<null>((resolve) => { resolveWorkspace = () => resolve(null); });
  mocks.workspace.initialize.mockImplementationOnce(() => workspaceReady);

  let resolvePaper!: (paper: typeof mocks.paper) => void;
  const paperReady = new Promise<typeof mocks.paper>((resolve) => { resolvePaper = resolve; });
  const create = vi.spyOn(N1Paper, 'create').mockReturnValueOnce(paperReady as never);

  let resolveInitialLoad!: (bytes: Uint8Array<ArrayBuffer>) => void;
  const initialLoad = new Promise<Uint8Array<ArrayBuffer>>((resolve) => { resolveInitialLoad = resolve; });
  mocks.workspace.loadPaper.mockImplementationOnce(() => initialLoad);

  const appContainer = document.querySelector('#root')!;
  await act(async () => {
    root = createRoot(appContainer);
    root.render(<App templateStore={makeStore()} />);
    await Promise.resolve();
  });

  // The stored Paper decides the fresh-Paper description, so the Workspace opens first.
  // The boot line is written in whatever language this page load resolved, so the
  // expectation comes from the dictionary instead of spelling the sentence here.
  await vi.waitFor(() => expect(document.querySelector('#boot-status-text')?.textContent).toBe(t('boot.status.openingWorkspace')));
  expect(appContainer.hasAttribute('inert')).toBe(true);

  await act(async () => {
    resolveWorkspace();
    await Promise.resolve();
  });
  await vi.waitFor(() => expect(document.querySelector('#boot-status-text')?.textContent).toBe(t('boot.status.startingEngine')));

  await act(async () => {
    resolvePaper(mocks.paper);
    await Promise.resolve();
  });
  expect(create).toHaveBeenCalledOnce();
  // An existing Paper is imported over the runtime, so it needs no App description.
  expect(create.mock.calls[0][0]).not.toHaveProperty('layers');
  expect(mocks.paper.animation.setFrameRate).toHaveBeenCalledOnce();
  expect(mocks.paper.animation.setFrameRate).toHaveBeenCalledWith(Infinity);
  await vi.waitFor(() => expect(document.querySelector('#boot-status-text')?.textContent).toBe(t('boot.status.openingPaper')));
  expect(appContainer.hasAttribute('inert')).toBe(true);

  await act(async () => {
    resolveInitialLoad(new Uint8Array(new ArrayBuffer(0)));
    await Promise.resolve();
  });
  await vi.waitFor(() => expect(document.querySelector('[data-testid="toolbar"]')).not.toBeNull());
  await vi.waitFor(() => expect(document.querySelector('#boot-overlay')).toBeNull());
  expect(appContainer.hasAttribute('inert')).toBe(false);
});

test('creates the first runtime Paper as a Logo Paper when the Workspace has none', async () => {
  installBootMarkup();
  mocks.workspace.getCurrentPaperId.mockImplementationOnce(() => null);
  const logoLayers = Array.from({ length: 5 }, (_, index) => mocks.makeLayer(`layer-${index + 1}`));
  mocks.paper.layers.items = logoLayers;
  mocks.paper.layers.active = logoLayers[3];
  const create = vi.spyOn(N1Paper, 'create').mockResolvedValue(mocks.paper as never);
  const container = document.createElement('div');
  document.body.append(container);

  await act(async () => {
    root = createRoot(container);
    root.render(<App templateStore={makeStore()} />);
    await Promise.resolve();
    await Promise.resolve();
  });

  await vi.waitFor(() => expect(document.querySelector('[data-testid="toolbar"]')).not.toBeNull());
  const options = create.mock.calls[0][0] as unknown as { layers?: { shaderSource?: string }[]; activeLayerIndex?: number };
  const layers = options.layers ?? [];
  // Grid paper, the two brushes that carry the Logo, the blank ink Layer the user
  // starts on, and the leaves effect on top. The pointer ring is not part of it.
  expect(layers).toHaveLength(5);
  expect(layers.map((layer) => layer.shaderSource === undefined)).toEqual([false, false, false, true, false]);
  expect(layers.map((layer) => layer.shaderSource)).not.toContain(PAPER_HUD_SHADER_SOURCE);
  expect(options.activeLayerIndex).toBe(3);
  // The Logo is drawn once per brush Layer before anything is persisted, and the
  // replay returns to the Layer the user starts on.
  expect(mocks.paper.beginStroke).toHaveBeenCalledTimes(6);
  expect(mocks.paper.endStroke).toHaveBeenCalledTimes(6);
  expect(mocks.paper.layers.activate.mock.calls.map(([layer]) => layer)).toEqual([logoLayers[1], logoLayers[2], logoLayers[3]]);
  expect(mocks.paper.layers.active).toBe(logoLayers[3]);
  // The described Layers are what the Logo Paper persists.
  expect(mocks.workspace.createPaper).toHaveBeenCalledWith(mocks.paper.exportPaperFile.mock.results[0].value);
});

test('writes nothing when the App unmounts while the runtime Paper is still being created', async () => {
  installBootMarkup();
  mocks.workspace.getCurrentPaperId.mockImplementationOnce(() => null);
  let resolvePaper!: (paper: typeof mocks.paper) => void;
  const paperReady = new Promise<typeof mocks.paper>((resolve) => { resolvePaper = resolve; });
  vi.spyOn(N1Paper, 'create').mockReturnValueOnce(paperReady as never);
  const container = document.createElement('div');
  document.body.append(container);

  await act(async () => {
    root = createRoot(container);
    root.render(<App templateStore={makeStore()} />);
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(document.querySelector('#boot-status-text')?.textContent).toBe(t('boot.status.startingEngine'));

  act(() => { root?.unmount(); });
  await act(async () => {
    resolvePaper(mocks.paper);
    await Promise.resolve();
    await Promise.resolve();
  });

  expect(mocks.workspace.createPaper).not.toHaveBeenCalled();
  expect(mocks.paper.deviceLostListenerCount()).toBe(0);
  expect(mocks.paper.layers.items).toHaveLength(1);
});

test('applies and persists every animation frame-rate preset immediately', async () => {
  installBootMarkup();
  await renderReadyApp(makeStore(), false);

  act(() => document.querySelector<HTMLButtonElement>('[data-testid="open-settings"]')!.click());
  await vi.waitFor(() => expect(document.querySelector(`[role="dialog"][aria-label="${t('settings.title')}"]`)).not.toBeNull());

  const dialog = document.querySelector(`[role="dialog"][aria-label="${t('settings.title')}"]`)!;
  expect(dialog.querySelector('select')).toBeNull();
  const slider = dialog.querySelector<HTMLInputElement>('#animation-frame-rate input')!;
  expect(slider.type).toBe('range');
  expect([slider.min, slider.max, slider.step]).toEqual(['0', '4', '1']);
  expect(Array.from(slider.closest('[data-slot="slider"]')!.querySelectorAll('[data-slot="slider-tick"]')).map((tick) => tick.textContent)).toEqual([t('setting.frameRate.off'), '15', '30', '60', t('setting.frameRate.unlimited')]);
  expect(slider.value).toBe('4');
  expect(slider.getAttribute('aria-valuetext')).toBe(t('setting.frameRate.unlimited'));
  expect(dialog.querySelector('#animation-frame-rate output')?.textContent).toBe(t('setting.frameRate.unlimited'));

  const presets = [
    [0, 'off', 0, t('setting.frameRate.off')],
    [1, '15', 15, '15 FPS'],
    [2, '30', 30, '30 FPS'],
    [3, '60', 60, '60 FPS'],
    [4, 'display', Infinity, t('setting.frameRate.unlimited')],
  ] as const;
  for (const [index, setting, frameRate, label] of presets) {
    changeRangeValue(slider, index);
    expect(slider.value).toBe(String(index));
    expect(mocks.paper.animation.setFrameRate).toHaveBeenLastCalledWith(frameRate);
    expect(window.localStorage.getItem(ANIMATION_FRAME_RATE_STORAGE_KEY)).toBe(setting);
    expect(slider.getAttribute('aria-valuetext')).toBe(label);
    expect(dialog.querySelector('#animation-frame-rate output')?.textContent).toBe(label);
  }
});

test('persists speed-smoothing strength, maps it for input, and restores disabled smoothing on reload', async () => {
  installBootMarkup();
  await renderReadyApp(makeStore(), false);
  act(() => document.querySelector<HTMLButtonElement>('[data-testid="open-settings"]')!.click());
  const slider = document.querySelector<HTMLInputElement>('#speed-smoothing-strength input')!;
  expect(slider.value).toBe('20');
  for (const value of ['30', '0']) {
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(slider, value);
      slider.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(slider.value).toBe(value);
    expect(window.localStorage.getItem(SPEED_SMOOTHING_STORAGE_KEY)).toBe(value);
    expect(document.querySelector('canvas')?.getAttribute('data-speed-window-ms')).toBe(value);
  }
  expect(slider.getAttribute('aria-valuetext')).toBe(t('setting.speedSmoothing.offValue'));
  expect(document.querySelector('#speed-smoothing-strength output')?.textContent).toBe(t('setting.smoothingStrength.zero'));

  act(() => root?.unmount());
  root = undefined;
  installBootMarkup();
  await renderReadyApp(makeStore(), false);
  act(() => document.querySelector<HTMLButtonElement>('[data-testid="open-settings"]')!.click());
  expect(document.querySelector<HTMLInputElement>('#speed-smoothing-strength input')?.value).toBe('0');
  expect(document.querySelector('canvas')?.getAttribute('data-speed-window-ms')).toBe('0');
});

test('persists position-smoothing strength, maps it for input, and restores disabled smoothing on reload', async () => {
  installBootMarkup();
  await renderReadyApp(makeStore(), false);
  act(() => document.querySelector<HTMLButtonElement>('[data-testid="open-settings"]')!.click());
  const slider = document.querySelector<HTMLInputElement>('#position-smoothing-strength input')!;
  expect(slider.value).toBe('20');
  for (const value of ['30', '0']) {
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(slider, value);
      slider.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(slider.value).toBe(value);
    expect(document.querySelector<HTMLInputElement>('#speed-smoothing-strength input')?.value).toBe('20');
    expect(document.querySelector('canvas')?.getAttribute('data-speed-window-ms')).toBe('20');
    expect(window.localStorage.getItem(POSITION_SMOOTHING_STORAGE_KEY)).toBe(value);
    expect(document.querySelector('canvas')?.getAttribute('data-position-window-ms')).toBe(value);
  }
  expect(slider.getAttribute('aria-valuetext')).toBe(t('setting.positionSmoothing.offValue'));
  expect(document.querySelector('#position-smoothing-strength output')?.textContent).toBe('0（关闭）');

  act(() => root?.unmount());
  root = undefined;
  installBootMarkup();
  await renderReadyApp(makeStore(), false);
  act(() => document.querySelector<HTMLButtonElement>('[data-testid="open-settings"]')!.click());
  expect(document.querySelector<HTMLInputElement>('#position-smoothing-strength input')?.value).toBe('0');
  expect(document.querySelector('canvas')?.getAttribute('data-position-window-ms')).toBe('0');
});

test('offers DPR-dependent render-resolution presets and persists a chosen manual percent', async () => {
  installBootMarkup();
  vi.spyOn(window, 'devicePixelRatio', 'get').mockReturnValue(2);
  await renderReadyApp(makeStore(), false);

  act(() => document.querySelector<HTMLButtonElement>('[data-testid="open-settings"]')!.click());
  const dialog = document.querySelector(`[role="dialog"][aria-label="${t('settings.title')}"]`)!;
  const slider = dialog.querySelector<HTMLInputElement>('#render-resolution input')!;
  expect(slider.type).toBe('range');
  expect([slider.min, slider.max, slider.step]).toEqual(['0', '9', '1']);
  expect(Array.from(slider.closest('[data-slot="slider"]')!.querySelectorAll('[data-slot="slider-tick"]')).map((tick) => tick.textContent)).toEqual(['10', '20', '30', '40', '50', '60', '自动', '80', '90', '100']);
  // The auto preset owns the 70% slot at DPR 2, so the slider keeps ten stops.
  expect(slider.value).toBe('6');
  expect(slider.getAttribute('aria-valuetext')).toBe('自动（当前 70%）');
  expect(dialog.querySelector('#render-resolution output')?.textContent).toBe('自动（当前 70%）');

  const manualPresets = [
    [0, '10'], [1, '20'], [2, '30'], [3, '40'], [4, '50'], [5, '60'], [7, '80'], [8, '90'], [9, '100'],
  ] as const;
  for (const [index, percent] of manualPresets) {
    changeRangeValue(slider, index);
    expect(slider.value).toBe(String(index));
    expect(window.localStorage.getItem(RENDER_RESOLUTION_STORAGE_KEY)).toBe(percent);
    expect(slider.getAttribute('aria-valuetext')).toBe(`${percent}%`);
    expect(dialog.querySelector('#render-resolution output')?.textContent).toBe(`${percent}%`);
  }
});

test('saves auto from the overlapping preset and keeps the choice across DPR changes', async () => {
  installBootMarkup();
  vi.spyOn(window, 'devicePixelRatio', 'get').mockReturnValue(2);
  await renderReadyApp(makeStore(), false);

  act(() => document.querySelector<HTMLButtonElement>('[data-testid="open-settings"]')!.click());
  const dialog = document.querySelector(`[role="dialog"][aria-label="${t('settings.title')}"]`)!;
  const slider = dialog.querySelector<HTMLInputElement>('#render-resolution input')!;
  expect(slider.value).toBe('6');

  changeRangeValue(slider, 5);
  expect(window.localStorage.getItem(RENDER_RESOLUTION_STORAGE_KEY)).toBe('60');

  // Picking the stop that merged with auto stores the auto preset, not 70%.
  changeRangeValue(slider, 6);
  expect(window.localStorage.getItem(RENDER_RESOLUTION_STORAGE_KEY)).toBe('auto');
  expect(slider.value).toBe('6');
  expect(slider.getAttribute('aria-valuetext')).toBe('自动（当前 70%）');

  // Below the floor threshold the automatic tick is inserted between two deciles.
  vi.spyOn(window, 'devicePixelRatio', 'get').mockReturnValue(1.4);
  act(() => window.dispatchEvent(new Event('resize')));
  expect([slider.min, slider.max, slider.step]).toEqual(['0', '10', '1']);
  expect(Array.from(slider.closest('[data-slot="slider"]')!.querySelectorAll('[data-slot="slider-tick"]')).map((tick) => tick.textContent)).toEqual(['10', '20', '30', '40', '50', '60', '70', '自动', '80', '90', '100']);
  // Auto stays auto; only its percent label follows the DPR.
  expect(slider.value).toBe('7');
  expect(slider.getAttribute('aria-valuetext')).toBe('自动（当前 71.43%）');
  expect(window.localStorage.getItem(RENDER_RESOLUTION_STORAGE_KEY)).toBe('auto');

  changeRangeValue(slider, 8);
  expect(window.localStorage.getItem(RENDER_RESOLUTION_STORAGE_KEY)).toBe('80');
  expect(slider.getAttribute('aria-valuetext')).toBe('80%');

  vi.spyOn(window, 'devicePixelRatio', 'get').mockReturnValue(2);
  act(() => window.dispatchEvent(new Event('resize')));
  // A manual percent keeps its meaning when the stops are rebuilt.
  expect(slider.value).toBe('7');
  expect(slider.getAttribute('aria-valuetext')).toBe('80%');
  expect(dialog.querySelector('#render-resolution output')?.textContent).toBe('80%');
  expect(window.localStorage.getItem(RENDER_RESOLUTION_STORAGE_KEY)).toBe('80');
});

test('keeps a saved manual percent that overlaps auto without migrating it', async () => {
  installBootMarkup();
  window.localStorage.setItem(RENDER_RESOLUTION_STORAGE_KEY, '70');
  vi.spyOn(window, 'devicePixelRatio', 'get').mockReturnValue(2);
  await renderReadyApp(makeStore(), false);

  act(() => document.querySelector<HTMLButtonElement>('[data-testid="open-settings"]')!.click());
  const dialog = document.querySelector(`[role="dialog"][aria-label="${t('settings.title')}"]`)!;
  const slider = dialog.querySelector<HTMLInputElement>('#render-resolution input')!;
  // The saved manual value maps onto the merged stop and keeps its own output.
  expect(slider.value).toBe('6');
  expect(slider.getAttribute('aria-valuetext')).toBe('70%');
  expect(dialog.querySelector('#render-resolution output')?.textContent).toBe('70%');
  expect(window.localStorage.getItem(RENDER_RESOLUTION_STORAGE_KEY)).toBe('70');
});

test('applies a saved animation setting while creating the Paper', async () => {
  installBootMarkup();
  window.localStorage.setItem(ANIMATION_FRAME_RATE_STORAGE_KEY, '60');

  await renderReadyApp(makeStore(), false);

  expect(mocks.paper.animation.setFrameRate).toHaveBeenCalledWith(60);
});

function changeEditorDraft(source: string) {
  const textarea = document.querySelector<HTMLTextAreaElement>('[aria-label="WGSL 草稿"]')!;
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
  act(() => {
    setter?.call(textarea, source);
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

test('Shader typing updates the editor without rendering Sidebar and applies the latest draft', async () => {
  await renderReadyApp(makeStore());
  vi.mocked(Sidebar).mockClear();
  const source = '// draft\n'.repeat(1500);
  changeEditorDraft(source);
  changeEditorDraft(`${source}// latest`);

  expect(Sidebar).not.toHaveBeenCalled();
  expect(document.querySelector<HTMLTextAreaElement>('[aria-label="WGSL 草稿"]')!.value).toBe(`${source}// latest`);
  expect(document.querySelector('[data-apply-state="dirty"]')).not.toBeNull();
  expect(mocks.material.setShaderSource).not.toHaveBeenCalled();

  const apply = [...document.querySelectorAll<HTMLButtonElement>('[data-slot="shader-editor-modal"] button')]
    .find((button) => button.textContent === '应用')!;
  await act(async () => { apply.click(); });
  expect(mocks.material.setShaderSource).toHaveBeenCalledWith(`${source}// latest`);
  expect(document.querySelector('[data-apply-state="applied"]')).not.toBeNull();
});

test.each([360, 1000, 1280])('opening Shader Editor dismisses only the overlay Layer Sidebar at %ipx', async (width) => {
  const previous = { width: window.innerWidth, height: window.innerHeight };
  try {
    await page.viewport(width, 800);
    await renderReadyApp(makeStore(), false);
    const shell = document.querySelector<HTMLElement>('.app-shell')!;
    const toggle = document.querySelector<HTMLButtonElement>('.layer-dock-toggle')!;
    act(() => toggle.click());
    const mode = width < 1280 ? 'overlay' : 'dock';
    await vi.waitFor(() => expect(shell.dataset.layerMode).toBe(mode));
    const paperMode = shell.dataset.paperMode;
    const trigger = document.querySelector<HTMLButtonElement>('[aria-label="编辑图层 0 Shader"]')!;
    act(() => { trigger.focus(); trigger.click(); });

    await vi.waitFor(() => expect(document.querySelector('[data-slot="shader-editor-modal"]')).not.toBeNull());
    expect(shell.dataset.layerMode).toBe(mode === 'overlay' ? 'hidden' : 'dock');
    expect(document.querySelector('.layer-sidebar') !== null).toBe(mode === 'dock');
    expect(toggle.getAttribute('aria-expanded')).toBe(String(mode === 'dock'));
    expect(shell.dataset.paperMode).toBe(paperMode);

    act(() => document.querySelector<HTMLButtonElement>('[aria-label="关闭 Shader 编辑器"]')!.click());
    await vi.waitFor(() => expect(document.querySelector('[data-slot="shader-editor-modal"]')).toBeNull());
    await vi.waitFor(() => expect(document.activeElement).toBe(mode === 'overlay' ? toggle : trigger));
    expect(shell.dataset.layerMode).toBe(mode === 'overlay' ? 'hidden' : 'dock');
  } finally {
    if (root) act(() => root?.unmount());
    root = undefined;
    await page.viewport(previous.width, previous.height);
  }
});

test.each([360, 1280])('writes applied parameters on the first opening and after reopening at %ipx', async (width) => {
  const previous = { width: window.innerWidth, height: window.innerHeight };
  const definitions: ShaderParamDefinition[] = [
    { name: 'n1_param_radius', line: 1, type: 'f32', control: 'number', defaultValue: 2, min: 0, max: 10 },
    { name: 'n1_param_enabled', line: 2, type: 'bool', control: 'switch', defaultValue: false },
    { name: 'n1_param_tint', line: 3, type: 'color', control: 'color_picker', defaultValue: '#123456FF' },
  ];
  let values: Record<string, ShaderParamValue> = Object.fromEntries(definitions.map((definition) => [definition.name, definition.defaultValue]));
  vi.spyOn(mocks.material, 'getParameterDefinitions').mockImplementation(() => definitions);
  vi.spyOn(mocks.material, 'getParameterValues').mockImplementation(() => values);
  vi.spyOn(mocks.material, 'setParameter').mockImplementation((name: string, value: ShaderParamValue) => {
    values = { ...values, [name]: value };
  });
  try {
    await page.viewport(width, 800);
    await renderReadyApp(makeStore());
    for (let opening = 0; opening < 2; opening += 1) {
      const modal = document.querySelector<HTMLElement>('[data-slot="shader-editor-modal"]')!;
      expect(modal.querySelector('[role="tablist"]')).toBeNull();
      const number = modal.querySelector<HTMLButtonElement>('[role="slider"][aria-label="radius"]')!;
      const toggle = modal.querySelector<HTMLInputElement>('[role="switch"]')!;
      expect(number.disabled).toBe(false);
      expect(toggle.disabled).toBe(false);
      expect(number.getAttribute('aria-valuenow')).toBe(opening === 0 ? '2' : '10');
      expect(toggle.checked).toBe(opening === 1);
      act(() => number.dispatchEvent(new KeyboardEvent('keydown', { key: opening === 0 ? 'End' : 'Home', bubbles: true, cancelable: true })));
      expect(values.n1_param_radius).toBe(opening === 0 ? 10 : 0);
      act(() => toggle.click());
      expect(values.n1_param_enabled).toBe(opening === 0);
      const color = modal.querySelector<HTMLButtonElement>('[aria-label="编辑 tint"]')!;
      act(() => color.click());
      await vi.waitFor(() => expect(document.querySelector('[data-slot="shader-color-popover"][data-open]')).not.toBeNull());
      expect(document.querySelector<HTMLInputElement>('[aria-label="tint HEX"]')!.disabled).toBe(false);
      act(() => document.querySelector<HTMLButtonElement>('[aria-label="关闭 tint 颜色面板"]')!.click());
      expect(mocks.material.setShaderSource).not.toHaveBeenCalled();
      expect(modal.querySelector('[data-apply-state="applied"]')).not.toBeNull();
      act(() => modal.querySelector<HTMLButtonElement>('[aria-label="关闭 Shader 编辑器"]')!.click());
      await vi.waitFor(() => expect(document.querySelector('[data-slot="shader-editor-modal"]')).toBeNull());
      if (opening === 0) {
        openActiveLayerShaderAction('editor');
        await vi.waitFor(() => expect(document.querySelector('[data-slot="shader-editor-modal"]')).not.toBeNull());
      }
    }
    expect(mocks.material.setParameter.mock.calls).toEqual([
      ['n1_param_radius', 10], ['n1_param_enabled', true],
      ['n1_param_radius', 0], ['n1_param_enabled', false],
    ]);
  } finally {
    if (root) act(() => root?.unmount());
    root = undefined;
    await page.viewport(previous.width, previous.height);
  }
});

test('edits committed parameters inside the Shader editor and refreshes declarations only after apply', async () => {
  let definitions: ShaderParamDefinition[] = [{ name: 'n1_param_enabled', line: 1, type: 'bool', control: 'switch', defaultValue: false }];
  let values: Record<string, ShaderParamValue> = { n1_param_enabled: false };
  vi.spyOn(mocks.material, 'getParameterDefinitions').mockImplementation(() => definitions);
  vi.spyOn(mocks.material, 'getParameterValues').mockImplementation(() => values);
  const previous = { width: window.innerWidth, height: window.innerHeight };
  try {
    await page.viewport(1280, 800);
    await renderReadyApp(makeStore());
    const modal = document.querySelector<HTMLElement>('[data-slot="shader-editor-modal"]')!;
    const toggle = modal.querySelector<HTMLInputElement>('[role="switch"]')!;
    expect(toggle.disabled).toBe(false);
    expect(document.getElementById(toggle.getAttribute('aria-labelledby')!)?.textContent).toBe('enabled');
    act(() => toggle.click());
    expect(mocks.material.setParameter).toHaveBeenCalledWith('n1_param_enabled', true);
    expect(mocks.material.setShaderSource).not.toHaveBeenCalled();
    expect(document.querySelector('[data-apply-state="applied"]')).not.toBeNull();

    changeEditorDraft('source declaring replacement parameter');
    expect(modal.querySelector('[role="switch"]')).toBe(toggle);
    expect(document.querySelector('[data-slot="shader-editor-parameters-pane"]')?.textContent).toContain('已应用版本');
    mocks.material.setShaderSource.mockImplementationOnce(async () => {
      definitions = [{ name: 'n1_param_replacement', line: 1, type: 'bool', control: 'switch', defaultValue: true }];
      values = { n1_param_replacement: true };
    });
    const apply = [...document.querySelectorAll<HTMLButtonElement>('[data-slot="shader-editor-modal"] button')].find((button) => button.textContent === '应用')!;
    await act(async () => { apply.click(); });
    const replacement = modal.querySelector<HTMLInputElement>('[role="switch"]')!;
    expect(replacement).not.toBe(toggle);
    expect(document.getElementById(replacement.getAttribute('aria-labelledby')!)?.textContent).toBe('replacement');
    expect(replacement.checked).toBe(true);
    expect(document.querySelector('[data-apply-state="applied"]')).not.toBeNull();
  } finally {
    if (root) act(() => root?.unmount());
    root = undefined;
    await page.viewport(previous.width, previous.height);
  }
});

test('applying an unknown Shader parameter shows a diagnostic and a corrected apply clears it', async () => {
  let diagnostics: { line: number; column: number; message: string }[] = [];
  vi.spyOn(mocks.material, 'getShaderCompilationDiagnostics').mockImplementation(() => diagnostics);
  vi.spyOn(mocks.material, 'isUsingFallbackPipeline').mockImplementation(() => diagnostics.length > 0);
  await renderReadyApp(makeStore());
  vi.mocked(Sidebar).mockClear();
  const source = '/* @n1paper meta\nggg f32 11\n*/\n@fragment fn n1_fragment_main() -> @location(0) vec4f { return vec4f(1.0); }';
  changeEditorDraft(source);
  expect(document.querySelector('[data-slot="shader-fallback-warning"]')).toBeNull();
  mocks.material.setShaderSource.mockImplementationOnce(async () => {
    diagnostics = [{ line: 2, column: 1, message: 'Unknown shader parameter "ggg".' }];
  });
  const apply = () => [...document.querySelectorAll<HTMLButtonElement>('[data-slot="shader-editor-modal"] button')]
    .find((button) => button.textContent === '应用')!;
  await act(async () => { apply().click(); });
  expect(mocks.material.setShaderSource).toHaveBeenCalledWith(source);
  expect(document.querySelector('[data-slot="shader-fallback-warning"]')?.textContent).toContain('ggg');
  expect(document.querySelector('[data-slot="shader-fallback-warning"]')?.textContent).toContain('第 2 行');
  expect(document.querySelector('[data-slot="shader-parameter-warnings"]')).toBeNull();
  expect(document.querySelector('[data-apply-state="fallback"]')).not.toBeNull();
  expect(Sidebar).not.toHaveBeenCalled();

  changeEditorDraft(source.replace('ggg f32 11\n', ''));
  expect(document.querySelector('[data-slot="shader-fallback-warning"]')?.textContent).toContain('ggg');
  mocks.material.setShaderSource.mockImplementationOnce(async () => { diagnostics = []; });
  await act(async () => { apply().click(); });
  expect(document.querySelector('[data-slot="shader-fallback-warning"]')).toBeNull();
  expect(Sidebar).not.toHaveBeenCalled();
});

test('Shader apply refreshes Fallback diagnostics and successful recovery removes them', async () => {
  await renderReadyApp(makeStore());
  changeEditorDraft('invalid shader');
  mocks.material.setShaderSource.mockImplementationOnce(async () => {
    mocks.material.isUsingFallbackPipeline.mockReturnValue(true);
    mocks.material.getShaderCompilationDiagnostics.mockReturnValue([{ line: 4, column: 1, message: 'expected expression' }]);
  });
  const apply = () => [...document.querySelectorAll<HTMLButtonElement>('[data-slot="shader-editor-modal"] button')]
    .find((button) => button.textContent === '应用')!;
  try {
    await act(async () => { apply().click(); });
    expect(document.querySelector('[data-slot="shader-fallback-warning"]')?.textContent).toContain('expected expression');
    expect(document.querySelector('[data-apply-state="fallback"]')).not.toBeNull();
    changeEditorDraft('valid shader');
    mocks.material.setShaderSource.mockImplementationOnce(async () => {
      mocks.material.isUsingFallbackPipeline.mockReturnValue(false);
      mocks.material.getShaderCompilationDiagnostics.mockReturnValue([]);
    });
    await act(async () => { apply().click(); });
    expect(document.querySelector('[data-slot="shader-fallback-warning"]')).toBeNull();
    expect(document.querySelector('[data-apply-state="applied"]')).not.toBeNull();
  } finally {
    mocks.material.isUsingFallbackPipeline.mockReturnValue(false);
    mocks.material.getShaderCompilationDiagnostics.mockReturnValue([]);
  }
});

test('shows all fallback Layer numbers after initial Paper load and can be dismissed until reload', async () => {
  mocks.paper.layers.items = ['layer-1', 'layer-2', 'layer-3', 'layer-4'].map((id) => mocks.makeLayer(id));
  mocks.paper.getShaderFallbackLayers.mockReturnValue([{ id: 'layer-1' }, { id: 'layer-3' }, { id: 'layer-4' }]);

  await renderReadyApp(makeStore());
  const warning = document.querySelector<HTMLElement>('[data-slot="paper-shader-fallback-warning"]');
  expect(warning?.textContent).toContain('此 Paper 的 Layer 0、2、3 的 Shader 无法编译，已使用默认渲染。');

  act(() => warning?.querySelector('button')?.click());
  expect(document.querySelector('[data-slot="paper-shader-fallback-warning"]')).toBeNull();

  act(() => document.querySelector<HTMLButtonElement>('[data-testid="paper-loaded"]')?.click());
  expect(document.querySelector('[data-slot="paper-shader-fallback-warning"]')).not.toBeNull();
});

test('shows and dismisses Shader API version warnings for the loaded Paper', async () => {
  mocks.paper.layers.items = ['layer-1', 'layer-2', 'layer-3'].map((id) => mocks.makeLayer(id));
  mocks.paper.importPaperFile.mockResolvedValueOnce({
    shaderParameterWarnings: [],
    shaderVersionWarnings: [
      { layerId: 'layer-3', fileShaderApiVersion: 2, materialShaderApiVersion: 3 },
      { layerId: 'layer-1', fileShaderApiVersion: 1, materialShaderApiVersion: 3 },
    ],
  });

  await renderReadyApp(makeStore());
  const warning = document.querySelector<HTMLElement>('[data-slot="paper-shader-version-warning"]');
  expect(warning?.textContent).toContain('Layer 0（文件声明 Shader API v1，当前版本 v3）');
  expect(warning?.textContent).toContain('Layer 2（文件声明 Shader API v2，当前版本 v3）');
  expect(warning?.textContent).toContain('版本不兼容当前 Shader API，已保留源码并使用默认渲染。');
  expect(warning?.textContent).not.toContain('Layer 1');

  act(() => warning?.querySelector('button')?.click());
  expect(document.querySelector('[data-slot="paper-shader-version-warning"]')).toBeNull();

  // A later Paper load without a result clears the previous warning.
  act(() => document.querySelector<HTMLButtonElement>('[data-testid="paper-loaded"]')?.click());
  expect(document.querySelector('[data-slot="paper-shader-version-warning"]')).toBeNull();
});

function shaderParameterRecoveryNotice() {
  return document.querySelector<HTMLElement>('[data-slot="paper-shader-parameter-warning"]');
}

function shaderParameterRecoveryDetails(notice = shaderParameterRecoveryNotice()) {
  return notice?.querySelector<HTMLElement>('ul[aria-label="Shader 参数恢复详情"]') ?? null;
}

test('reports persisted Shader parameter recovery without blocking the Paper', async () => {
  mocks.paper.layers.items = ['layer-1', 'layer-2', 'layer-3'].map((id) => mocks.makeLayer(id));
  const recovery = {
    shaderVersionWarnings: [],
    // The SDK reports in English; the App explains the outcome in Chinese.
    shaderParameterWarnings: [
      { layerId: 'layer-3', code: 'unknown-parameter' as const, parameterName: 'n1_param_color', message: 'Saved parameter is not declared by this shader; ignored.' },
      { layerId: 'layer-1', code: 'invalid-value' as const, parameterName: 'n1_param_width', message: 'Expected a number but received a string; using the declared default.' },
      { layerId: 'layer-1', code: 'invalid-values' as const, parameterName: null, message: 'Saved shader parameter values must be an object; using declared defaults.' },
    ],
  };
  mocks.paper.importPaperFile.mockResolvedValueOnce(recovery);
  await renderReadyApp(makeStore(), false);

  // The Paper stays usable: only a non-blocking notice appears.
  expect(document.querySelector('[data-testid="toolbar"]')).not.toBeNull();
  expect(document.querySelector('[data-slot="paper-load-failure"]')).toBeNull();
  const notice = shaderParameterRecoveryNotice();
  expect(notice).not.toBeNull();
  expect(document.querySelector('[data-slot="notice-region"]')!.contains(notice!)).toBe(true);
  expect(notice!.textContent).toContain('部分图层保存的 Shader 参数无法恢复，已忽略无效项或改用默认值（2 个图层，共 3 项）。');

  const toggle = notice!.querySelector<HTMLButtonElement>('button[aria-expanded]')!;
  const details = shaderParameterRecoveryDetails()!;
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(toggle.getAttribute('aria-controls')).toBe(details.id);
  expect(toggle.textContent).toBe('查看详情');
  expect(details.hidden).toBe(true);

  act(() => toggle.click());
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  expect(toggle.textContent).toBe('收起详情');
  expect(details.hidden).toBe(false);
  const layerTitles = [...details.querySelectorAll(':scope > li > span')].map((element) => element.textContent);
  expect(layerTitles).toEqual(['Layer 0', 'Layer 2']);
  const layerItems = [...details.querySelectorAll(':scope > li')];
  const layerZeroText = layerItems[0].textContent ?? '';
  expect(layerZeroText).toContain('n1_param_width');
  expect(layerZeroText).toContain('已用默认值');
  expect(layerZeroText).toContain('保存的取值无效。');
  // The invalid value keeps the SDK's specific detail for locating it.
  expect(layerZeroText).toContain('Expected a number but received a string');
  expect(layerZeroText).toContain('整组已用默认值');
  expect(layerZeroText).toContain('保存的参数集合无效。');
  expect(layerZeroText).not.toContain('must be an object');
  const layerTwoText = layerItems[1].textContent ?? '';
  expect(layerTwoText).toContain('n1_param_color');
  expect(layerTwoText).toContain('已忽略');
  expect(layerTwoText).toContain('当前 Shader 未声明该参数。');
  // Ignored entries are explained by the App, not by the English SDK message.
  expect(layerTwoText).not.toContain('not declared by this shader');
  // A Layer without a warning is not part of the report.
  expect(details.textContent).not.toContain('Layer 1');

  act(() => toggle.click());
  expect(details.hidden).toBe(true);

  act(() => notice!.querySelector<HTMLButtonElement>('[aria-label="关闭 Shader 参数恢复提示"]')!.click());
  expect(shaderParameterRecoveryNotice()).toBeNull();
});

test('resets the parameter recovery notice for each Paper load', async () => {
  mocks.paper.layers.items = ['layer-1', 'layer-2'].map((id) => mocks.makeLayer(id));
  mocks.paper.importPaperFile.mockResolvedValueOnce({
    shaderVersionWarnings: [],
    shaderParameterWarnings: [
      { layerId: 'layer-1', code: 'invalid-name' as const, parameterName: '1bad', message: 'Invalid saved shader parameter name; ignored.' },
    ],
  });
  await renderReadyApp(makeStore(), false);
  const notice = shaderParameterRecoveryNotice()!;
  expect(notice.textContent).toContain('（1 个图层，共 1 项）');

  // Expanded and dismissed state never carry over to the next load.
  act(() => notice.querySelector<HTMLButtonElement>('button[aria-expanded]')!.click());
  expect(shaderParameterRecoveryDetails()!.hidden).toBe(false);
  act(() => notice.querySelector<HTMLButtonElement>('[aria-label="关闭 Shader 参数恢复提示"]')!.click());
  expect(shaderParameterRecoveryNotice()).toBeNull();

  mocks.laterPaperLoad.result = {
    shaderVersionWarnings: [],
    shaderParameterWarnings: [
      { layerId: 'layer-2', code: 'invalid-value' as const, parameterName: 'n1_param_gain', message: 'Expected a boolean but received a number; using the declared default.' },
      { layerId: 'layer-2', code: 'unknown-parameter' as const, parameterName: 'n1_param_old', message: 'Saved parameter is not declared by this shader; ignored.' },
    ],
  };
  act(() => document.querySelector<HTMLButtonElement>('[data-testid="paper-loaded"]')?.click());
  const reopened = shaderParameterRecoveryNotice()!;
  expect(reopened.textContent).toContain('（1 个图层，共 2 项）');
  expect(reopened.querySelector<HTMLButtonElement>('button[aria-expanded]')!.getAttribute('aria-expanded')).toBe('false');
  expect(shaderParameterRecoveryDetails(reopened)!.hidden).toBe(true);

  // A new Paper without recovery reports shows nothing at all.
  mocks.laterPaperLoad.result = undefined;
  act(() => document.querySelector<HTMLButtonElement>('[data-testid="paper-loaded"]')?.click());
  expect(shaderParameterRecoveryNotice()).toBeNull();
});

test('stacks the parameter recovery notice with the other area notices', async () => {
  mocks.paper.layers.items = ['layer-1', 'layer-2'].map((id) => mocks.makeLayer(id));
  mocks.paper.getShaderFallbackLayers.mockReturnValue([{ id: 'layer-1' }]);
  mocks.paper.importPaperFile.mockResolvedValueOnce({
    shaderVersionWarnings: [{ layerId: 'layer-2', fileShaderApiVersion: 2, materialShaderApiVersion: 3 }],
    shaderParameterWarnings: [
      { layerId: 'layer-2', code: 'unknown-parameter' as const, parameterName: 'n1_param_color', message: 'Saved parameter is not declared by this shader; ignored.' },
    ],
  });
  await renderReadyApp(makeStore(), false);

  await act(async () => {
    document.querySelector<HTMLButtonElement>('[data-testid="workspace-failing-operation"]')!.click();
    await Promise.resolve();
  });
  await vi.waitFor(() => expect(document.querySelector('[data-slot="paper-error"]')).not.toBeNull());

  const region = document.querySelector<HTMLElement>('[data-slot="notice-region"]')!;
  const error = document.querySelector<HTMLElement>('[data-slot="paper-error"]')!;
  const version = document.querySelector<HTMLElement>('[data-slot="paper-shader-version-warning"]')!;
  const fallback = document.querySelector<HTMLElement>('[data-slot="paper-shader-fallback-warning"]')!;
  const parameter = shaderParameterRecoveryNotice()!;
  for (const notice of [error, version, fallback, parameter]) {
    expect(region.contains(notice)).toBe(true);
    expect(getComputedStyle(notice).position).toBe('static');
  }
  const canvasArea = document.querySelector('.canvas-area')!;
  for (const notice of [error, version, fallback, parameter]) expectMobileBounds(notice, canvasArea);
  expect(error.getBoundingClientRect().bottom).toBeLessThanOrEqual(version.getBoundingClientRect().top + 0.5);
  expect(version.getBoundingClientRect().bottom).toBeLessThanOrEqual(fallback.getBoundingClientRect().top + 0.5);
  expect(fallback.getBoundingClientRect().bottom).toBeLessThanOrEqual(parameter.getBoundingClientRect().top + 0.5);
});

test('keeps a long parameter recovery report scrollable inside the 360px Canvas', async () => {
  const originalViewport = { width: window.innerWidth, height: window.innerHeight };
  try {
    await act(async () => { await page.viewport(360, 800); });
    await document.fonts.ready;
    mocks.paper.layers.items = ['layer-1', 'layer-2', 'layer-3'].map((id) => mocks.makeLayer(id));
    const longName = 'n1_param_extremely_long_parameter_name_that_must_wrap_inside_the_notice';
    mocks.paper.importPaperFile.mockResolvedValueOnce({
      shaderVersionWarnings: [],
      shaderParameterWarnings: Array.from({ length: 24 }, (_, index) => ({
        layerId: index % 2 === 0 ? 'layer-1' : 'layer-3',
        code: 'unknown-parameter' as const,
        parameterName: `${longName}_${index}`,
        message: 'Saved parameter is not declared by this shader; ignored.',
      })),
    });
    const container = await renderReadyApp(makeStore(), false);
    container.style.height = '100dvh';
    const notice = shaderParameterRecoveryNotice()!;
    const canvasArea = document.querySelector('.canvas-area')!;
    expect(notice.textContent).toContain('（2 个图层，共 24 项）');
    expectMobileBounds(notice, canvasArea);
    expect(notice.scrollWidth).toBeLessThanOrEqual(notice.clientWidth + 1);

    const toggle = notice.querySelector<HTMLButtonElement>('button[aria-expanded]')!;
    const toggleRect = toggle.getBoundingClientRect();
    expect(toggle.contains(document.elementFromPoint(toggleRect.left + toggleRect.width / 2, toggleRect.top + toggleRect.height / 2))).toBe(true);
    act(() => toggle.click());

    const details = shaderParameterRecoveryDetails(notice)!;
    expect(details.hidden).toBe(false);
    // The detail area is capped and scrolls instead of covering the Canvas.
    const maxDetailsHeight = parseFloat(getComputedStyle(details).maxHeight);
    expect(maxDetailsHeight).toBeGreaterThan(0);
    expect(maxDetailsHeight).toBeLessThan(canvasArea.getBoundingClientRect().height);
    expect(details.getBoundingClientRect().height).toBeLessThanOrEqual(maxDetailsHeight + 1);
    expect(details.scrollHeight).toBeGreaterThan(details.clientHeight);
    expect(details.scrollWidth).toBeLessThanOrEqual(details.clientWidth);
    expectMobileBounds(details, notice);
    expect(notice.getBoundingClientRect().bottom).toBeLessThanOrEqual(canvasArea.getBoundingClientRect().bottom);
    act(() => { details.scrollTop = details.scrollHeight; });
    expect(details.scrollTop).toBeGreaterThan(0);
    expect(notice.querySelector<HTMLButtonElement>('[aria-label="关闭 Shader 参数恢复提示"]')).not.toBeNull();
  } finally {
    await act(async () => { await page.viewport(originalViewport.width, originalViewport.height); });
  }
});

test('keeps the Sidebar available when the current Paper cannot be loaded', async () => {
  mocks.workspace.loadPaper.mockRejectedValueOnce(new Error('corrupt Paper'));
  const store = makeStore();
  vi.spyOn(N1Paper, 'create').mockResolvedValue(mocks.paper as never);
  const container = document.createElement('div');
  document.body.append(container);

  await act(async () => {
    root = createRoot(container);
    root.render(<App templateStore={store} />);
    await Promise.resolve();
    await Promise.resolve();
  });

  await vi.waitFor(() => expect(document.querySelector('[data-slot="paper-load-failure"]')).not.toBeNull());
  expect(document.querySelector('[data-testid="paper-loaded"]')).not.toBeNull();
  expect(document.body.textContent).toContain('当前 Paper 无法加载，请切换或新建');
  expect(document.querySelector('[data-testid="toolbar"]')).toBeNull();
  expect(document.querySelector('[data-slot="paper-load-failure"]')).not.toBeNull();
  const saveCurrentPaper = (mocks.autosaveInstances[0] as { saveCurrentPaper: MockSaveCurrentPaper }).saveCurrentPaper;
  await expect(saveCurrentPaper()).resolves.toBe('deferred');
  expect(mocks.paper.exportPaperFile).not.toHaveBeenCalled();
  expect(mocks.workspace.savePaper).not.toHaveBeenCalled();

  const sidebarKey = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
  window.dispatchEvent(sidebarKey);
  expect(sidebarKey.defaultPrevented).toBe(false);
});

test('enters failed Paper recovery state when the workspace reports an unrecoverable replacement failure', async () => {
  await renderReadyApp(makeStore());
  expect(document.querySelector('[data-testid="sidebar"]')?.getAttribute('data-paper-load-state')).toBe('ready');

  act(() => document.querySelector<HTMLButtonElement>('[data-testid="paper-failed"]')?.click());
  expect(document.querySelector('[data-testid="sidebar"]')?.getAttribute('data-paper-load-state')).toBe('failed');
  expect(document.querySelector('[data-testid="toolbar"]')).toBeNull();

  act(() => document.querySelector<HTMLButtonElement>('[data-testid="paper-loaded"]')?.click());
  expect(document.querySelector('[data-testid="sidebar"]')?.getAttribute('data-paper-load-state')).toBe('ready');
});

test('blocks Paper operations while the initial load is pending and restores them after success', async () => {
  let resolveInitialLoad!: (bytes: Uint8Array<ArrayBuffer>) => void;
  const initialLoad = new Promise<Uint8Array<ArrayBuffer>>((resolve) => { resolveInitialLoad = resolve; });
  mocks.workspace.loadPaper.mockImplementationOnce(() => initialLoad);
  vi.spyOn(N1Paper, 'create').mockResolvedValue(mocks.paper as never);
  const container = document.createElement('div');
  document.body.append(container);

  await act(async () => {
    root = createRoot(container);
    root.render(<App templateStore={makeStore()} />);
    await Promise.resolve();
    await Promise.resolve();
  });

  await vi.waitFor(() => expect(document.querySelector('[data-testid="sidebar"]')?.getAttribute('data-paper-load-state')).toBe('loading'));
  const switchButton = document.querySelector<HTMLButtonElement>('[data-testid="paper-switch"]')!;
  const createButton = document.querySelector<HTMLButtonElement>('[data-testid="paper-create"]')!;
  expect(switchButton.disabled).toBe(true);
  expect(createButton.disabled).toBe(true);
  expect(mocks.workspace.loadPaper).toHaveBeenCalledOnce();
  expect(mocks.workspace.createPaper).not.toHaveBeenCalled();

  act(() => {
    switchButton.click();
    createButton.click();
  });
  expect(mocks.workspace.loadPaper).toHaveBeenCalledOnce();
  expect(mocks.workspace.createPaper).not.toHaveBeenCalled();

  await act(async () => {
    resolveInitialLoad(new Uint8Array());
    await Promise.resolve();
  });
  await vi.waitFor(() => expect(document.querySelector('[data-testid="sidebar"]')?.getAttribute('data-paper-load-state')).toBe('ready'));
  expect(switchButton.disabled).toBe(false);
  expect(createButton.disabled).toBe(false);

  act(() => {
    switchButton.click();
    createButton.click();
  });
  await act(async () => { await Promise.resolve(); });
  expect(mocks.workspace.loadPaper).toHaveBeenCalledTimes(2);
  expect(mocks.workspace.createPaper).toHaveBeenCalledOnce();
});

test('keeps recovery Paper operations available after the initial load fails', async () => {
  mocks.workspace.loadPaper.mockRejectedValueOnce(new Error('corrupt Paper'));
  vi.spyOn(N1Paper, 'create').mockResolvedValue(mocks.paper as never);
  const container = document.createElement('div');
  document.body.append(container);

  await act(async () => {
    root = createRoot(container);
    root.render(<App templateStore={makeStore()} />);
    await Promise.resolve();
    await Promise.resolve();
  });

  await vi.waitFor(() => expect(document.querySelector('[data-testid="sidebar"]')?.getAttribute('data-paper-load-state')).toBe('failed'));
  const switchButton = document.querySelector<HTMLButtonElement>('[data-testid="paper-switch"]')!;
  const createButton = document.querySelector<HTMLButtonElement>('[data-testid="paper-create"]')!;
  expect(switchButton.disabled).toBe(false);
  expect(createButton.disabled).toBe(false);

  act(() => {
    switchButton.click();
    createButton.click();
  });
  await act(async () => { await Promise.resolve(); });
  expect(mocks.workspace.loadPaper).toHaveBeenCalledTimes(2);
  expect(mocks.workspace.createPaper).toHaveBeenCalledOnce();
});

test('enters a terminal unavailable state when the Paper reports device loss', async () => {
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  await renderReadyApp(makeStore());
  expect(mocks.paper.deviceLostListenerCount()).toBe(1);

  await act(async () => {
    await mocks.paper.emitDeviceLost({
      type: 'devicelost',
      source: 'device',
      reason: 'unknown',
      message: 'GPU reset by the driver',
    });
  });

  expect(consoleError).toHaveBeenCalledWith('WebGPU device lost', {
    source: 'device',
    reason: 'unknown',
    message: 'GPU reset by the driver',
  });
  expect(mocks.autosaveInstances[0]).toMatchObject({
    discardPending: expect.any(Function),
    waitForIdle: expect.any(Function),
  });
  expect(mocks.paper.exportPaperFile).toHaveBeenCalledOnce();
  expect(mocks.workspace.savePaper).toHaveBeenCalledWith('paper-1', new Uint8Array([1, 2, 3]));
  const deviceLostOverlay = document.querySelector('[data-slot="paper-device-lost"]');
  expect(deviceLostOverlay).not.toBeNull();
  expect(deviceLostOverlay?.closest('.app-shell')).toBeNull();
  expect(deviceLostOverlay?.textContent).toContain('WebGPU 设备已丢失');
  expect(deviceLostOverlay?.textContent).toContain('当前 Paper 已自动保存。');
  expect(deviceLostOverlay?.textContent).toContain('请刷新页面后恢复');
  expect(document.querySelector('[data-testid="sidebar"]')).toBeNull();
  expect(document.querySelector('[data-testid="toolbar"]')).toBeNull();
  expect(document.querySelector('[data-slot="paper-load-failure"]')).toBeNull();
});

test('uses the same bound current Paper save path for autosave and Device Lost', async () => {
  await renderReadyApp(makeStore());
  const autosave = mocks.autosaveInstances[0] as { saveCurrentPaper: MockSaveCurrentPaper };

  await expect(autosave.saveCurrentPaper()).resolves.toBe('saved');
  await act(async () => {
    await mocks.paper.emitDeviceLost({
      type: 'devicelost',
      source: 'device',
      reason: 'unknown',
      message: 'GPU reset by the driver',
    });
  });

  expect(mocks.workspace.savePaper).toHaveBeenCalledTimes(2);
  for (const [id, bytes] of mocks.workspace.savePaper.mock.calls as unknown as Array<[string, Uint8Array]>) {
    expect(id).toBe('paper-1');
    expect(bytes).toEqual(new Uint8Array([1, 2, 3]));
  }
});

test('keeps the device-loss save failure diagnostic visible', async () => {
  mocks.workspace.savePaper.mockRejectedValueOnce(new Error('disk full'));
  await renderReadyApp(makeStore());

  await act(async () => {
    await mocks.paper.emitDeviceLost({
      type: 'devicelost',
      source: 'device',
      reason: 'unknown',
      message: 'GPU reset by the driver',
    });
  });

  const deviceLostOverlay = document.querySelector('[data-slot="paper-device-lost"]');
  expect(deviceLostOverlay).not.toBeNull();
  expect(deviceLostOverlay?.textContent).toContain('WebGPU 设备已丢失');
  expect(deviceLostOverlay?.textContent).toContain('当前 Paper 自动保存失败：disk full');
  expect(deviceLostOverlay?.textContent).toContain('请刷新页面后恢复');
  expect(document.querySelector('#error-message')?.textContent ?? '').not.toContain('自动保存失败');
});

test('does not overwrite persisted data when device loss occurs during initial Paper loading', async () => {
  let resolveInitialLoad!: (bytes: Uint8Array<ArrayBuffer>) => void;
  const initialLoad = new Promise<Uint8Array<ArrayBuffer>>((resolve) => { resolveInitialLoad = resolve; });
  mocks.workspace.loadPaper.mockImplementationOnce(() => initialLoad);
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(N1Paper, 'create').mockResolvedValue(mocks.paper as never);
  const container = document.createElement('div');
  document.body.append(container);

  await act(async () => {
    root = createRoot(container);
    root.render(<App templateStore={makeStore()} />);
    await Promise.resolve();
    await Promise.resolve();
  });
  await vi.waitFor(() => expect(mocks.paper.deviceLostListenerCount()).toBe(1));

  await act(async () => {
    await mocks.paper.emitDeviceLost({
      type: 'devicelost',
      source: 'device',
      reason: 'unknown',
      message: 'Lost while loading Paper',
    });
  });

  await vi.waitFor(() => expect(document.querySelector('[data-slot="paper-device-lost"]')).not.toBeNull());
  expect(consoleError).toHaveBeenCalledWith('WebGPU device lost', {
    source: 'device',
    reason: 'unknown',
    message: 'Lost while loading Paper',
  });
  expect(mocks.paper.exportPaperFile).not.toHaveBeenCalled();
  expect(mocks.workspace.savePaper).not.toHaveBeenCalled();
  expect(document.querySelector('[data-slot="paper-device-lost"]')?.textContent)
    .toContain('当前 Paper 尚未完成加载，未执行自动保存。');

  await act(async () => {
    resolveInitialLoad(new Uint8Array());
    await Promise.resolve();
  });
});

test('removes the device-loss subscription when the App unmounts', async () => {
  await renderReadyApp(makeStore());
  expect(mocks.paper.deviceLostListenerCount()).toBe(1);

  act(() => {
    root?.unmount();
    root = undefined;
  });
  await act(async () => {
    await mocks.paper.emitDeviceLost({
      type: 'devicelost',
      source: 'device',
      reason: 'unknown',
      message: 'Loss after unmount',
    });
  });

  expect(mocks.paper.deviceLostListenerCount()).toBe(0);
  expect(mocks.workspace.savePaper).not.toHaveBeenCalled();
  expect(document.querySelector('[data-slot="paper-device-lost"]')).toBeNull();
});

test('keeps the Sidebar available when importing the current Paper fails', async () => {
  mocks.paper.importPaperFile.mockRejectedValueOnce(new Error('corrupt imported Paper'));
  const store = makeStore();
  vi.spyOn(N1Paper, 'create').mockResolvedValue(mocks.paper as never);
  const container = document.createElement('div');
  document.body.append(container);

  await act(async () => {
    root = createRoot(container);
    root.render(<App templateStore={store} />);
    await Promise.resolve();
    await Promise.resolve();
  });

  await vi.waitFor(() => expect(document.querySelector('[data-slot="paper-load-failure"]')).not.toBeNull());
  expect(mocks.workspace.loadPaper).toHaveBeenCalledWith('paper-1');
  expect(mocks.paper.importPaperFile).toHaveBeenCalledOnce();
  expect(document.querySelector('[data-testid="paper-loaded"]')).not.toBeNull();
  expect(document.body.textContent).toContain('当前 Paper 无法加载，请切换或新建');
});

test('does not show a fallback warning for a Paper without shader errors', async () => {
  await renderReadyApp(makeStore());
  expect(document.querySelector('[data-slot="paper-shader-fallback-warning"]')).toBeNull();
});

test('opens only the save-as dialog from Shader Editor with the topmost clickable overlay', async () => {
  const store = makeStore();
  await renderReadyApp(store);
  const saveTrigger = document.querySelector<HTMLButtonElement>('[data-slot="shader-save-template-trigger"]')!;

  act(() => saveTrigger.click());

  const editor = document.querySelector<HTMLElement>('[data-slot="shader-editor-modal"]')!;
  const saveDialog = document.querySelector<HTMLElement>('[role="dialog"][aria-label="另存为模板"]')!;
  expect(document.querySelector('[role="dialog"][aria-label="模板库"]')).toBeNull();
  expect(Number(getComputedStyle(saveDialog).zIndex)).toBeGreaterThan(Number(getComputedStyle(editor).zIndex));
  const input = document.querySelector<HTMLInputElement>('[aria-label="模板名称"]')!;
  const inputRect = input.getBoundingClientRect();
  expect(document.elementFromPoint(inputRect.left + inputRect.width / 2, inputRect.top + inputRect.height / 2)).toBe(input);
  await vi.waitFor(() => {
    expect(document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe(input.value.length);
  });
});

test('Escape closes save-as and restores focus to its editor trigger', async () => {
  await renderReadyApp(makeStore());
  const saveTrigger = document.querySelector<HTMLButtonElement>('[data-slot="shader-save-template-trigger"]')!;
  act(() => saveTrigger.click());
  await vi.waitFor(() => expect(document.activeElement).toBe(document.querySelector('[aria-label="模板名称"]')));

  await act(async () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await Promise.resolve();
  });
  await vi.waitFor(() => expect(document.querySelector('[role="dialog"][aria-label="另存为模板"]')).toBeNull());
  expect(document.querySelector('[data-slot="shader-editor-modal"]')).not.toBeNull();
  expect(document.activeElement).toBe(saveTrigger);
});

test('cancelling save-as cleans up the dialog while leaving the library closed', async () => {
  await renderReadyApp(makeStore());
  act(() => document.querySelector<HTMLButtonElement>('[data-slot="shader-save-template-trigger"]')!.click());
  await vi.waitFor(() => expect(document.querySelector('[role="dialog"][aria-label="另存为模板"]')).not.toBeNull());

  act(() => Array.from(document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find((button) => button.textContent === '取消')!.click());

  await vi.waitFor(() => expect(document.querySelector('[role="dialog"][aria-label="另存为模板"]')).toBeNull());
  expect(document.querySelector('[role="dialog"][aria-label="模板库"]')).toBeNull();
  expect(document.querySelector('[data-slot="shader-editor-modal"]')).not.toBeNull();
});

test('retries a failed save from the original snapshot and clears it on cancel', async () => {
  const store = makeStore();
  let rejectFirstAttempt!: (reason?: unknown) => void;
  const firstAttempt = new Promise<never>((_, reject) => { rejectFirstAttempt = reject; });
  store.createTemplate.mockImplementationOnce(() => firstAttempt);
  await renderReadyApp(store);
  act(() => document.querySelector<HTMLButtonElement>('[data-slot="shader-save-template-trigger"]')!.click());
  await vi.waitFor(() => expect(document.querySelector('[aria-label="模板名称"]')).not.toBeNull());

  await act(async () => {
    document.querySelector<HTMLButtonElement>('[aria-label="另存为模板"] button:last-child')!.click();
    await Promise.resolve();
  });
  await vi.waitFor(() => expect(store.createTemplate).toHaveBeenCalledOnce());
  await act(async () => {
    rejectFirstAttempt(new Error('保存失败'));
    await Promise.resolve();
  });
  await vi.waitFor(() => expect(document.body.textContent).toContain('保存失败'));
  // The name dialog owns the failure it initiated; the area error stays empty.
  expect(document.querySelector('[data-slot="paper-error"]')).toBeNull();
  expect(document.querySelector('[role="dialog"][aria-label="另存为模板"]')).not.toBeNull();
  expect(document.querySelector('[role="dialog"][aria-label="模板库"]')).toBeNull();

  changeEditorDraft('changed while naming');
  await act(async () => {
    document.querySelector<HTMLButtonElement>('[aria-label="另存为模板"] button:last-child')!.click();
    await Promise.resolve();
  });
  await vi.waitFor(() => expect(store.createTemplate).toHaveBeenCalledTimes(2));
  expect(store.createTemplate.mock.calls[1][0]).toEqual(expect.objectContaining({
    shaderSource: 'committed shader',
    shaderApiVersion: 3,
  }));
  await vi.waitFor(() => expect(document.querySelector('[role="dialog"][aria-label="另存为模板"]')).toBeNull());

  changeEditorDraft('fresh shader after cancel');
  act(() => document.querySelector<HTMLButtonElement>('[data-slot="shader-save-template-trigger"]')!.click());
  await vi.waitFor(() => expect(document.querySelector('[aria-label="模板名称"]')).not.toBeNull());
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="另存为模板"] button:first-of-type')!.click());
  await vi.waitFor(() => expect(document.querySelector('[role="dialog"][aria-label="另存为模板"]')).toBeNull());

  act(() => document.querySelector<HTMLButtonElement>('[data-slot="shader-save-template-trigger"]')!.click());
  await vi.waitFor(() => expect(document.querySelector('[aria-label="模板名称"]')).not.toBeNull());
  await act(async () => {
    document.querySelector<HTMLButtonElement>('[aria-label="另存为模板"] button:last-child')!.click();
    await Promise.resolve();
  });
  await vi.waitFor(() => expect(store.createTemplate).toHaveBeenCalledTimes(3));
  expect(store.createTemplate.mock.calls[2][0]).toEqual(expect.objectContaining({
    shaderSource: 'fresh shader after cancel',
    shaderApiVersion: 3,
  }));
});

test('keeps a failed template apply in the library instead of the area error region', async () => {
  const store = makeStore();
  const template = { uuid: 'apply-template', name: '失败模板', shaderSource: 'broken shader', shaderApiVersion: 3, source: 'system' as const };
  store.listTemplates.mockReturnValue([template] as never);
  store.initialize.mockResolvedValue([template] as never);
  mocks.material.setShaderSource.mockRejectedValueOnce(new Error('compile failed'));
  await renderReadyApp(store, false);

  openActiveLayerShaderAction('library');
  await vi.waitFor(() => expect(document.querySelector('[data-template-uuid="apply-template"]')).not.toBeNull());
  act(() => document.querySelector<HTMLButtonElement>('[data-template-uuid="apply-template"]')!.click());
  await act(async () => {
    Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find((item) => item.textContent === '应用')!.click();
    await Promise.resolve();
  });

  await vi.waitFor(() => expect(document.querySelector('[role="dialog"][aria-label="模板库"]')?.textContent).toContain('compile failed'));
  expect(document.querySelector('[data-slot="paper-error"]')).toBeNull();
  expect(document.querySelector('[data-slot="paper-shader-fallback-warning"]')).toBeNull();
});

test('escalates a template save failure whose dialog session is gone and leaves a reopened dialog clean', async () => {
  const store = makeStore();
  let rejectLate!: (reason?: unknown) => void;
  store.createTemplate.mockImplementationOnce(() => new Promise<never>((_, reject) => { rejectLate = reject; }));
  await renderReadyApp(store);
  const saveTrigger = () => document.querySelector<HTMLButtonElement>('[data-slot="shader-save-template-trigger"]')!;

  act(() => saveTrigger().click());
  await vi.waitFor(() => expect(document.querySelector('[aria-label="模板名称"]')).not.toBeNull());
  await act(async () => {
    document.querySelector<HTMLButtonElement>('[aria-label="另存为模板"] button:last-child')!.click();
    await Promise.resolve();
  });
  await vi.waitFor(() => expect(store.createTemplate).toHaveBeenCalledOnce());

  // The submitting dialog may still be dismissed; its failure then loses its local carrier.
  await act(async () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await Promise.resolve();
  });
  await vi.waitFor(() => expect(document.querySelector('[role="dialog"][aria-label="另存为模板"]')).toBeNull());

  // A new dialog session must not be mistaken for the one that started the request.
  act(() => saveTrigger().click());
  await vi.waitFor(() => expect(document.querySelector('[aria-label="模板名称"]')).not.toBeNull());

  await act(async () => {
    rejectLate(new Error('late save failure'));
    await Promise.resolve();
    await Promise.resolve();
  });
  await vi.waitFor(() => expect(document.querySelector('[data-slot="paper-error"]')?.textContent).toContain('late save failure'));
  expect(document.querySelector('[role="dialog"][aria-label="另存为模板"]')?.textContent).not.toContain('late save failure');
});

test.each(['dismiss', 'rename', 'apply'] as const)('escalates a late template apply failure and clears it on %s', async (nextAction) => {
  const store = makeStore();
  const template = { uuid: 'late-apply-template', name: '迟到失败', shaderSource: 'broken shader', shaderApiVersion: 3, source: 'user' as const };
  store.listTemplates.mockReturnValue([template] as never);
  store.initialize.mockResolvedValue([template] as never);
  let rejectLate!: (reason?: unknown) => void;
  mocks.material.setShaderSource.mockImplementationOnce(() => new Promise<undefined>((_, reject) => { rejectLate = reject; }));
  await renderReadyApp(store, false);

  openActiveLayerShaderAction('library');
  await vi.waitFor(() => expect(document.querySelector('[data-template-uuid="late-apply-template"]')).not.toBeNull());
  act(() => document.querySelector<HTMLButtonElement>('[data-template-uuid="late-apply-template"]')!.click());
  await act(async () => {
    Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find((item) => item.textContent === '应用')!.click();
    await Promise.resolve();
  });
  await vi.waitFor(() => expect(mocks.material.setShaderSource).toHaveBeenCalledOnce());

  act(() => document.querySelector<HTMLButtonElement>('[aria-label="关闭模板库"]')!.click());
  await vi.waitFor(() => expect(document.querySelector('[role="dialog"][aria-label="模板库"]')).toBeNull());

  openActiveLayerShaderAction('library');
  await vi.waitFor(() => expect(document.querySelector('[role="dialog"][aria-label="模板库"]')).not.toBeNull());

  await act(async () => {
    rejectLate(new Error('late apply failure'));
    await Promise.resolve();
    await Promise.resolve();
  });
  await vi.waitFor(() => expect(document.querySelector('[data-slot="paper-error"]')?.textContent).toContain('late apply failure'));
  expect(document.querySelector('[role="dialog"][aria-label="模板库"]')?.textContent).not.toContain('late apply failure');

  if (nextAction === 'dismiss') {
    act(() => document.querySelector<HTMLButtonElement>('[aria-label="关闭模板库"]')!.click());
    await vi.waitFor(() => expect(document.querySelector('[role="dialog"][aria-label="模板库"]')).toBeNull());
    act(() => document.querySelector<HTMLButtonElement>('[aria-label="关闭错误提示"]')!.click());
    expect(document.querySelector('[data-slot="paper-error"]')).toBeNull();
    return;
  }

  let completeOperation!: () => void;
  const pendingOperation = new Promise<undefined>((resolve) => { completeOperation = () => resolve(undefined); });
  if (nextAction === 'rename') store.renameTemplate.mockReturnValueOnce(pendingOperation);
  else mocks.material.setShaderSource.mockReturnValueOnce(pendingOperation);

  act(() => document.querySelector<HTMLButtonElement>('[data-template-uuid="late-apply-template"]')!.click());
  const actionLabel = nextAction === 'rename' ? '重命名' : '应用';
  await vi.waitFor(() => expect(Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).some((item) => item.textContent === actionLabel)).toBe(true));
  act(() => Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find((item) => item.textContent === actionLabel)!.click());

  if (nextAction === 'rename') {
    await vi.waitFor(() => expect(document.querySelector('[role="dialog"][aria-label="重命名模板"]')).not.toBeNull());
    act(() => Array.from(document.querySelectorAll<HTMLButtonElement>('[role="dialog"][aria-label="重命名模板"] button')).find((button) => button.textContent === '确认')!.click());
    await vi.waitFor(() => expect(store.renameTemplate).toHaveBeenCalledOnce());
  } else {
    await vi.waitFor(() => expect(mocks.material.setShaderSource).toHaveBeenCalledTimes(2));
  }
  expect(document.querySelector('[data-slot="paper-error"]')).toBeNull();

  await act(async () => { completeOperation(); });
  if (nextAction === 'rename') {
    await vi.waitFor(() => expect(document.querySelector('[role="dialog"][aria-label="重命名模板"]')).toBeNull());
  }
  expect(document.querySelector('[data-slot="paper-error"]')).toBeNull();
});

test('creates from the captured draft and closes only the save-as dialog', async () => {
  const store = makeStore();
  await renderReadyApp(store);
  act(() => document.querySelector<HTMLButtonElement>('[data-slot="shader-save-template-trigger"]')!.click());
  await vi.waitFor(() => expect(document.querySelector('[aria-label="模板名称"]')).not.toBeNull());

  await act(async () => {
    Array.from(document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find((button) => button.textContent === '确认')!.click();
    await Promise.resolve();
    await Promise.resolve();
  });
  await vi.waitFor(() => expect(store.createTemplate).toHaveBeenCalledWith(expect.objectContaining({
    name: expect.any(String),
    shaderSource: 'committed shader',
    shaderApiVersion: 3,
  })));
  await vi.waitFor(() => expect(document.querySelector('[role="dialog"][aria-label="另存为模板"]')).toBeNull());
  expect(document.querySelector('[role="dialog"][aria-label="模板库"]')).toBeNull();
});


test('dirty Shader close asks in-app, cancels without losing draft, and confirms discard', async () => {
  const nativeConfirm = vi.spyOn(window, 'confirm');
  await renderReadyApp(makeStore());
  changeEditorDraft('unapplied draft');
  const close = document.querySelector<HTMLButtonElement>('[aria-label="关闭 Shader 编辑器"]')!;
  act(() => { close.focus(); close.click(); });
  const dialog = document.querySelector<HTMLElement>('[role="alertdialog"]')!;
  const editor = document.querySelector<HTMLElement>('[data-slot="shader-editor-modal"]')!;
  expect(dialog.querySelector<HTMLButtonElement>('[data-slot="alert-dialog-action"]')?.textContent).toBe('确认');
  expect(Number(getComputedStyle(dialog).zIndex)).toBeGreaterThan(Number(getComputedStyle(editor).zIndex));
  const cancel = dialog.querySelector<HTMLButtonElement>('[data-slot="alert-dialog-cancel"]')!;
  await vi.waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
  await act(async () => {
    cancel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await Promise.resolve();
  });
  await vi.waitFor(() => expect(document.querySelector('[role="alertdialog"]')).toBeNull());
  expect(document.querySelector<HTMLTextAreaElement>('[aria-label="WGSL 草稿"]')!.value).toBe('unapplied draft');
  expect(editor.isConnected).toBe(true);
  await vi.waitFor(() => expect(document.activeElement).toBe(close));
  act(() => close.click());
  act(() => document.querySelector<HTMLButtonElement>('[data-slot="alert-dialog-action"]')!.click());
  expect(document.querySelector('[data-slot="shader-editor-modal"]')).toBeNull();
  expect(nativeConfirm).not.toHaveBeenCalled();
});

test('invalidates a pending discard when the Shader draft changes', async () => {
  await renderReadyApp(makeStore());
  changeEditorDraft('first draft');
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="关闭 Shader 编辑器"]')!.click());
  changeEditorDraft('new draft');
  await vi.waitFor(() => expect(document.querySelector('[role="alertdialog"]')).toBeNull());
  expect(document.querySelector<HTMLTextAreaElement>('[aria-label="WGSL 草稿"]')!.value).toBe('new draft');
});


test('template overwrite confirmation stays above the library, cancels, and applies on confirmation', async () => {
  const store = makeStore();
  const template = { uuid: 'overwrite-template', name: '覆盖模板', shaderSource: 'selected shader', shaderApiVersion: 8, source: 'user' as const };
  store.listTemplates.mockReturnValue([template] as never);
  store.initialize.mockResolvedValue([template] as never);
  await renderReadyApp(store);
  changeEditorDraft('unapplied draft');
  openActiveLayerShaderAction('library');
  const requestApply = async () => {
    act(() => document.querySelector<HTMLButtonElement>('[data-template-uuid="overwrite-template"]')!.click());
    await act(async () => {
      Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find((item) => item.textContent === '应用')!.click();
      await Promise.resolve();
    });
  };
  await requestApply();
  const library = document.querySelector<HTMLElement>('[role="dialog"][aria-label="模板库"]')!;
  const dialog = document.querySelector<HTMLElement>('[role="alertdialog"]')!;
  expect(Number(getComputedStyle(dialog).zIndex)).toBeGreaterThan(Number(getComputedStyle(library).zIndex));
  const cancel = dialog.querySelector<HTMLButtonElement>('[data-slot="alert-dialog-cancel"]')!;
  await vi.waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
  const rect = cancel.getBoundingClientRect();
  expect(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)).toBe(cancel);
  await act(async () => {
    cancel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await Promise.resolve();
  });
  expect(mocks.material.setShaderSource).not.toHaveBeenCalled();
  expect(document.querySelector<HTMLTextAreaElement>('[aria-label="WGSL 草稿"]')!.value).toBe('unapplied draft');
  expect(library.isConnected).toBe(true);
  await vi.waitFor(() => expect(library.contains(document.activeElement)).toBe(true));
  await requestApply();
  await act(async () => {
    document.querySelector<HTMLButtonElement>('[role="alertdialog"] [data-slot="alert-dialog-action"]')!.click();
    await Promise.resolve();
  });
  expect(mocks.material.setShaderSource).toHaveBeenCalledWith('selected shader');
});

/** Independent Materials expose accidental use of the active Layer in the full UI path. */
function installShaderLayers() {
  let source = 'layer 3 shader';
  const material = {
    ...mocks.material,
    getShaderApiVersion: vi.fn(() => SHADER_API_VERSION),
    getShaderSource: vi.fn(() => source),
    setShaderSource: vi.fn(async (next: string) => { source = next; }),
    setParameter: vi.fn(),
  };
  const first = mocks.makeLayer('layer-1');
  const second = mocks.makeLayer('layer-2');
  const third = mocks.makeLayer('layer-3', material);
  mocks.paper.layers.items = [first, second, third];
  mocks.paper.layers.active = first;
  return { first, second, third, material };
}

function shaderTemplateStore(shaderApiVersion = 17) {
  const store = makeStore();
  const template = { uuid: 'layer-shader-template', name: '图层测试模板', shaderSource: 'template for layer 3', shaderApiVersion, source: 'user' as const };
  store.listTemplates.mockReturnValue([template] as never);
  store.initialize.mockResolvedValue([template] as never);
  return { store, template };
}

function openLayerShaderAction(kind: 'editor' | 'library') {
  if (!document.querySelector('.layer-sidebar')) act(() => document.querySelector<HTMLButtonElement>('[aria-label="打开图层侧栏"]')!.click());
  const label = kind === 'editor' ? '编辑图层 2 Shader' : '打开图层 2 模板库';
  const button = document.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!;
  act(() => { button.focus(); button.click(); });
  return button;
}

async function applyLayerTestTemplate(inspectMenu?: () => void) {
  const button = document.querySelector<HTMLButtonElement>('[data-template-uuid="layer-shader-template"]')!;
  act(() => button.click());
  inspectMenu?.();
  await act(async () => {
    Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find((item) => item.textContent === '应用')!.click();
    await Promise.resolve();
  });
}

function applyEditorDraft() {
  act(() => Array.from(document.querySelectorAll<HTMLButtonElement>('[data-slot="shader-editor-actions"] button')).find((button) => button.textContent === '应用')!.click());
}

test('Layer 1 激活时直接编辑 Layer 3，切换 Active 后仍只应用到 Layer 3 并恢复入口焦点', async () => {
  const previous = { width: window.innerWidth, height: window.innerHeight };
  try {
    await page.viewport(1280, 800);
    const { first, second, third, material } = installShaderLayers();
    await renderReadyApp(makeStore(), false);
    const trigger = openLayerShaderAction('editor');
    expect(document.querySelector<HTMLTextAreaElement>('[aria-label="WGSL 草稿"]')!.value).toBe('layer 3 shader');
    expect(mocks.paper.layers.active).toBe(first);
    changeEditorDraft('edited layer 3');
    act(() => document.querySelector<HTMLButtonElement>('[aria-label="编辑图层 0 Shader"]')!.click());
    expect(document.querySelector<HTMLTextAreaElement>('[aria-label="WGSL 草稿"]')!.value).toBe('edited layer 3');
    act(() => { mocks.paper.layers.active = second; mocks.paper.emit('viewchange'); });
    applyEditorDraft();
    await vi.waitFor(() => expect(material.setShaderSource).toHaveBeenCalledWith('edited layer 3'));
    await vi.waitFor(() => expect(document.querySelector('[data-slot="shader-editor-status"]')?.textContent ?? document.querySelector('[data-slot="shader-editor-footer"]')?.textContent).toContain('已应用'));
    expect(mocks.material.setShaderSource).not.toHaveBeenCalled();
    expect(mocks.paper.layers.active).toBe(second);
    expect(mocks.paper.layers.items[2]).toBe(third);
    act(() => document.querySelector<HTMLButtonElement>('[aria-label="关闭 Shader 编辑器"]')!.click());
    await vi.waitFor(() => expect(document.activeElement).toBe(trigger));
    expect(document.querySelector('.layer-sidebar')).not.toBeNull();
  } finally {
    if (root) act(() => root?.unmount());
    root = undefined;
    await page.viewport(previous.width, previous.height);
  }
});

test.each([[SHADER_API_VERSION, false], [20, false], [3, true]] as const)('非激活 Layer 的模板版本警告和异步应用都使用打开时的 Material：v%s', async (version, incompatible) => {
  const { first, second, material } = installShaderLayers();
  const { store } = shaderTemplateStore(version);
  let finish!: () => void;
  material.setShaderSource.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
  await renderReadyApp(store, false);
  const trigger = openLayerShaderAction('library');
  expect(mocks.paper.layers.active).toBe(first);
  await applyLayerTestTemplate(() => {
    const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
    expect(menu.textContent?.includes('模板版本不兼容')).toBe(incompatible);
  });
  expect(material.setShaderSource).toHaveBeenCalledWith('template for layer 3');
  act(() => { mocks.paper.layers.active = second; mocks.paper.emit('viewchange'); });
  await act(async () => finish());
  expect(mocks.material.setShaderSource).not.toHaveBeenCalled();
  expect(mocks.paper.layers.active).toBe(second);
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="关闭模板库"]')!.click());
  await vi.waitFor(() => expect(document.activeElement).toBe(trigger));
});

test('从非激活 Layer Editor 打开模板库，切换 Active 不取消覆盖确认且同步当前 Editor', async () => {
  const { first, second, material } = installShaderLayers();
  const { store } = shaderTemplateStore();
  await renderReadyApp(store, false);
  openLayerShaderAction('editor');
  changeEditorDraft('unapplied layer 3 draft');
  act(() => document.querySelector<HTMLButtonElement>('[data-slot="shader-template-library-trigger"]')!.click());
  expect(mocks.paper.layers.active).toBe(first);
  await applyLayerTestTemplate();
  expect(document.querySelector('[role="alertdialog"]')).not.toBeNull();
  expect(material.setShaderSource).not.toHaveBeenCalled();
  act(() => { mocks.paper.layers.active = second; mocks.paper.emit('viewchange'); });
  await act(async () => document.querySelector<HTMLButtonElement>('[data-slot="alert-dialog-action"]')!.click());
  expect(material.setShaderSource).toHaveBeenCalledWith('template for layer 3');
  expect(document.querySelector<HTMLTextAreaElement>('[aria-label="WGSL 草稿"]')!.value).toBe('template for layer 3');
  expect(mocks.material.setShaderSource).not.toHaveBeenCalled();
  expect(mocks.paper.layers.active).toBe(second);
});

test.each(['remove', 'replace', 'paper', 'failed'] as const)('覆盖确认期间目标失效时关闭旧弹窗并阻止旧操作：%s', async (change) => {
  const { first, third, material } = installShaderLayers();
  const { store } = shaderTemplateStore();
  await renderReadyApp(store, false);
  openLayerShaderAction('editor');
  changeEditorDraft('pending layer 3 draft');
  act(() => document.querySelector<HTMLButtonElement>('[data-slot="shader-template-library-trigger"]')!.click());
  await applyLayerTestTemplate();
  const confirmation = document.querySelector<HTMLButtonElement>('[data-slot="alert-dialog-action"]')!;
  expect(confirmation).not.toBeNull();
  act(() => {
    if (change === 'remove') mocks.paper.layers.items = mocks.paper.layers.items.filter((layer) => layer !== third);
    else if (change === 'replace') mocks.paper.layers.items[2] = mocks.makeLayer(third.id, material);
    else if (change === 'paper') {
      const currentPaper = vi.mocked(Sidebar).mock.calls.at(-1)![0].currentPaper;
      currentPaper.beginTransition();
      currentPaper.bind('paper-2');
    } else document.querySelector<HTMLButtonElement>('[data-testid="paper-failed"]')!.click();
    mocks.paper.emit('contentchange');
  });
  await vi.waitFor(() => expect(document.querySelector('[data-slot="shader-editor-modal"]')).toBeNull());
  await vi.waitFor(() => expect(document.querySelector('[role="dialog"][aria-label="模板库"]')).toBeNull());
  act(() => confirmation.click());
  expect(material.setShaderSource).not.toHaveBeenCalled();
  expect(mocks.material.setShaderSource).not.toHaveBeenCalled();
  expect(mocks.paper.layers.active).toBe(first);
});

test.each(['editor', 'library'] as const)('编译期间用同 ID、同 Material 的新 Layer 替换目标后，不渲染或提交旧结果：%s', async (kind) => {
  const { first, third, material } = installShaderLayers();
  const { store } = shaderTemplateStore();
  let finish!: () => void;
  material.setShaderSource.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
  await renderReadyApp(store, false);
  openLayerShaderAction(kind);
  if (kind === 'editor') {
    changeEditorDraft('pending compilation');
    applyEditorDraft();
  } else await applyLayerTestTemplate();
  expect(material.setShaderSource).toHaveBeenCalledOnce();
  const rendersBefore = mocks.paper.requestRender.mock.calls.length;
  act(() => {
    mocks.paper.layers.items[2] = mocks.makeLayer(third.id, material);
    mocks.paper.emit('contentchange');
  });
  await act(async () => finish());
  expect(mocks.paper.requestRender).toHaveBeenCalledTimes(rendersBefore);
  expect(mocks.material.setShaderSource).not.toHaveBeenCalled();
  expect(mocks.paper.layers.active).toBe(first);
  expect(document.querySelector('[data-slot="shader-editor-modal"]')).toBeNull();
});

test.each(['editor', 'library'] as const)('切换 Paper 即使复用 Paper/Layer/Material 对象，旧异步结果也不能影响新会话：%s', async (kind) => {
  const { material } = installShaderLayers();
  const { store } = shaderTemplateStore();
  let finish!: () => void;
  material.setShaderSource.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
  await renderReadyApp(store, false);
  openLayerShaderAction(kind);
  if (kind === 'editor') {
    changeEditorDraft('old Paper pending shader');
    applyEditorDraft();
  } else await applyLayerTestTemplate();
  const currentPaper = vi.mocked(Sidebar).mock.calls.at(-1)![0].currentPaper;
  act(() => { currentPaper.beginTransition(); currentPaper.bind('paper-2'); });
  expect(document.querySelector('[data-slot="shader-editor-modal"]')).toBeNull();
  openLayerShaderAction('editor');
  changeEditorDraft('new Paper draft');
  const rendersBefore = mocks.paper.requestRender.mock.calls.length;
  await act(async () => finish());
  expect(document.querySelector<HTMLTextAreaElement>('[aria-label="WGSL 草稿"]')!.value).toBe('new Paper draft');
  expect(mocks.paper.requestRender).toHaveBeenCalledTimes(rendersBefore);
  expect(mocks.material.setShaderSource).not.toHaveBeenCalled();
});
