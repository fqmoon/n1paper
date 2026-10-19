// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { N1Paper, type PaperImportResult, type ToolType } from 'n1paper';

const mocks = vi.hoisted(() => {
  const eventLog: string[] = [];
  const listeners = new Map<string, Set<(event: { source?: string }) => void>>();
  const parameterDefinitions: never[] = [];
  const parameterValues: Record<string, never> = {};
  const material = {
    getShaderApiVersion: vi.fn(() => 3 as const),
    getShaderSource: vi.fn(() => 'shader'),
    setShaderSource: vi.fn(async () => undefined),
    getParameterDefinitions: vi.fn(() => parameterDefinitions),
    getParameterValues: vi.fn(() => parameterValues),
    setParameter: vi.fn(),
    isUsingFallbackPipeline: vi.fn(() => false),
    getShaderCompilationDiagnostics: vi.fn(() => []),
    getShaderParameterWarnings: () => [],
  };
  const makeLayer = (id: string, baseWidth: number) => ({
    id,
    enabled: true,
    brush: { baseWidth },
    clear: vi.fn(() => false),
    getBrushMaterial: () => material,
  });
  const firstLayer = makeLayer('layer-1', 0.02);
  const secondLayer = makeLayer('layer-2', 0.08);
  let activeLayer = firstLayer;
  const emit = (type: string, event: { source?: string } = {}) => {
    eventLog.push(type);
    for (const listener of [...(listeners.get(type) ?? [])]) listener(event);
  };
  const paper = {
    layers: {
      items: [firstLayer, secondLayer],
      get active() { return activeLayer; },
      activate: vi.fn((layer: typeof firstLayer) => {
        activeLayer = layer;
        emit('viewchange', { source: 'view' });
      }),
    },
    get activeBrush() { return activeLayer.brush; },
    setBrush: vi.fn((brush: { baseWidth: number }) => {
      activeLayer.brush = brush;
      emit('contentchange', { source: 'brush' });
    }),
    addEventListener: vi.fn((type: string, listener: (event: { source?: string }) => void) => {
      const bucket = listeners.get(type) ?? new Set();
      bucket.add(listener);
      listeners.set(type, bucket);
    }),
    removeEventListener: vi.fn((type: string, listener: (event: { source?: string }) => void) => {
      listeners.get(type)?.delete(listener);
    }),
    getShaderFallbackLayers: vi.fn(() => [] as { id: string }[]),
    exportPaperFile: vi.fn(() => new Uint8Array([7, 8, 9])),
    importPaperFile: vi.fn(async (bytes: Uint8Array): Promise<PaperImportResult> => {
      activeLayer = bytes[0] === 1 ? secondLayer : firstLayer;
      emit('viewchange', { source: 'load' });
      emit('contentchange', { source: 'load' });
      return { shaderVersionWarnings: [] };
    }),
    newPaper: vi.fn(),
    animation: { setFrameRate: vi.fn() },
    requestRender: vi.fn(),
    resize: vi.fn(),
    canUndo: false,
    canRedo: false,
    undo: vi.fn(),
    redo: vi.fn(),
    isStrokeActive: false,
  };

  let currentPaperId: string | null = 'paper-1';
  const workspace = {
    initialize: vi.fn(async () => null),
    createPaper: vi.fn(async () => ({ id: 'paper-1' })),
    getCurrentPaperId: vi.fn(() => currentPaperId),
    setCurrentPaper: vi.fn(async (id: string) => { currentPaperId = id; }),
    loadPaper: vi.fn(async (id: string): Promise<Uint8Array> => new Uint8Array([id === 'paper-2' ? 1 : 0])),
    savePaper: vi.fn(async () => undefined),
  };
  const brushOptions: Array<{ baseWidth: number }> = [];
  const autosaveInstances: unknown[] = [];

  return {
    autosaveInstances,
    renders: { sidebar: 0, layerRail: 0, settings: 0, templateLibrary: 0 },
    brushOptions,
    eventLog,
    firstLayer,
    paper,
    secondLayer,
    workspace,
    resetRuntime() {
      activeLayer = firstLayer;
      firstLayer.brush = { baseWidth: 0.02 };
      secondLayer.brush = { baseWidth: 0.08 };
      currentPaperId = 'paper-1';
      eventLog.length = 0;
      brushOptions.length = 0;
      listeners.clear();
      paper.layers.activate.mockClear();
    },
  };
});

