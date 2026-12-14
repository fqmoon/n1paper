// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';

import { AutosaveScheduler } from '@/autosave-scheduler';
import type { PaperImportResult } from 'n1paper';
import { CurrentPaperSession } from './current-paper-session';
import type { PaperWorkspace } from './paper-workspace';
import { usePaperWorkspace, type PaperLoadState } from './use-paper-workspace';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const emptyPaperImportResult = (): PaperImportResult => ({ shaderVersionWarnings: [], shaderParameterWarnings: [] });

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => { resolve = resolvePromise; });
  return { promise, resolve };
}

let reactRoot: Root | undefined;

function renderHook(workspace: PaperWorkspace, paper: {
  animation?: { getTime(): number; setTime(timeUs: number): void };
  exportPaperFile(): Uint8Array;
  importPaperFile(bytes: Uint8Array): Promise<PaperImportResult>;
  newPaper?(): void | Promise<void>;
  newLogoPaper?(): void | Promise<void>;
}, autosave: AutosaveScheduler, archiveWorkspace?: () => Promise<Blob>, onPaperLoaded?: (result?: PaperImportResult) => void, paperLoadState: PaperLoadState = 'ready', runWorkspaceOperation?: (operation: () => Promise<void>) => void | Promise<void>, onPaperLoadFailed?: () => void) {
  let result: ReturnType<typeof usePaperWorkspace> | undefined;
  const root = document.createElement('div');
  document.body.append(root);
  const runtime = { ...paper, isStrokeActive: false };
  const currentPaper = new CurrentPaperSession({ paper: runtime, persistence: workspace });
  if (paperLoadState === 'ready') {
    const id = workspace.getCurrentPaperId();
    if (id !== null) currentPaper.bind(id);
  }
  function Hook() {
    result = usePaperWorkspace({
      workspace,
      archiveWorkspace,
      currentPaper,
      onPaperLoaded,
      onPaperLoadFailed,
      paper: {
        ...paper,
        animation: paper.animation ?? { getTime: () => 0, setTime: () => {} },
        newPaper: paper.newPaper ?? (() => {}),
        newLogoPaper: paper.newLogoPaper ?? (() => {}),
      },
      autosave,
      paperLoadState,
      onWorkspaceOperation: runWorkspaceOperation ?? ((operation) => operation().catch(() => {})),
    });
    return null;
  }
  act(() => {
    reactRoot = createRoot(root);
    reactRoot.render(<Hook />);
  });
  return {
    currentPaper,
    get result() {
      if (!result) throw new Error('Hook did not render');
      return result;
    },
  };
}

afterEach(() => {
  if (reactRoot) act(() => reactRoot?.unmount());
  reactRoot = undefined;
  document.body.replaceChildren();
});

test('refreshes state after selecting, creating, renaming, and deleting Papers', async () => {
  let currentPaperId = 'one';
  const papers = [
    { id: 'one', name: 'One', bytes: new Uint8Array([1]) },
    { id: 'two', name: 'Two', bytes: new Uint8Array([2]) },
  ];
  const workspace = {
    listPapers: vi.fn(async () => papers.map(({ id, name }) => ({ id, name }))),
    getCurrentPaperId: () => currentPaperId,
    loadPaper: vi.fn(async (id: string) => papers.find((paper) => paper.id === id)!.bytes),
    setCurrentPaper: vi.fn(async (id: string) => { currentPaperId = id; }),
    createPaper: vi.fn(async (bytes: Uint8Array) => {
      papers.push({ id: 'three', name: 'Three', bytes: new Uint8Array(bytes) });
      currentPaperId = 'three';
      return { id: 'three', name: 'Three' };
    }),
    renamePaper: vi.fn(async (id: string, name: string) => {
      papers.find((paper) => paper.id === id)!.name = name;
    }),
    deletePaper: vi.fn(async (id: string) => {
      const index = papers.findIndex((paper) => paper.id === id);
      papers.splice(index, 1);
      currentPaperId = 'two';
      return currentPaperId;
    }),
  } as unknown as PaperWorkspace;
  const autosave = new AutosaveScheduler({ saveCurrentPaper: async () => {}, showError: () => {} });
  const flush = vi.spyOn(autosave, 'flush');
  const imported = vi.fn(async () => emptyPaperImportResult());
  const newPaper = vi.fn();
  const hook = renderHook(workspace, {
    exportPaperFile: () => new Uint8Array([9]),
    importPaperFile: imported,
    newPaper,
  }, autosave);

  await act(async () => { await Promise.resolve(); });
  expect(hook.result.papers.map((paper) => paper.id)).toEqual(['one', 'two']);
  expect(hook.result.currentPaperId).toBe('one');

  act(() => hook.result.selectPaper('two'));
  await act(async () => { await Promise.resolve(); });
  expect(imported).toHaveBeenLastCalledWith(new Uint8Array([2]));
  expect(hook.result.currentPaperId).toBe('two');

  act(() => hook.result.createPaper());
  await act(async () => { await Promise.resolve(); });
  expect(hook.result.currentPaperId).toBe('three');
  expect(hook.result.papers.map((paper) => paper.id)).toEqual(['one', 'two', 'three']);
  expect(newPaper).toHaveBeenCalledOnce();

  act(() => hook.result.renamePaper('three', 'Renamed'));
  await act(async () => { await Promise.resolve(); });
  expect(hook.result.papers.find((paper) => paper.id === 'three')?.name).toBe('Renamed');

  act(() => hook.result.deletePaper('three'));
  await act(async () => { await Promise.resolve(); });
  expect(hook.result.currentPaperId).toBe('two');
  expect(hook.result.papers.map((paper) => paper.id)).toEqual(['one', 'two']);
  expect(imported).toHaveBeenLastCalledWith(new Uint8Array([2]));
  expect(flush).toHaveBeenCalledTimes(4);
});

test('notifies after a successful selection but not after failed selection or import', async () => {
  let currentPaperId = 'one';
  let allowSelection = true;
  const workspace = {
    listPapers: async () => [{ id: 'one', name: 'One' }, { id: 'two', name: 'Two' }, { id: 'three', name: 'Three' }],
    getCurrentPaperId: () => currentPaperId,
    loadPaper: vi.fn(async (id: string) => new Uint8Array([id === 'two' ? 2 : id === 'three' ? 3 : 1])),
    setCurrentPaper: vi.fn(async (id: string) => {
      if (!allowSelection) throw new Error('selection failed');
      currentPaperId = id;
    }),
    createPaper: vi.fn(async () => { throw new Error('import persistence failed'); }),
  } as unknown as PaperWorkspace;
  const autosave = new AutosaveScheduler({ saveCurrentPaper: async () => {}, showError: () => {} });
  const imported = vi.fn(async (bytes: Uint8Array) => {
    if (bytes[0] === 0) throw new Error('invalid import');
    return emptyPaperImportResult();
  });
  const onPaperLoaded = vi.fn();
  const hook = renderHook(workspace, {
    exportPaperFile: () => new Uint8Array([9]),
    importPaperFile: imported,
  }, autosave, undefined, onPaperLoaded);

  await act(async () => { await Promise.resolve(); });

  act(() => hook.result.selectPaper('two'));
  await act(async () => { await Promise.resolve(); });
  expect(onPaperLoaded).toHaveBeenCalledOnce();

  allowSelection = false;
  act(() => hook.result.selectPaper('three'));
  await act(async () => { await Promise.resolve(); });
  expect(onPaperLoaded).toHaveBeenCalledOnce();

  act(() => hook.result.importPaper({
    name: 'invalid.n1paper',
    arrayBuffer: async () => new Uint8Array([0]).buffer,
  } as File));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  expect(onPaperLoaded).toHaveBeenCalledOnce();
});

