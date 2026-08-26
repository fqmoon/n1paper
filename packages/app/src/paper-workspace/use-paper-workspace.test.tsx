// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';

import { AutosaveScheduler } from '@/autosave-scheduler';
import type { PaperWorkspace } from './paper-workspace';
import { usePaperWorkspace } from './use-paper-workspace';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let reactRoot: Root | undefined;

function renderHook(workspace: PaperWorkspace, paper: {
  exportPaperFile(): Uint8Array;
  importPaperFile(bytes: Uint8Array): void;
}, autosave: AutosaveScheduler, blankPaperBytes: Uint8Array) {
  let result: ReturnType<typeof usePaperWorkspace> | undefined;
  const root = document.createElement('div');
  document.body.append(root);
  function Hook() {
    result = usePaperWorkspace({
      workspace,
      paper,
      autosave,
      blankPaperBytes,
      onWorkspaceOperation: (operation) => { void operation().catch(() => {}); },
    });
    return null;
  }
  act(() => {
    reactRoot = createRoot(root);
    reactRoot.render(<Hook />);
  });
  return {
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
  const imported = vi.fn();
  const hook = renderHook(workspace, {
    exportPaperFile: () => new Uint8Array([9]),
    importPaperFile: imported,
  }, autosave, new Uint8Array([0]));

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

test('restores the previous canvas when selecting or creating a Paper fails', async () => {
  let currentPaperId = 'one';
  const workspace = {
    listPapers: async () => [{ id: 'one', name: 'One' }, { id: 'two', name: 'Two' }],
    getCurrentPaperId: () => currentPaperId,
    loadPaper: async () => new Uint8Array([2]),
    setCurrentPaper: async () => { throw new Error('selection failed'); },
    createPaper: async () => { throw new Error('creation failed'); },
  } as unknown as PaperWorkspace;
  const autosave = new AutosaveScheduler({ saveCurrentPaper: async () => {}, showError: () => {} });
  const imported = vi.fn();
  const hook = renderHook(workspace, {
    exportPaperFile: () => new Uint8Array([9]),
    importPaperFile: imported,
  }, autosave, new Uint8Array([0]));

  await act(async () => { await Promise.resolve(); });
  act(() => hook.result.selectPaper('two'));
  await act(async () => { await Promise.resolve(); });
  expect(imported).toHaveBeenLastCalledWith(new Uint8Array([9]));
  expect(currentPaperId).toBe('one');

  act(() => hook.result.createPaper());
  await act(async () => { await Promise.resolve(); });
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
    importPaperFile: () => {},
  }, autosave, new Uint8Array());

  await act(async () => { await Promise.resolve(); });
  act(() => hook.result.movePaperToTop('two'));
  await act(async () => { await Promise.resolve(); });

  expect(movePaperToTop).toHaveBeenCalledWith('two');
  expect(hook.result.papers.map((paper) => paper.id)).toEqual(['two', 'one']);
  expect(flush).not.toHaveBeenCalled();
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
  const imported = vi.fn();
  const createObjectUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:paper');
  let clickedAnchor: HTMLAnchorElement | undefined;
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () {
    clickedAnchor = this;
  });
  const hook = renderHook(workspace, {
    exportPaperFile: () => new Uint8Array([9]),
    importPaperFile: imported,
  }, autosave, new Uint8Array([0]));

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