vi.mock('n1paper', () => ({
  Brush: class Brush {
    baseWidth: number;
    constructor(options?: { baseWidth: number }) {
      this.baseWidth = options?.baseWidth ?? 0.003;
      if (options) mocks.brushOptions.push({ ...options });
    }
  },
  N1Paper: {
    version: 'test',
    create: vi.fn(async () => mocks.paper),
  },
}));

vi.mock('./paper-editor/paper-canvas', async () => {
  const React = await import('react');
  return {
    PaperCanvas: React.forwardRef<{ endActiveStroke(): void }, {
      activeTool: ToolType;
      onCanvasReady(canvas: HTMLCanvasElement): void;
      paper?: unknown;
    }>(function MockPaperCanvas(
      {
        activeTool,
        onCanvasReady,
        paper,
      },
      ref,
    ) {
      const canvasRef = React.useRef<HTMLCanvasElement>(null);
      React.useImperativeHandle(ref, () => ({ endActiveStroke: vi.fn() }));
      React.useEffect(() => {
        if (canvasRef.current) onCanvasReady(canvasRef.current);
      }, [onCanvasReady]);
      return React.createElement('canvas', {
        ref: canvasRef,
        'data-testid': 'paper-canvas',
        'data-active-tool': activeTool,
        'data-paper-bound': String(paper !== undefined),
      });
    }),
  };
});

vi.mock('./paper-workspace/paper-workspace', () => ({
  PaperWorkspace: class PaperWorkspace {
    initialize = mocks.workspace.initialize;
    createPaper = mocks.workspace.createPaper;
    getCurrentPaperId = mocks.workspace.getCurrentPaperId;
    setCurrentPaper = mocks.workspace.setCurrentPaper;
    loadPaper = mocks.workspace.loadPaper;
    savePaper = mocks.workspace.savePaper;
  },
}));

vi.mock('./templates/shader-template-manager', () => ({
  ShaderTemplateManager: class ShaderTemplateManager {},
}));

vi.mock('./toolbar/toolbar', () => ({
  Toolbar: ({
    activeTool,
    eraserPopoverOpen,
    onEraserPopoverOpenChange,
    layerParamsPopoverOpen,
    onLayerParamsPopoverOpenChange,
    eraserWidth,
    onEraserWidthChange,
    onBrushWidthChange,
    onSelectTool,
  }: {
    activeTool: ToolType;
    eraserPopoverOpen: boolean;
    onEraserPopoverOpenChange(open: boolean): void;
    layerParamsPopoverOpen: boolean;
    onLayerParamsPopoverOpenChange(open: boolean): void;
    eraserWidth: number;
    onEraserWidthChange(width: number): void;
    onBrushWidthChange(width: number): void;
    onSelectTool(tool: ToolType): void;
  }) => (
    <div data-testid="toolbar" data-popover-open={String(layerParamsPopoverOpen || eraserPopoverOpen)} data-active-tool={activeTool} data-eraser-width={eraserWidth}>
      <button type="button" data-testid="open-eraser-popover" onClick={() => onEraserPopoverOpenChange(true)}>Open eraser popover</button>
      <button type="button" data-testid="open-layer-params-popover" onClick={() => onLayerParamsPopoverOpenChange(true)}>Open layer params popover</button>
      <button type="button" data-testid="close-layer-params-popover" onClick={() => onLayerParamsPopoverOpenChange(false)}>Close layer params popover</button>
      <button type="button" data-testid="select-draw" onClick={() => onSelectTool('draw')}>Draw</button>
      <button type="button" data-testid="select-erase" onClick={() => onSelectTool('erase')}>Erase</button>
      <button type="button" data-testid="set-brush-width" onClick={() => onBrushWidthChange(36)}>Set width</button>
      <button type="button" data-testid="set-eraser-width" onClick={() => onEraserWidthChange(12)}>Set eraser width</button>
    </div>
  ),
}));