test('forwards Paper import warnings after a successful Paper load', async () => {
  let currentPaperId = 'one';
  const workspace = {
    listPapers: async () => [{ id: 'one', name: 'One' }, { id: 'two', name: 'Two' }],
    getCurrentPaperId: () => currentPaperId,
    loadPaper: async () => new Uint8Array([2]),
    setCurrentPaper: async (id: string) => { currentPaperId = id; },
  } as unknown as PaperWorkspace;
  const autosave = new AutosaveScheduler({ saveCurrentPaper: async () => {}, showError: () => {} });
  const importResult: PaperImportResult = {
    shaderVersionWarnings: [{ layerId: 'layer-2', fileShaderApiVersion: 2, materialShaderApiVersion: 3 }],
    shaderParameterWarnings: [
      { layerId: 'layer-2', code: 'invalid-value', parameterName: 'n1_param_color', message: '取值格式无法识别，已改用默认值。' },
    ],
  };
  const imported = vi.fn(async () => importResult);
  const onPaperLoaded = vi.fn<(result?: PaperImportResult) => void>();
  const hook = renderHook(workspace, {
    exportPaperFile: () => new Uint8Array([9]),
    importPaperFile: imported,
  }, autosave, undefined, onPaperLoaded);

  await act(async () => { await Promise.resolve(); });
  act(() => hook.result.selectPaper('two'));
  await act(async () => { await Promise.resolve(); });

  expect(onPaperLoaded).toHaveBeenCalledWith(importResult);
});

test('restores the previous canvas when selecting or creating a Paper fails', async () => {
  let currentPaperId = 'one';
  let runtimeBytes = new Uint8Array([9]);
  const newPaper = vi.fn(() => { runtimeBytes = new Uint8Array([4]); });
  const createPaper = vi.fn(async () => { throw new Error('creation failed'); });
  const workspace = {
    listPapers: async () => [{ id: 'one', name: 'One' }, { id: 'two', name: 'Two' }],
    getCurrentPaperId: () => currentPaperId,
    loadPaper: async () => new Uint8Array([2]),
    setCurrentPaper: async () => { throw new Error('selection failed'); },
    createPaper,
  } as unknown as PaperWorkspace;
  const autosave = new AutosaveScheduler({ saveCurrentPaper: async () => {}, showError: () => {} });
  const imported = vi.fn(async (bytes: Uint8Array) => {
    runtimeBytes = new Uint8Array(bytes);
    return emptyPaperImportResult();
  });
  const hook = renderHook(workspace, {
    exportPaperFile: () => runtimeBytes,
    importPaperFile: imported,
    newPaper,
  }, autosave);

  await act(async () => { await Promise.resolve(); });
  act(() => hook.result.selectPaper('two'));
  await act(async () => { await Promise.resolve(); });
  expect(imported).toHaveBeenLastCalledWith(new Uint8Array([9]));
  expect(currentPaperId).toBe('one');

  act(() => hook.result.createPaper());
  await act(async () => { await Promise.resolve(); });
  expect(newPaper).toHaveBeenCalledOnce();
  expect(createPaper).toHaveBeenLastCalledWith(new Uint8Array([4]));
  expect(imported).toHaveBeenLastCalledWith(new Uint8Array([9]));
  expect(runtimeBytes).toEqual(new Uint8Array([9]));
});

test('waits for described new Paper initialization before exporting it for persistence', async () => {
  let currentPaperId = 'broken';
  let runtimeBytes = new Uint8Array([0]);
  const initialization = deferred<void>();
  const initializationStarted = deferred<void>();
  const operationFinished = deferred<void>();
  const exported = vi.fn(() => new Uint8Array(runtimeBytes));
  const createPaper = vi.fn(async (bytes: Uint8Array) => {
    currentPaperId = 'new';
    expect(bytes).toEqual(new Uint8Array([4]));
    return { id: 'new', name: 'New' };
  });
  const workspace = {
    listPapers: async () => [{ id: 'broken', name: 'Broken' }, { id: 'new', name: 'New' }],
    getCurrentPaperId: () => currentPaperId,
    createPaper,
  } as unknown as PaperWorkspace;
  const autosave = new AutosaveScheduler({ saveCurrentPaper: async () => {}, showError: () => {} });
  const newPaper = vi.fn(() => {
    initializationStarted.resolve(undefined);
    return initialization.promise;
  });
  const hook = renderHook(workspace, {
    exportPaperFile: exported,
    importPaperFile: vi.fn(async () => emptyPaperImportResult()),
    newPaper,
  }, autosave, undefined, undefined, 'failed', async (operation) => {
    try {
      await operation();
    } finally {
      operationFinished.resolve(undefined);
    }
  });

  await act(async () => { await Promise.resolve(); });
  act(() => hook.result.createPaper());
  await act(async () => { await initializationStarted.promise; });

  expect(exported).not.toHaveBeenCalled();
  expect(createPaper).not.toHaveBeenCalled();

  runtimeBytes = new Uint8Array([4]);
  initialization.resolve(undefined);
  await act(async () => { await operationFinished.promise; });

  expect(exported).toHaveBeenCalledOnce();
  expect(createPaper).toHaveBeenCalledWith(new Uint8Array([4]));
  expect(currentPaperId).toBe('new');
});

test('rolls back the previous Paper when persistence fails after async new Paper succeeds', async () => {
  let currentPaperId = 'one';
  let runtimeBytes = new Uint8Array([9]);
  let animationTime = 765432;
  const setTime = vi.fn((timeUs: number) => { animationTime = timeUs; });
  const initialization = deferred<void>();
  const initializationStarted = deferred<void>();
  const operationFinished = deferred<void>();
  const exported = vi.fn(() => new Uint8Array(runtimeBytes));
  const newPaper = vi.fn(() => {
    initializationStarted.resolve(undefined);
    return initialization.promise;
  });
  const createPaper = vi.fn(async () => { throw new Error('creation failed'); });
  const workspace = {
    listPapers: async () => [{ id: 'one', name: 'One' }],
    getCurrentPaperId: () => currentPaperId,
    createPaper,
  } as unknown as PaperWorkspace;
  const autosave = new AutosaveScheduler({ saveCurrentPaper: async () => {}, showError: () => {} });
  const imported = vi.fn(async (bytes: Uint8Array) => {
    runtimeBytes = new Uint8Array(bytes);
    animationTime = 0;
    return emptyPaperImportResult();
  });
  const hook = renderHook(workspace, {
    animation: { getTime: () => animationTime, setTime },
    exportPaperFile: exported,
    importPaperFile: imported,
    newPaper,
  }, autosave, undefined, undefined, 'ready', async (operation) => {
    try {
      await operation();
    } catch {
      // The hook's default workspace runner also consumes operation failures.
    } finally {
      operationFinished.resolve(undefined);
    }
  });

  await act(async () => { await Promise.resolve(); });
  act(() => hook.result.createPaper());
  await act(async () => { await initializationStarted.promise; });
  expect(createPaper).not.toHaveBeenCalled();

  runtimeBytes = new Uint8Array([4]);
  animationTime = 0;
  initialization.resolve(undefined);
  await act(async () => { await operationFinished.promise; });

  expect(createPaper).toHaveBeenCalledWith(new Uint8Array([4]));
  expect(imported).toHaveBeenCalledOnce();
  expect(imported).toHaveBeenCalledWith(new Uint8Array([9]));
  expect(runtimeBytes).toEqual(new Uint8Array([9]));
  expect(setTime).toHaveBeenCalledWith(765432);
  expect(animationTime).toBe(765432);
  expect(currentPaperId).toBe('one');
  expect(hook.currentPaper.state).toBe('bound');
  expect(hook.currentPaper.currentPaperId).toBe('one');
});

test('keeps the previous Paper when the fresh Paper rejects, without importing it back', async () => {
  let runtimeBytes = new Uint8Array([9]);
  // A described new Paper builds its Layers before adopting them, so a
  // rejection leaves the runtime the caller already had.
  const newPaper = vi.fn(async () => { throw new Error('Layer build failed'); });
  const createPaper = vi.fn(async () => ({ id: 'three', name: 'Three' }));
  const workspace = {
    listPapers: async () => [{ id: 'one', name: 'One' }],
    getCurrentPaperId: () => 'one',
    loadPaper: async () => new Uint8Array([2]),
    setCurrentPaper: async () => {},
    createPaper,
  } as unknown as PaperWorkspace;
  const autosave = new AutosaveScheduler({ saveCurrentPaper: async () => {}, showError: () => {} });
  const imported = vi.fn(async (bytes: Uint8Array) => {
    runtimeBytes = new Uint8Array(bytes);
    return emptyPaperImportResult();
  });
  const hook = renderHook(workspace, {
    exportPaperFile: () => runtimeBytes,
    importPaperFile: imported,
    newPaper,
  }, autosave);

  await act(async () => { await Promise.resolve(); });
  act(() => hook.result.createPaper());
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(newPaper).toHaveBeenCalledOnce();
  expect(createPaper).not.toHaveBeenCalled();
  expect(imported).not.toHaveBeenCalled();
  expect(runtimeBytes).toEqual(new Uint8Array([9]));
  expect(hook.currentPaper.state).toBe('bound');
  expect(hook.currentPaper.currentPaperId).toBe('one');
});

test('loading state rejects every workspace operation', async () => {
  const workspace = {
    listPapers: vi.fn(async () => [{ id: 'one', name: 'One' }]),
    getCurrentPaperId: vi.fn(() => 'one'),
    loadPaper: vi.fn(async () => new Uint8Array([2])),
    setCurrentPaper: vi.fn(async () => {}),
    createPaper: vi.fn(async () => ({ id: 'new', name: 'New' })),
    renamePaper: vi.fn(async () => {}),
    movePaperToTop: vi.fn(async () => {}),
    deletePaper: vi.fn(async () => null),
    clear: vi.fn(async () => {}),
  } as unknown as PaperWorkspace;
  const autosave = new AutosaveScheduler({ saveCurrentPaper: async () => {}, showError: () => {} });
  const flush = vi.spyOn(autosave, 'flush');
  const waitForIdle = vi.spyOn(autosave, 'waitForIdle');
  const exported = vi.fn(() => new Uint8Array([9]));
  const imported = vi.fn(async () => emptyPaperImportResult());
  const newPaper = vi.fn();
  const hook = renderHook(workspace, {
    exportPaperFile: exported,
    importPaperFile: imported,
    newPaper,
  }, autosave, async () => new Blob(), undefined, 'loading');

  await act(async () => { await Promise.resolve(); });
  act(() => {
    hook.result.selectPaper('two');
    hook.result.createPaper();
    hook.result.importPaper({ name: 'paper.n1paper', arrayBuffer: async () => new ArrayBuffer(0) } as File);
    hook.result.renamePaper('one', 'Renamed');
    hook.result.movePaperToTop('one');
    hook.result.duplicatePaper('one');
    hook.result.exportPaper('one', 'One');
    hook.result.deletePaper('one');
    hook.result.clearWorkspace();
  });
  await act(async () => { await hook.result.exportWorkspace(); });

  expect(workspace.listPapers).toHaveBeenCalledOnce();
  expect(workspace.loadPaper).not.toHaveBeenCalled();
  expect(workspace.setCurrentPaper).not.toHaveBeenCalled();
  expect(workspace.createPaper).not.toHaveBeenCalled();
  expect(workspace.renamePaper).not.toHaveBeenCalled();
  expect(workspace.movePaperToTop).not.toHaveBeenCalled();
  expect(workspace.deletePaper).not.toHaveBeenCalled();
  expect(workspace.clear).not.toHaveBeenCalled();
  expect(flush).not.toHaveBeenCalled();
  expect(waitForIdle).not.toHaveBeenCalled();
  expect(exported).not.toHaveBeenCalled();
  expect(imported).not.toHaveBeenCalled();
  expect(newPaper).not.toHaveBeenCalled();
});

test('failed state switches Papers without flushing or exporting the damaged Paper', async () => {
  let currentPaperId = 'broken';
  const workspace = {
    listPapers: async () => [{ id: 'broken', name: 'Broken' }, { id: 'healthy', name: 'Healthy' }],
    getCurrentPaperId: () => currentPaperId,
    loadPaper: vi.fn(async () => new Uint8Array([2])),
    setCurrentPaper: vi.fn(async (id: string) => { currentPaperId = id; }),
  } as unknown as PaperWorkspace;
  const autosave = new AutosaveScheduler({ saveCurrentPaper: async () => {}, showError: () => {} });
  const flush = vi.spyOn(autosave, 'flush');
  const exported = vi.fn(() => new Uint8Array([9]));
  const imported = vi.fn(async () => emptyPaperImportResult());
  const onPaperLoaded = vi.fn();
  const hook = renderHook(workspace, {
    exportPaperFile: exported,
    importPaperFile: imported,
  }, autosave, undefined, onPaperLoaded, 'failed');

  await act(async () => { await Promise.resolve(); });
  act(() => hook.result.selectPaper('healthy'));
  await act(async () => { await Promise.resolve(); });

  expect(flush).not.toHaveBeenCalled();
  expect(exported).not.toHaveBeenCalled();
  expect(workspace.loadPaper).toHaveBeenCalledWith('healthy');
  expect(imported).toHaveBeenCalledWith(new Uint8Array([2]));
  expect(currentPaperId).toBe('healthy');
  expect(onPaperLoaded).toHaveBeenCalledOnce();
});

test('failed state keeps the current Paper when the selected target cannot be imported', async () => {
  let currentPaperId = 'broken';
  const workspace = {
    listPapers: async () => [{ id: 'broken', name: 'Broken' }, { id: 'invalid', name: 'Invalid' }],
    getCurrentPaperId: () => currentPaperId,
    loadPaper: vi.fn(async () => new Uint8Array([2])),
    setCurrentPaper: vi.fn(async (id: string) => { currentPaperId = id; }),
  } as unknown as PaperWorkspace;
  const autosave = new AutosaveScheduler({ saveCurrentPaper: async () => {}, showError: () => {} });
  const flush = vi.spyOn(autosave, 'flush');
  const exported = vi.fn(() => new Uint8Array([9]));
  const imported = vi.fn(async () => { throw new Error('invalid Paper'); });
  const onPaperLoaded = vi.fn();
  const hook = renderHook(workspace, {
    exportPaperFile: exported,
    importPaperFile: imported,
  }, autosave, undefined, onPaperLoaded, 'failed');

  await act(async () => { await Promise.resolve(); });
  act(() => hook.result.selectPaper('invalid'));
  await act(async () => { await Promise.resolve(); });

  expect(flush).not.toHaveBeenCalled();
  expect(exported).not.toHaveBeenCalled();
  expect(imported).toHaveBeenCalledWith(new Uint8Array([2]));
  expect(workspace.setCurrentPaper).not.toHaveBeenCalled();
  expect(currentPaperId).toBe('broken');
  expect(onPaperLoaded).not.toHaveBeenCalled();
});