vi.mock('./toolbar/layer-rail', () => ({
  LayerRail: ({ paper, popoverOpen, onPopoverOpenChange }: {
    paper: any;
    popoverOpen: boolean;
    onPopoverOpenChange(open: boolean): void;
  }) => {
    mocks.renders.layerRail++;
    return <div data-testid="layer-rail" data-popover-open={String(popoverOpen)}>
      <button type="button" data-testid="open-layer-popover" onClick={() => onPopoverOpenChange(true)}>Open layer popover</button>
      <button type="button" data-testid="activate-layer-1" onClick={() => paper.layers.activate(paper.layers.items[0])}>Layer 1</button>
      <button type="button" data-testid="activate-layer-2" onClick={() => paper.layers.activate(paper.layers.items[1])}>Layer 2</button>
    </div>;
  },
}));

vi.mock('./paper-workspace/workspace-area', async () => {
  const React = await import('react');
  return {
    WorkspaceArea: ({
      currentPaper,
      onPaperLoadFailed,
      onPaperLoaded,
      onWorkspaceOperation,
      paper,
      paperLoadState,
      workspace,
    }: {
      currentPaper: {
        beginTransition(): void;
        bind(id: string): void;
        saveCurrentPaper(): Promise<string>;
      };
      onPaperLoadFailed?(): void;
      onPaperLoaded?(result?: PaperImportResult): void;
      onWorkspaceOperation(operation: () => Promise<void>): void | Promise<void>;
      paper: { importPaperFile(bytes: Uint8Array): Promise<PaperImportResult> };
      paperLoadState?: string;
      workspace: {
        loadPaper(id: string): Promise<Uint8Array>;
        setCurrentPaper(id: string): Promise<unknown>;
      };
    }) => {
      mocks.renders.sidebar++;
      const [saveResult, setSaveResult] = React.useState('');
      const [importState, setImportState] = React.useState('idle');
      return (
        <div data-testid="sidebar" data-paper-load-state={paperLoadState}>
          <button
            type="button"
            data-testid="save-current-paper"
            onClick={async () => setSaveResult(await currentPaper.saveCurrentPaper())}
          >Save</button>
          <output data-testid="save-result">{saveResult}</output>
          <button
            type="button"
            data-testid="import-paper"
            onClick={() => {
              setImportState('running');
              void Promise.resolve(onWorkspaceOperation(async () => {
                currentPaper.beginTransition();
                onPaperLoadFailed?.();
                const bytes = await workspace.loadPaper('paper-2');
                const result = await paper.importPaperFile(bytes);
                await workspace.setCurrentPaper('paper-2');
                currentPaper.bind('paper-2');
                onPaperLoaded?.(result);
              })).finally(() => setImportState('done'));
            }}
          >Import</button>
          <output data-testid="import-state">{importState}</output>
        </div>
      );
    },
  };
});

vi.mock('./settings/settings-dialog', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./settings/settings-dialog')>();
  return {
    ...actual,
    SettingsDialog: (props: Parameters<typeof actual.SettingsDialog>[0]) => {
      mocks.renders.settings++;
      return <actual.SettingsDialog {...props} />;
    },
  };
});

vi.mock('./template-library', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./template-library')>();
  return {
    ...actual,
    ShaderTemplateLibraryDialog: (props: Parameters<typeof actual.ShaderTemplateLibraryDialog>[0]) => {
      mocks.renders.templateLibrary++;
      return <actual.ShaderTemplateLibraryDialog {...props} />;
    },
  };
});

vi.mock('./autosave-scheduler', () => ({
  AutosaveScheduler: class AutosaveScheduler {
    saveCurrentPaper: () => Promise<'saved' | 'deferred' | void>;
    requestAutoSave = vi.fn();
    discardPending = vi.fn();
    waitForIdle = vi.fn(async () => undefined);
    constructor(options: { saveCurrentPaper: () => Promise<'saved' | 'deferred' | void> }) {
      this.saveCurrentPaper = options.saveCurrentPaper;
      mocks.autosaveInstances.push(this);
    }
  },
}));
vi.mock('./autosave-page-lifecycle', () => ({ installAutosavePageLifecycle: vi.fn(() => vi.fn()) }));
vi.mock('./paper-status-panel', () => ({
  PaperStatusPanel: class PaperStatusPanel {
    destroy = vi.fn();
  },
  dispatchPaperStatus: vi.fn(),
}));

import { App, type AppTemplateStore } from './app';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;

afterEach(() => {
  if (root) act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  mocks.autosaveInstances.length = 0;
  mocks.resetRuntime();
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

async function renderReadyApp() {
  vi.spyOn(N1Paper, 'create').mockResolvedValue(mocks.paper as never);
  const container = document.createElement('div');
  document.body.append(container);
  await act(async () => {
    root = createRoot(container);
    root.render(<App templateStore={makeStore()} />);
    await Promise.resolve();
    await Promise.resolve();
  });
  await vi.waitFor(() => expect(document.querySelector('[data-testid="toolbar"]')).not.toBeNull());
}

function expectActiveTool(tool: ToolType) {
  expect(document.querySelector('[data-testid="paper-canvas"]')?.getAttribute('data-active-tool')).toBe(tool);
  const toolbar = document.querySelector('[data-testid="toolbar"]');
  if (toolbar) expect(toolbar.getAttribute('data-active-tool')).toBe(tool);
}

test.each(['layer', 'layer-params', 'eraser'].flatMap((panel) => ['touch', 'pen', 'mouse'].map((pointerType) => ({ panel, pointerType }))))('consumes the Canvas $pointerType press that closes the $panel Panel', async ({ panel, pointerType }) => {
  await renderReadyApp();
  const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="paper-canvas"]')!;
  const canvasInput = vi.fn();
  canvas.addEventListener('pointerdown', canvasInput);
  const press = () => new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerType, pointerId: 1 });
  const openPopover = () => act(() => document.querySelector<HTMLButtonElement>(`[data-testid="open-${panel}-popover"]`)!.click());

  // A closed popover must not block input.
  act(() => canvas.dispatchEvent(press()));
  expect(canvasInput).toHaveBeenCalledOnce();
  canvasInput.mockClear();

  for (let attempt = 0; attempt < 2; attempt++) {
    openPopover();
    expect(document.querySelector(panel === 'layer' ? '[data-testid="layer-rail"]' : '[data-testid="toolbar"]')?.getAttribute('data-popover-open')).toBe('true');
    const firstPress = press();
    act(() => canvas.dispatchEvent(firstPress));
    expect(firstPress.defaultPrevented).toBe(true);
    expect(canvasInput).not.toHaveBeenCalled();
    expect(document.querySelector(panel === 'layer' ? '[data-testid="layer-rail"]' : '[data-testid="toolbar"]')?.getAttribute('data-popover-open')).toBe('false');
    act(() => canvas.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType, pointerId: 1 })));

    const nextPress = press();
    act(() => canvas.dispatchEvent(nextPress));
    expect(nextPress.defaultPrevented).toBe(false);
    expect(canvasInput).toHaveBeenCalledOnce();
    canvasInput.mockClear();
  }

  openPopover();
  act(() => root?.unmount());
  root = undefined;
  const afterUnmount = press();
  canvas.dispatchEvent(afterUnmount);
  expect(afterUnmount.defaultPrevented).toBe(false);
  expect(canvasInput).toHaveBeenCalledOnce();
});

test('writes Toolbar width only to the Layer active at callback time', async () => {
  await renderReadyApp();
  expectActiveTool('draw');

  act(() => document.querySelector<HTMLButtonElement>('[data-testid="activate-layer-2"]')!.click());
  expectActiveTool('draw');
  act(() => document.querySelector<HTMLButtonElement>('[data-testid="set-brush-width"]')!.click());

  expect(mocks.paper.layers.active.id).toBe('layer-2');
  expect(mocks.firstLayer.brush.baseWidth).toBe(0.02);
  expect(mocks.secondLayer.brush.baseWidth).toBe(0.036);
  expect(mocks.brushOptions).toEqual([{ baseWidth: 0.036 }]);
  expect(mocks.paper.setBrush).toHaveBeenCalledOnce();
  expect(Object.keys(mocks.paper.setBrush.mock.calls[0][0])).toEqual(['baseWidth']);

  act(() => document.querySelector<HTMLButtonElement>('[data-testid="activate-layer-1"]')!.click());
  expectActiveTool('draw');
  expect(mocks.paper.activeBrush.baseWidth).toBe(0.02);
  expect(mocks.secondLayer.brush.baseWidth).toBe(0.036);
});