test('ready state keeps the original runtime and does not re-import its snapshot when target import fails', async () => {
  let currentPaperId = 'one';
  let runtimeBytes = new Uint8Array([9]);
  const workspace = {
    listPapers: async () => [{ id: 'one', name: 'One' }, { id: 'invalid', name: 'Invalid' }],
    getCurrentPaperId: () => currentPaperId,
    loadPaper: vi.fn(async () => new Uint8Array([2])),
    setCurrentPaper: vi.fn(async (id: string) => { currentPaperId = id; }),
  } as unknown as PaperWorkspace;
  const autosave = new AutosaveScheduler({ saveCurrentPaper: async () => {}, showError: () => {} });
  const flush = vi.spyOn(autosave, 'flush');
  const imported = vi.fn(async (bytes: Uint8Array) => {
    if (bytes[0] === 2) throw new Error('invalid Paper');
    runtimeBytes = new Uint8Array(bytes);
    return emptyPaperImportResult();
  });
  const hook = renderHook(workspace, {
    exportPaperFile: () => new Uint8Array(runtimeBytes),
    importPaperFile: imported,
  }, autosave);

  await act(async () => { await Promise.resolve(); });
  act(() => hook.result.selectPaper('invalid'));
  await act(async () => { await Promise.resolve(); });

  expect(flush).toHaveBeenCalledOnce();
  expect(imported).toHaveBeenCalledTimes(1);
  expect(imported).toHaveBeenCalledWith(new Uint8Array([2]));
  expect(runtimeBytes).toEqual(new Uint8Array([9]));
  expect(currentPaperId).toBe('one');
  expect(workspace.setCurrentPaper).not.toHaveBeenCalled();
});

test('failed state rejects non-recovery Workspace operations', async () => {
  const workspace = {
    listPapers: async () => [{ id: 'broken', name: 'Broken' }],
    getCurrentPaperId: () => 'broken',
    renamePaper: vi.fn(async () => undefined),
    movePaperToTop: vi.fn(async () => undefined),
    deletePaper: vi.fn(async () => null),
  } as unknown as PaperWorkspace;
  const autosave = new AutosaveScheduler({ saveCurrentPaper: async () => {}, showError: () => {} });
  const flush = vi.spyOn(autosave, 'flush');
  const paper = {
    exportPaperFile: vi.fn(() => new Uint8Array([9])),
    importPaperFile: vi.fn(async () => emptyPaperImportResult()),
  };
  const hook = renderHook(workspace, paper, autosave, undefined, undefined, 'failed');

  await act(async () => { await Promise.resolve(); });
  act(() => {
    hook.result.importPaper({ name: 'paper.n1paper', arrayBuffer: async () => new ArrayBuffer(0) } as File);
    hook.result.renamePaper('broken', 'Renamed');
    hook.result.movePaperToTop('broken');
    hook.result.duplicatePaper('broken');
    hook.result.exportPaper('broken', 'Broken');
    hook.result.exportWorkspace();
    hook.result.deletePaper('broken');
    hook.result.clearWorkspace();
  });
  await act(async () => { await Promise.resolve(); });

  expect(flush).not.toHaveBeenCalled();
  expect(paper.exportPaperFile).not.toHaveBeenCalled();
  expect(workspace.renamePaper).not.toHaveBeenCalled();
  expect(workspace.movePaperToTop).not.toHaveBeenCalled();
  expect(workspace.deletePaper).not.toHaveBeenCalled();
});

test('failed state creates a new Paper without exporting or rolling back the damaged Paper', async () => {
  let currentPaperId = 'broken';
  const workspace = {
    listPapers: async () => [{ id: 'broken', name: 'Broken' }, { id: 'new', name: 'New' }],
    getCurrentPaperId: () => currentPaperId,
    createPaper: vi.fn(async (bytes: Uint8Array) => {
      expect(bytes).toEqual(new Uint8Array([4]));
      currentPaperId = 'new';
      return { id: 'new', name: 'New' };
    }),
  } as unknown as PaperWorkspace;
  const autosave = new AutosaveScheduler({ saveCurrentPaper: async () => {}, showError: () => {} });
  const flush = vi.spyOn(autosave, 'flush');
  let runtimeBytes = new Uint8Array([0]);
  const exported = vi.fn(() => new Uint8Array(runtimeBytes));
  const newPaper = vi.fn(() => { runtimeBytes = new Uint8Array([4]); });
  const hook = renderHook(workspace, {
    exportPaperFile: exported,
    importPaperFile: vi.fn(async () => emptyPaperImportResult()),
    newPaper,
  }, autosave, undefined, undefined, 'failed');

  await act(async () => { await Promise.resolve(); });
  act(() => hook.result.createPaper());
  await act(async () => { await Promise.resolve(); });

  expect(flush).not.toHaveBeenCalled();
  expect(exported).toHaveBeenCalledOnce();
  expect(newPaper).toHaveBeenCalledOnce();
  expect(workspace.createPaper).toHaveBeenCalledWith(new Uint8Array([4]));
  expect(currentPaperId).toBe('new');
});

test('imports a Paper as the current Paper after flushing the previous Paper', async () => {
  let currentPaperId = 'one';
  const papers = [{ id: 'one', name: 'One', bytes: new Uint8Array([1]) }];
  const calls: string[] = [];
  const createPaper = vi.fn(async (bytes: Uint8Array, options: { name?: string }) => {
    calls.push('create');
    papers.push({ id: 'two', name: options.name!, bytes: new Uint8Array(bytes) });
    currentPaperId = 'two';
    return { id: 'two', name: options.name! };
  });
  const workspace = {
    listPapers: vi.fn(async () => papers.map(({ id, name }) => ({ id, name }))),
    getCurrentPaperId: () => currentPaperId,
    createPaper,
  } as unknown as PaperWorkspace;
  const autosave = new AutosaveScheduler({ saveCurrentPaper: async () => {}, showError: () => {} });
  vi.spyOn(autosave, 'flush').mockImplementation(async () => { calls.push('flush'); });
  const importResult: PaperImportResult = {
    shaderVersionWarnings: [],
    shaderParameterWarnings: [
      { layerId: 'layer-1', code: 'unknown-parameter', parameterName: 'n1_param_old', message: 'Shader 未声明该参数，已忽略。' },
    ],
  };
  const imported = vi.fn(async (bytes: Uint8Array) => {
    calls.push(`import:${bytes[0]}`);
    return importResult;
  });
  const onPaperLoaded = vi.fn<(result?: PaperImportResult) => void>();
  const hook = renderHook(workspace, {
    exportPaperFile: () => new Uint8Array([9]),
    importPaperFile: imported,
  }, autosave, undefined, onPaperLoaded);

  await act(async () => { await Promise.resolve(); });
  const file = {
    name: 'meeting-note.N1PAPER',
    arrayBuffer: async () => new Uint8Array([2]).buffer,
  } as File;
  act(() => hook.result.importPaper(file));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

  expect(calls).toEqual(['flush', 'import:2', 'create']);
  expect(createPaper).toHaveBeenCalledWith(new Uint8Array([2]), { name: 'meeting-note' });
  expect(currentPaperId).toBe('two');
  expect(hook.result.currentPaperId).toBe('two');
  expect(hook.result.papers).toEqual([
    { id: 'one', name: 'One' },
    { id: 'two', name: 'meeting-note' },
  ]);
  // The imported file's original bytes are still what the Workspace persists.
  expect(papers[1].bytes).toEqual(new Uint8Array([2]));
  expect(onPaperLoaded).toHaveBeenCalledWith(importResult);
});

test('does not create a Paper for invalid import data and restores the runtime if creation fails', async () => {
  const createPaper = vi.fn(async () => { throw new Error('creation failed'); });
  const workspace = {
    listPapers: async () => [{ id: 'one', name: 'One' }],
    getCurrentPaperId: () => 'one',
    createPaper,
  } as unknown as PaperWorkspace;
  const autosave = new AutosaveScheduler({ saveCurrentPaper: async () => {}, showError: () => {} });
  let runtimeBytes = new Uint8Array([9]);
  const imported = vi.fn(async (bytes: Uint8Array) => {
    runtimeBytes = new Uint8Array(bytes);
    if (bytes[0] === 0) throw new Error('invalid file');
    return emptyPaperImportResult();
  });
  const hook = renderHook(workspace, {
    exportPaperFile: () => new Uint8Array([9]),
    importPaperFile: imported,
  }, autosave);

  await act(async () => { await Promise.resolve(); });
  act(() => hook.result.importPaper({
    name: 'invalid.n1paper',
    arrayBuffer: async () => new Uint8Array([0]).buffer,
  } as File));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  expect(createPaper).not.toHaveBeenCalled();
  expect(runtimeBytes).toEqual(new Uint8Array([9]));
  expect(imported).toHaveBeenLastCalledWith(new Uint8Array([9]));

  act(() => hook.result.importPaper({
    name: 'valid.n1paper',
    arrayBuffer: async () => new Uint8Array([2]).buffer,
  } as File));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  expect(createPaper).toHaveBeenCalledOnce();
  expect(imported).toHaveBeenLastCalledWith(new Uint8Array([9]));
});

test('moves a Paper to the top, refreshes the list, and does not flush autosave', async () => {
  const papers = [
    { id: 'one', name: 'One' },
    { id: 'two', name: 'Two' },
  ];
  const movePaperToTop = vi.fn(async (id: string) => {
    const index = papers.findIndex((paper) => paper.id === id);
    papers.unshift(...papers.splice(index, 1));
  });
  const workspace = {
    listPapers: vi.fn(async () => [...papers]),
    getCurrentPaperId: () => 'one',
    movePaperToTop,
  } as unknown as PaperWorkspace;
  const autosave = new AutosaveScheduler({ saveCurrentPaper: async () => {}, showError: () => {} });
  const flush = vi.spyOn(autosave, 'flush');
  const hook = renderHook(workspace, {
    exportPaperFile: () => new Uint8Array(),
    importPaperFile: async () => emptyPaperImportResult(),
  }, autosave);

  await act(async () => { await Promise.resolve(); });
  act(() => hook.result.movePaperToTop('two'));
  await act(async () => { await Promise.resolve(); });

  expect(movePaperToTop).toHaveBeenCalledWith('two');
  expect(hook.result.papers.map((paper) => paper.id)).toEqual(['two', 'one']);
  expect(flush).not.toHaveBeenCalled();
});

test('creates a fresh Logo Paper after deleting the last Paper', async () => {
  let currentPaperId: string | null = 'one';
  const papers = [{ id: 'one', name: 'One' }];
  const createPaper = vi.fn(async (bytes: Uint8Array) => {
    papers.push({ id: 'new', name: 'New' });
    currentPaperId = 'new';
    expect(bytes).toEqual(new Uint8Array([4]));
    return { id: 'new', name: 'New' };
  });
  const workspace = {
    listPapers: async () => papers.map(({ id, name }) => ({ id, name })),
    getCurrentPaperId: () => currentPaperId,
    deletePaper: vi.fn(async () => {
      papers.splice(0);
      currentPaperId = null;
      return null;
    }),
    createPaper,
  } as unknown as PaperWorkspace;
  const autosave = new AutosaveScheduler({ saveCurrentPaper: async () => {}, showError: () => {} });
  const newPaper = vi.fn();
  const newLogoPaper = vi.fn();
  const imported = vi.fn(async () => emptyPaperImportResult());
  const hook = renderHook(workspace, {
    exportPaperFile: () => newLogoPaper.mock.calls.length === 0 ? new Uint8Array([9]) : new Uint8Array([4]),
    importPaperFile: imported,
    newPaper,
    newLogoPaper,
  }, autosave);

  await act(async () => { await Promise.resolve(); });
  act(() => hook.result.deletePaper('one'));
  await act(async () => { await Promise.resolve(); });

  expect(newLogoPaper).toHaveBeenCalledOnce();
  expect(newPaper).not.toHaveBeenCalled();
  expect(createPaper).toHaveBeenCalledOnce();
  expect(imported).not.toHaveBeenCalled();
  expect(hook.result.currentPaperId).toBe('new');
});

test('discards pending autosave and waits before clearing the Workspace and creating a Logo Paper', async () => {
  let currentPaperId: string | null = 'one';
  const papers = [{ id: 'one', name: 'One' }];
  const calls: string[] = [];
  const workspace = {
    listPapers: async () => papers.map(({ id, name }) => ({ id, name })),
    getCurrentPaperId: () => currentPaperId,
    clear: vi.fn(async () => {
      calls.push('clear');
      papers.splice(0);
      currentPaperId = null;
    }),
    createPaper: vi.fn(async () => {
      calls.push('create');
      papers.push({ id: 'blank', name: 'Blank' });
      currentPaperId = 'blank';
      return { id: 'blank', name: 'Blank' };
    }),
  } as unknown as PaperWorkspace;
  const autosave = new AutosaveScheduler({ saveCurrentPaper: async () => {}, showError: () => {} });
  let releaseAutosave: (() => void) | undefined;
  const autosaveBarrier = new Promise<void>((resolve) => { releaseAutosave = resolve; });
  const discardPending = vi.spyOn(autosave, 'discardPending').mockImplementation(() => {
    calls.push('discard');
  });
  const waitForIdle = vi.spyOn(autosave, 'waitForIdle').mockImplementation(async () => {
    calls.push('wait');
    await autosaveBarrier;
  });
  const imported = vi.fn(async (bytes: Uint8Array) => {
    calls.push(`import:${bytes[0]}`);
    return emptyPaperImportResult();
  });
  const newPaper = vi.fn();
  const newLogoPaper = vi.fn(() => { calls.push('logo'); });
  const hook = renderHook(workspace, {
    exportPaperFile: () => new Uint8Array([9]),
    importPaperFile: imported,
    newPaper,
    newLogoPaper,
  }, autosave);

  await act(async () => { await Promise.resolve(); });
  act(() => hook.result.clearWorkspace());
  await act(async () => { await Promise.resolve(); });

  expect(discardPending).toHaveBeenCalledOnce();
  expect(waitForIdle).toHaveBeenCalledOnce();
  expect(workspace.clear).not.toHaveBeenCalled();
  await act(async () => { releaseAutosave?.(); });
  expect(workspace.clear).toHaveBeenCalledOnce();
  expect(calls).toEqual(['discard', 'wait', 'clear', 'logo', 'create']);
  expect(hook.result.currentPaperId).toBe('blank');
  expect(hook.result.papers).toEqual([{ id: 'blank', name: 'Blank' }]);
});