test('remembers eraser width independently of Layer brushes and tool switches', async () => {
  await renderReadyApp();
  const eraserWidth = () => Number(document.querySelector('[data-testid="toolbar"]')?.getAttribute('data-eraser-width'));
  expect(eraserWidth()).toBe(3);
  act(() => document.querySelector<HTMLButtonElement>('[data-testid="select-erase"]')!.click());
  act(() => document.querySelector<HTMLButtonElement>('[data-testid="set-eraser-width"]')!.click());
  expect(eraserWidth()).toBe(12);
  expect(mocks.paper.activeBrush.baseWidth).toBe(0.02);
  expect(mocks.paper.setBrush).not.toHaveBeenCalled();
  act(() => document.querySelector<HTMLButtonElement>('[data-testid="select-draw"]')!.click());
  act(() => document.querySelector<HTMLButtonElement>('[data-testid="set-brush-width"]')!.click());
  act(() => document.querySelector<HTMLButtonElement>('[data-testid="activate-layer-2"]')!.click());
  act(() => document.querySelector<HTMLButtonElement>('[data-testid="select-erase"]')!.click());
  expect(eraserWidth()).toBe(12);
  expect(mocks.firstLayer.brush.baseWidth).toBe(0.036);
  expect(mocks.secondLayer.brush.baseWidth).toBe(0.08);
});

test('isolates tool changes from workspace, layer controls, and dialogs', async () => {
  await renderReadyApp();
  const rendersBefore = { ...mocks.renders };
  for (const count of Object.values(rendersBefore)) expect(count).toBeGreaterThan(0);
  mocks.eventLog.length = 0;

  for (const tool of ['erase', 'draw', 'erase', 'draw'] as const) {
    act(() => document.querySelector<HTMLButtonElement>(`[data-testid="select-${tool}"]`)!.click());
    expectActiveTool(tool);
    expect(mocks.renders).toEqual(rendersBefore);
  }
  expect(mocks.paper.setBrush).not.toHaveBeenCalled();
  expect(mocks.eventLog).toEqual([]);

  act(() => document.querySelector<HTMLButtonElement>('[data-testid="set-brush-width"]')!.click());
  expect(mocks.paper.activeBrush.baseWidth).toBe(0.036);
  expect(mocks.eventLog).toEqual(['contentchange']);
  expect(mocks.renders).toEqual(rendersBefore);
});