test('flushes before exporting the requested Paper without changing the current selection', async () => {
  let currentPaperId = 'one';
  const loadPaper = vi.fn(async (id: string) => id === 'one' ? new Uint8Array([1]) : new Uint8Array([2]));
  const workspace = {
    listPapers: async () => [{ id: 'one', name: 'One' }, { id: 'two', name: 'Two' }],
    getCurrentPaperId: () => currentPaperId,
    loadPaper,
    setCurrentPaper: vi.fn(),
  } as unknown as PaperWorkspace;
  const autosave = new AutosaveScheduler({ saveCurrentPaper: async () => {}, showError: () => {} });
  const flush = vi.spyOn(autosave, 'flush');
  const imported = vi.fn(async () => emptyPaperImportResult());
  const createObjectUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:paper');
  let clickedAnchor: HTMLAnchorElement | undefined;
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    clickedAnchor = this;
  });
  const hook = renderHook(workspace, {
    exportPaperFile: () => new Uint8Array([9]),
    importPaperFile: imported,
  }, autosave);

  await act(async () => { await Promise.resolve(); });
  act(() => hook.result.exportPaper('two', 'Two: draft'));
  await act(async () => { await Promise.resolve(); });

  expect(loadPaper).toHaveBeenCalledWith('two');
  expect(flush).toHaveBeenCalledOnce();
  expect(currentPaperId).toBe('one');
  expect(workspace.setCurrentPaper).not.toHaveBeenCalled();
  expect(imported).not.toHaveBeenCalled();
  expect(click).toHaveBeenCalledOnce();
  expect(createObjectUrl).toHaveBeenCalledOnce();
  expect(clickedAnchor?.download).toBe('Two_ draft.n1paper');

  const callOrder: string[] = [];
  flush.mockClear();
  loadPaper.mockClear();
  flush.mockImplementation(async () => { callOrder.push('flush'); });
  loadPaper.mockImplementation(async () => {
    callOrder.push('load');
    return new Uint8Array([1]);
  });
  act(() => hook.result.exportPaper('one', 'One'));
  await act(async () => { await Promise.resolve(); });

  expect(callOrder).toEqual(['flush', 'load']);
  expect(loadPaper).toHaveBeenLastCalledWith('one');
  expect(currentPaperId).toBe('one');
});

test('flushes a pending autosave before dumping and downloading the Workspace archive', async () => {
  const calls: string[] = [];
  let releaseSave: (() => void) | undefined;
  const saveBarrier = new Promise<void>((resolve) => { releaseSave = resolve; });
  const autosave = new AutosaveScheduler({
    saveCurrentPaper: async () => {
      calls.push('save');
      await saveBarrier;
    },
    showError: () => {},
  });
  const workspace = {
    listPapers: async () => [],
    getCurrentPaperId: () => null,
  } as unknown as PaperWorkspace;
  const archiveWorkspace = vi.fn(async () => {
    calls.push('dump');
    return new Blob();
  });
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:workspace');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  const hook = renderHook(workspace, {
    exportPaperFile: () => new Uint8Array(),
    importPaperFile: async () => emptyPaperImportResult(),
  }, autosave, archiveWorkspace);

  await act(async () => { await Promise.resolve(); });
  autosave.requestAutoSave();
  let exporting: Promise<void> | undefined;
  act(() => { exporting = hook.result.exportWorkspace(); });
  await act(async () => { await Promise.resolve(); });
  expect(calls).toEqual(['save']);
  expect(archiveWorkspace).not.toHaveBeenCalled();

  await act(async () => {
    releaseSave?.();
    await exporting;
  });
  expect(calls).toEqual(['save', 'dump']);
});

test('does not save the old Paper during an A to B selection transition', async () => {
  let currentPaperId = 'a';
  let runtimeBytes = new Uint8Array([1]);
  let releaseSelection!: () => void;
  let selectionStarted!: () => void;
  const selectionBarrier = new Promise<void>((resolve) => { releaseSelection = resolve; });
  const selectionStart = new Promise<void>((resolve) => { selectionStarted = resolve; });
  const savePaper = vi.fn(async () => undefined);
  const workspace = {
    listPapers: async () => [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }],
    getCurrentPaperId: () => currentPaperId,
    loadPaper: vi.fn(async () => new Uint8Array([2])),
    setCurrentPaper: vi.fn(async (id: string) => {
      selectionStarted();
      await selectionBarrier;
      currentPaperId = id;
    }),
    savePaper,
  } as unknown as PaperWorkspace;
  const imported = vi.fn(async (bytes: Uint8Array) => {
    runtimeBytes = new Uint8Array(bytes);
    return emptyPaperImportResult();
  });
  const autosave = new AutosaveScheduler({ saveCurrentPaper: async () => {}, showError: () => {} });
  let operation!: Promise<void>;
  const hook = renderHook(workspace, {
    exportPaperFile: () => new Uint8Array(runtimeBytes),
    importPaperFile: imported,
  }, autosave, undefined, undefined, 'ready', (nextOperation) => { operation = nextOperation(); });

  await act(async () => { await Promise.resolve(); });
  act(() => hook.result.selectPaper('b'));
  await act(async () => { await selectionStart; });

  await expect(hook.currentPaper.saveCurrentPaper()).resolves.toBe('deferred');
  expect(savePaper).not.toHaveBeenCalled();

  releaseSelection();
  await act(async () => { await operation; });
  await expect(hook.currentPaper.saveCurrentPaper()).resolves.toBe('saved');
  expect(savePaper).toHaveBeenCalledWith('b', new Uint8Array([2]));
});

test('does not save the old Paper while creating a new Paper', async () => {
  let currentPaperId = 'a';
  let runtimeBytes = new Uint8Array([1]);
  let releaseCreate!: () => void;
  let createStarted!: () => void;
  const createBarrier = new Promise<void>((resolve) => { releaseCreate = resolve; });
  const createStart = new Promise<void>((resolve) => { createStarted = resolve; });
  const savePaper = vi.fn(async () => undefined);
  const workspace = {
    listPapers: async () => [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }],
    getCurrentPaperId: () => currentPaperId,
    createPaper: vi.fn(async () => {
      createStarted();
      await createBarrier;
      currentPaperId = 'b';
      return { id: 'b', name: 'B' };
    }),
    savePaper,
  } as unknown as PaperWorkspace;
  const autosave = new AutosaveScheduler({ saveCurrentPaper: async () => {}, showError: () => {} });
  const newPaper = vi.fn(() => { runtimeBytes = new Uint8Array([2]); });
  let operation!: Promise<void>;
  const hook = renderHook(workspace, {
    exportPaperFile: () => new Uint8Array(runtimeBytes),
    importPaperFile: async (bytes: Uint8Array) => {
      runtimeBytes = new Uint8Array(bytes);
      return emptyPaperImportResult();
    },
    newPaper,
  }, autosave, undefined, undefined, 'ready', (nextOperation) => { operation = nextOperation(); });

  await act(async () => { await Promise.resolve(); });
  act(() => hook.result.createPaper());
  await act(async () => { await createStart; });

  await expect(hook.currentPaper.saveCurrentPaper()).resolves.toBe('deferred');
  expect(savePaper).not.toHaveBeenCalled();

  releaseCreate();
  await act(async () => { await operation; });
  await expect(hook.currentPaper.saveCurrentPaper()).resolves.toBe('saved');
  expect(savePaper).toHaveBeenCalledWith('b', new Uint8Array([2]));
});

test('does not save the old Paper while importing a new Paper', async () => {
  let currentPaperId = 'a';
  let runtimeBytes = new Uint8Array([1]);
  let releaseCreate!: () => void;
  let createStarted!: () => void;
  const createBarrier = new Promise<void>((resolve) => { releaseCreate = resolve; });
  const createStart = new Promise<void>((resolve) => { createStarted = resolve; });
  const savePaper = vi.fn(async () => undefined);
  const workspace = {
    listPapers: async () => [{ id: 'a', name: 'A' }],
    getCurrentPaperId: () => currentPaperId,
    createPaper: vi.fn(async () => {
      createStarted();
      await createBarrier;
      currentPaperId = 'b';
      return { id: 'b', name: 'B' };
    }),
    savePaper,
  } as unknown as PaperWorkspace;
  const imported = vi.fn(async (bytes: Uint8Array) => {
    runtimeBytes = new Uint8Array(bytes);
    return emptyPaperImportResult();
  });
  const autosave = new AutosaveScheduler({ saveCurrentPaper: async () => {}, showError: () => {} });
  let operation!: Promise<void>;
  const hook = renderHook(workspace, {
    exportPaperFile: () => new Uint8Array(runtimeBytes),
    importPaperFile: imported,
  }, autosave, undefined, undefined, 'ready', (nextOperation) => { operation = nextOperation(); });

  await act(async () => { await Promise.resolve(); });
  act(() => hook.result.importPaper({
    name: 'import.n1paper',
    arrayBuffer: async () => new Uint8Array([3]).buffer,
  } as File));
  await act(async () => { await createStart; });

  await expect(hook.currentPaper.saveCurrentPaper()).resolves.toBe('deferred');
  expect(savePaper).not.toHaveBeenCalled();

  releaseCreate();
  await act(async () => { await operation; });
  await expect(hook.currentPaper.saveCurrentPaper()).resolves.toBe('saved');
  expect(savePaper).toHaveBeenCalledWith('b', new Uint8Array([3]));
});

test('does not save while deleting the current Paper before loading its replacement', async () => {
  let currentPaperId = 'a';
  let runtimeBytes = new Uint8Array([1]);
  let releaseDelete!: () => void;
  let deleteStarted!: () => void;
  const deleteBarrier = new Promise<void>((resolve) => { releaseDelete = resolve; });
  const deleteStart = new Promise<void>((resolve) => { deleteStarted = resolve; });
  const savePaper = vi.fn(async () => undefined);
  const workspace = {
    listPapers: async () => [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }],
    getCurrentPaperId: () => currentPaperId,
    deletePaper: vi.fn(async () => {
      deleteStarted();
      await deleteBarrier;
      currentPaperId = 'b';
      return 'b';
    }),
    loadPaper: vi.fn(async () => new Uint8Array([2])),
    savePaper,
  } as unknown as PaperWorkspace;
  const autosave = new AutosaveScheduler({ saveCurrentPaper: async () => {}, showError: () => {} });
  let operation!: Promise<void>;
  const hook = renderHook(workspace, {
    exportPaperFile: () => new Uint8Array(runtimeBytes),
    importPaperFile: async (bytes: Uint8Array) => {
      runtimeBytes = new Uint8Array(bytes);
      return emptyPaperImportResult();
    },
  }, autosave, undefined, undefined, 'ready', (nextOperation) => { operation = nextOperation(); });

  await act(async () => { await Promise.resolve(); });
  act(() => hook.result.deletePaper('a'));
  await act(async () => { await deleteStart; });

  await expect(hook.currentPaper.saveCurrentPaper()).resolves.toBe('deferred');
  expect(savePaper).not.toHaveBeenCalled();

  releaseDelete();
  await act(async () => { await operation; });
  await expect(hook.currentPaper.saveCurrentPaper()).resolves.toBe('saved');
  expect(savePaper).toHaveBeenCalledWith('b', new Uint8Array([2]));
});

test('rebinds the previous Paper after a selection failure so it can be saved again', async () => {
  let runtimeBytes = new Uint8Array([1]);
  const savePaper = vi.fn(async () => undefined);
  const workspace = {
    listPapers: async () => [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }],
    getCurrentPaperId: () => 'a',
    loadPaper: async () => new Uint8Array([2]),
    setCurrentPaper: vi.fn(async () => { throw new Error('selection failed'); }),
    savePaper,
  } as unknown as PaperWorkspace;
  const imported = vi.fn(async (bytes: Uint8Array) => {
    runtimeBytes = new Uint8Array(bytes);
    return emptyPaperImportResult();
  });
  const autosave = new AutosaveScheduler({ saveCurrentPaper: async () => {}, showError: () => {} });
  let operation!: Promise<void>;
  const hook = renderHook(workspace, {
    exportPaperFile: () => new Uint8Array(runtimeBytes),
    importPaperFile: imported,
  }, autosave, undefined, undefined, 'ready', (nextOperation) => { operation = nextOperation(); });

  await act(async () => { await Promise.resolve(); });
  act(() => hook.result.selectPaper('b'));
  await act(async () => { await expect(operation).rejects.toThrow('selection failed'); });

  await expect(hook.currentPaper.saveCurrentPaper()).resolves.toBe('saved');
  expect(savePaper).toHaveBeenCalledWith('a', new Uint8Array([1]));
  expect(imported).toHaveBeenNthCalledWith(2, new Uint8Array([1]));
});

test('notifies App and discards autosave when a deleted Paper replacement cannot load', async () => {
  let currentPaperId: string | null = 'a';
  const savePaper = vi.fn(async () => undefined);
  const workspace = {
    listPapers: async () => [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }],
    getCurrentPaperId: () => currentPaperId,
    deletePaper: vi.fn(async () => {
      currentPaperId = 'b';
      return 'b';
    }),
    loadPaper: vi.fn(async () => { throw new Error('replacement failed'); }),
    savePaper,
  } as unknown as PaperWorkspace;
  const autosave = new AutosaveScheduler({ saveCurrentPaper: async () => {}, showError: () => {} });
  const discardPending = vi.spyOn(autosave, 'discardPending');
  const waitForIdle = vi.spyOn(autosave, 'waitForIdle');
  const onPaperLoadFailed = vi.fn();
  let operation!: Promise<void>;
  const hook = renderHook(workspace, {
    exportPaperFile: () => new Uint8Array([1]),
    importPaperFile: async () => emptyPaperImportResult(),
  }, autosave, undefined, undefined, 'ready', (nextOperation) => { operation = nextOperation(); }, onPaperLoadFailed);

  await act(async () => { await Promise.resolve(); });
  act(() => hook.result.deletePaper('a'));
  await act(async () => { await expect(operation).rejects.toThrow('replacement failed'); });

  expect(onPaperLoadFailed).toHaveBeenCalledOnce();
  expect(discardPending).toHaveBeenCalledOnce();
  expect(waitForIdle).toHaveBeenCalledOnce();
  expect(hook.currentPaper.state).toBe('unbound');
  await expect(hook.currentPaper.saveCurrentPaper()).resolves.toBe('unavailable');
  expect(savePaper).not.toHaveBeenCalled();
});