test('keeps drawing tool state independent of brushes and Paper operations', async () => {
  await renderReadyApp();
  expectActiveTool('draw');

  // Changing tools is local drawing state: it neither replaces the active Layer Brush nor emits Paper content changes.
  mocks.eventLog.length = 0;
  act(() => document.querySelector<HTMLButtonElement>('[data-testid="select-erase"]')!.click());
  expectActiveTool('erase');
  expect(mocks.paper.setBrush).not.toHaveBeenCalled();
  expect(mocks.eventLog).toEqual([]);

  act(() => document.querySelector<HTMLButtonElement>('[data-testid="select-draw"]')!.click());
  expectActiveTool('draw');
  expect(mocks.paper.setBrush).not.toHaveBeenCalled();
  expect(mocks.eventLog).toEqual([]);
  expect(mocks.paper.layers.active.brush.baseWidth).toBe(0.02);

  // Toolbar width is in UI units; App stores the converted SDK width in a Brush with only baseWidth.
  act(() => document.querySelector<HTMLButtonElement>('[data-testid="set-brush-width"]')!.click());
  expect(mocks.brushOptions).toEqual([{ baseWidth: 0.036 }]);
  expect(Object.keys(mocks.paper.setBrush.mock.calls[0][0])).toEqual(['baseWidth']);
  expect(mocks.paper.layers.active.brush.baseWidth).toBe(0.036);
  expect(mocks.paper.setBrush).toHaveBeenCalledOnce();
  expect(mocks.eventLog).toEqual(['contentchange']);

  act(() => {
    document.querySelector<HTMLButtonElement>('[data-testid="select-erase"]')!.click();
    document.querySelector<HTMLButtonElement>('[data-testid="select-draw"]')!.click();
  });
  expectActiveTool('draw');
  expect(mocks.paper.layers.active.brush.baseWidth).toBe(0.036);
  expect(mocks.paper.setBrush).toHaveBeenCalledOnce();

  act(() => document.querySelector<HTMLButtonElement>('[data-testid="activate-layer-2"]')!.click());
  expectActiveTool('draw');
  expect(mocks.paper.layers.active.id).toBe('layer-2');
  expect(mocks.paper.layers.active.brush.baseWidth).toBe(0.08);
  act(() => document.querySelector<HTMLButtonElement>('[data-testid="activate-layer-1"]')!.click());
  expectActiveTool('draw');
  expect(mocks.paper.layers.active.brush.baseWidth).toBe(0.036);

  act(() => document.querySelector<HTMLButtonElement>('[data-testid="select-erase"]')!.click());
  act(() => document.querySelector<HTMLButtonElement>('[data-testid="activate-layer-2"]')!.click());
  expectActiveTool('erase');
  expect(mocks.paper.layers.active.brush.baseWidth).toBe(0.08);
  act(() => document.querySelector<HTMLButtonElement>('[data-testid="activate-layer-1"]')!.click());
  expectActiveTool('erase');
  expect(mocks.paper.layers.active.brush.baseWidth).toBe(0.036);
  expect(mocks.paper.setBrush).toHaveBeenCalledOnce();
  await act(async () => {
    document.querySelector<HTMLButtonElement>('[data-testid="save-current-paper"]')!.click();
    await Promise.resolve();
  });
  expect(document.querySelector('[data-testid="save-result"]')?.textContent).toBe('saved');
  expect(mocks.paper.exportPaperFile).toHaveBeenCalled();
  expect(mocks.workspace.savePaper).toHaveBeenCalledWith('paper-1', new Uint8Array([7, 8, 9]));
  expectActiveTool('erase');

  // Keep the real CurrentPaperSession transition and App operation wrapper in the path,
  // while the WorkspaceArea mock supplies the actual load/import and completion callbacks.
  let resolveLoadedBytes!: (bytes: Uint8Array) => void;
  const loadedBytes = new Promise<Uint8Array>((resolve) => { resolveLoadedBytes = resolve; });
  mocks.workspace.loadPaper.mockImplementationOnce(async () => loadedBytes);
  await act(async () => {
    document.querySelector<HTMLButtonElement>('[data-testid="import-paper"]')!.click();
    await Promise.resolve();
  });
  await vi.waitFor(() => expect(document.querySelector('[data-testid="sidebar"]')?.getAttribute('data-paper-load-state')).toBe('failed'));
  expect(document.querySelector('[data-testid="paper-canvas"]')?.getAttribute('data-paper-bound')).toBe('false');
  expectActiveTool('erase');

  await act(async () => {
    resolveLoadedBytes(new Uint8Array([1]));
    await Promise.resolve();
    await Promise.resolve();
  });
  await vi.waitFor(() => expect(document.querySelector('[data-testid="sidebar"]')?.getAttribute('data-paper-load-state')).toBe('ready'));
  await vi.waitFor(() => expect(document.querySelector('[data-testid="import-state"]')?.textContent).toBe('done'));

  expect(mocks.workspace.loadPaper).toHaveBeenCalledWith('paper-2');
  expect(mocks.paper.importPaperFile).toHaveBeenCalledWith(new Uint8Array([1]));
  expect(mocks.workspace.setCurrentPaper).toHaveBeenCalledWith('paper-2');
  expect(mocks.paper.layers.active.id).toBe('layer-2');
  expectActiveTool('erase');

  await act(async () => {
    document.querySelector<HTMLButtonElement>('[data-testid="save-current-paper"]')!.click();
    await Promise.resolve();
  });
  expect(mocks.workspace.savePaper).toHaveBeenLastCalledWith('paper-2', new Uint8Array([7, 8, 9]));
  expectActiveTool('erase');
});

test('closing Layer Params through Toolbar leaves the next Canvas press available', async () => {
  await renderReadyApp();
  const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="paper-canvas"]')!;
  const canvasInput = vi.fn();
  canvas.addEventListener('pointerdown', canvasInput);
  act(() => document.querySelector<HTMLButtonElement>('[data-testid="open-layer-params-popover"]')!.click());
  act(() => document.querySelector<HTMLButtonElement>('[data-testid="close-layer-params-popover"]')!.click());
  const press = new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerType: 'pen', pointerId: 9 });
  act(() => canvas.dispatchEvent(press));
  expect(press.defaultPrevented).toBe(false);
  expect(canvasInput).toHaveBeenCalledOnce();
});