test('notifies App and discards autosave when clear cannot create its replacement Paper', async () => {
  let currentPaperId: string | null = 'a';
  const workspace = {
    listPapers: async () => [{ id: 'a', name: 'A' }],
    getCurrentPaperId: () => currentPaperId,
    clear: vi.fn(async () => { currentPaperId = null; }),
    createPaper: vi.fn(async () => { throw new Error('replacement creation failed'); }),
  } as unknown as PaperWorkspace;
  const autosave = new AutosaveScheduler({ saveCurrentPaper: async () => {}, showError: () => {} });
  const discardPending = vi.spyOn(autosave, 'discardPending');
  const waitForIdle = vi.spyOn(autosave, 'waitForIdle');
  const onPaperLoadFailed = vi.fn();
  let operation!: Promise<void>;
  const hook = renderHook(workspace, {
    exportPaperFile: () => new Uint8Array([1]),
    importPaperFile: async () => emptyPaperImportResult(),
    newPaper: vi.fn(),
    newLogoPaper: vi.fn(),
  }, autosave, undefined, undefined, 'ready', (nextOperation) => { operation = nextOperation(); }, onPaperLoadFailed);

  await act(async () => { await Promise.resolve(); });
  act(() => hook.result.clearWorkspace());
  await act(async () => { await expect(operation).rejects.toThrow('replacement creation failed'); });

  expect(onPaperLoadFailed).toHaveBeenCalledOnce();
  expect(discardPending).toHaveBeenCalledTimes(2);
  expect(waitForIdle).toHaveBeenCalledTimes(2);
  expect(hook.currentPaper.state).toBe('unbound');
});


test.each(['one', 'two'])('duplicates %s after saving and binds the independent copy', async (sourceId) => {
  let currentId = 'one';
  let runtimeBytes = new Uint8Array([9]);
  const papers = [
    { id: 'one', name: 'One', bytes: new Uint8Array([1]) },
    { id: 'two', name: 'Two', bytes: new Uint8Array([2]) },
  ];
  const barrier = deferred<void>();
  const createStarted = deferred<void>();
  const savePaper = vi.fn(async (id: string, bytes: Uint8Array) => {
    papers.find((entry) => entry.id === id)!.bytes = bytes.slice();
  });
  const workspace = {
    getCurrentPaperId: () => currentId,
    listPapers: async () => papers.map(({ id, name }) => ({ id, name })),
    loadPaper: vi.fn(async (id: string) => papers.find((entry) => entry.id === id)!.bytes.slice()),
    savePaper,
    createPaper: vi.fn(async (bytes: Uint8Array, options: { name: string }) => {
      createStarted.resolve();
      await barrier.promise;
      papers.unshift({ id: 'copy', name: options.name, bytes: bytes.slice() });
      currentId = 'copy';
      return { id: 'copy', name: options.name };
    }),
  } as unknown as PaperWorkspace;
  const loaded = vi.fn();
  const imported = vi.fn(async (bytes: Uint8Array) => {
    runtimeBytes = bytes.slice();
    return emptyPaperImportResult();
  });
  const autosave = new AutosaveScheduler({
    saveCurrentPaper: async () => { await savePaper('one', runtimeBytes); },
    showError: () => {},
  });
  let operation!: Promise<void>;
  const hook = renderHook(workspace, {
    exportPaperFile: () => runtimeBytes.slice(),
    importPaperFile: imported,
  }, autosave, undefined, loaded, 'ready', (next) => { operation = next(); });
  await act(async () => { await Promise.resolve(); });
  autosave.requestAutoSave();
  act(() => hook.result.duplicatePaper(sourceId));
  await act(async () => { await createStarted.promise; });

  expect(papers[0].bytes).toEqual(new Uint8Array([9]));
  const expectedBytes = new Uint8Array([sourceId === 'one' ? 9 : 2]);
  expect(workspace.createPaper).toHaveBeenCalledWith(expectedBytes, {
    // The copy's suffix is a fixed word, not a translation and not a clock reading:
    // the interface language never reaches a generated name.
    name: `${sourceId === 'one' ? 'One' : 'Two'} copy`,
  });
  expect(savePaper.mock.invocationCallOrder[0]).toBeLessThan(
    vi.mocked(workspace.loadPaper).mock.invocationCallOrder[0],
  );
  await expect(hook.currentPaper.saveCurrentPaper()).resolves.toBe('deferred');
  expect(savePaper).toHaveBeenCalledOnce();

  await act(async () => { barrier.resolve(); await operation; });
  expect(hook.result.currentPaperId).toBe('copy');
  expect(currentId).toBe('copy');
  expect(hook.result.papers[0].id).toBe('copy');
  expect(runtimeBytes).toEqual(expectedBytes);
  expect(loaded).toHaveBeenCalledWith(emptyPaperImportResult());
  runtimeBytes[0] = 7;
  await hook.currentPaper.saveCurrentPaper();
  expect(papers.find((entry) => entry.id === sourceId)!.bytes).toEqual(expectedBytes);
  expect(papers[0].bytes).toEqual(new Uint8Array([7]));
});

test.each(['save', 'load', 'import', 'create', 'rollback'])('duplicate handles %s failure without binding a copy', async (failure) => {
  let runtimeBytes = new Uint8Array([9]);
  let animationTime = 123;
  const workspace = {
    getCurrentPaperId: () => 'one',
    listPapers: async () => [{ id: 'one', name: 'One' }, { id: 'two', name: 'Two' }],
    loadPaper: vi.fn(async () => {
      if (failure === 'load') throw new Error('load failed');
      return new Uint8Array([2]);
    }),
    createPaper: vi.fn(async () => { throw new Error('create failed'); }),
  } as unknown as PaperWorkspace;
  const imported = vi.fn(async (bytes: Uint8Array) => {
    runtimeBytes = bytes.slice();
    animationTime = 0;
    if (failure === 'import' && bytes[0] === 2) throw new Error('import failed');
    if (failure === 'rollback' && bytes[0] === 9) throw new Error('rollback failed');
    return emptyPaperImportResult();
  });
  const autosave = new AutosaveScheduler({
    saveCurrentPaper: async () => { throw new Error('save failed'); },
    showError: () => {},
  });
  const loadFailed = vi.fn();
  const loaded = vi.fn();
  let operation!: Promise<void>;
  const hook = renderHook(workspace, {
    exportPaperFile: () => runtimeBytes.slice(),
    importPaperFile: imported,
    animation: { getTime: () => animationTime, setTime: (time) => { animationTime = time; } },
  }, autosave, undefined, loaded, 'ready', (next) => { operation = next(); }, loadFailed);
  await act(async () => { await Promise.resolve(); });
  if (failure === 'save') autosave.requestAutoSave();
  act(() => hook.result.duplicatePaper('two'));
  await act(async () => {
    await expect(operation).rejects.toThrow(`${failure === 'rollback' ? 'create' : failure} failed`);
  });
  expect(hook.result.currentPaperId).toBe(failure === 'rollback' ? null : 'one');
  expect(loaded).not.toHaveBeenCalled();
  if (failure === 'rollback') {
    expect(loadFailed).toHaveBeenCalledOnce();
    expect(hook.currentPaper.state).toBe('unbound');
  } else {
    expect(runtimeBytes).toEqual(new Uint8Array([9]));
    expect(animationTime).toBe(123);
    expect(loadFailed).not.toHaveBeenCalled();
  }
  if (failure === 'save' || failure === 'load' || failure === 'import') {
    expect(workspace.createPaper).not.toHaveBeenCalled();
  }
});
