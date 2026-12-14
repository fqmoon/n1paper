// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { useEffect, useState } from 'react';
import type { PaperImportResult } from 'n1paper';

import type { AutosaveScheduler } from '@/autosave-scheduler';
import { createWorkspaceArchive, makeWorkspaceFilename } from '@/archive/workspace-archive';
import { downloadBlob, downloadBytes } from '@/file/download';
import { makeImportedPaperName, makePaperFilename, readFileBytes } from '@/file/paper-file';
import type { PaperListEntry } from './contracts';
import { dumpWorkspace } from '@/storage/browser-storage';
import type { CurrentPaperSession } from './current-paper-session';
import type { PaperWorkspace } from './paper-workspace';

interface EditablePaper {
  readonly animation: { getTime(): number; setTime(timeUs: number): void };
  exportPaperFile(): Uint8Array;
  importPaperFile(bytes: Uint8Array): Promise<PaperImportResult>;
  /** May resolve asynchronously after installing a fresh Paper background. */
  newPaper(): void | Promise<void>;
  /** A fresh Paper that already carries the Logo strokes as ordinary strokes. */
  newLogoPaper(): void | Promise<void>;
}

export type PaperLoadState = 'loading' | 'ready' | 'failed';

interface UsePaperWorkspaceOptions {
  archiveWorkspace?: () => Promise<Blob>;
  autosave: AutosaveScheduler;
  currentPaper: CurrentPaperSession;
  onPaperLoaded?(result?: PaperImportResult): void;
  onPaperLoadFailed?(): void;
  onWorkspaceOperation(operation: () => Promise<void>): void | Promise<void>;
  paper: EditablePaper;
  paperLoadState?: PaperLoadState;
  workspace: PaperWorkspace;
}

type PaperSnapshot = {
  id: string;
  bytes: Uint8Array;
  animationTimeUs: number;
};

async function createWorkspaceArchiveFromStorage(): Promise<Blob> {
  return createWorkspaceArchive(await dumpWorkspace());
}

export function usePaperWorkspace({
  archiveWorkspace = createWorkspaceArchiveFromStorage,
  autosave,
  currentPaper,
  onPaperLoaded,
  onPaperLoadFailed,
  onWorkspaceOperation,
  paper,
  paperLoadState = 'ready',
  workspace,
}: UsePaperWorkspaceOptions) {
  const [papers, setPapers] = useState<PaperListEntry[]>([]);
  // This is only a React view projection. CurrentPaperSession owns the
  // binding and publishes changes when a runtime transition starts or ends.
  const [currentPaperId, setCurrentPaperId] = useState<string | null>(currentPaper.currentPaperId);

  const refreshPaperList = async () => {
    setPapers(await workspace.listPapers());
    setCurrentPaperId(currentPaper.currentPaperId);
  };

  useEffect(() => currentPaper.subscribe(() => {
    setCurrentPaperId(currentPaper.currentPaperId);
  }), [currentPaper]);

  const snapshotCurrentPaper = (): PaperSnapshot | null => {
    const id = currentPaper.currentPaperId;
    if (paperLoadState !== 'ready' || id === null) return null;
    return { id, bytes: paper.exportPaperFile(), animationTimeUs: paper.animation.getTime() };
  };

  const markCurrentPaperUnavailable = async () => {
    currentPaper.unbind();
    autosave.discardPending();
    onPaperLoadFailed?.();
    await autosave.waitForIdle();
  };

  const restorePreviousPaper = async (snapshot: PaperSnapshot | null, runtimeChanged: boolean) => {
    if (!snapshot) {
      await markCurrentPaperUnavailable();
      return;
    }
    if (runtimeChanged) {
      try {
        await paper.importPaperFile(snapshot.bytes);
        paper.animation.setTime(snapshot.animationTimeUs);
      } catch (rollbackError) {
        await markCurrentPaperUnavailable();
        console.error('Failed to restore previous Paper', rollbackError);
        return;
      }
    }
    currentPaper.bind(snapshot.id);
  };

  const selectPaper = (id: string) => {
    if (paperLoadState === 'loading') return;
    onWorkspaceOperation(async () => {
      if (id === currentPaper.currentPaperId) return;
      if (paperLoadState === 'ready') await autosave.flush();

      const previous = snapshotCurrentPaper();
      currentPaper.beginTransition();
      let runtimeChanged = false;
      let importResult: PaperImportResult = { shaderVersionWarnings: [], shaderParameterWarnings: [] };
      try {
        const bytes = await workspace.loadPaper(id);
        importResult = await paper.importPaperFile(bytes);
        runtimeChanged = true;
        await workspace.setCurrentPaper(id);
        currentPaper.bind(id);
      } catch (caught) {
        await restorePreviousPaper(previous, runtimeChanged);
        throw caught;
      }
      onPaperLoaded?.(importResult);
      await refreshPaperList();
    });
  };

  const createNewPaper = async (
    previous: PaperSnapshot | null,
    restorePreviousOnFailure = true,
    fresh: 'blank' | 'logo' = 'blank',
  ) => {
    currentPaper.beginTransition();
    let runtimeChanged = false;
    try {
      // A described new Paper compiles its Layers and swaps them before the
      // promise settles, so a rejection leaves the runtime untouched; export
      // must wait for that point to persist what was actually adopted.
      if (fresh === 'logo') await paper.newLogoPaper();
      else await paper.newPaper();
      runtimeChanged = true;
      const metadata = await workspace.createPaper(paper.exportPaperFile());
      currentPaper.bind(metadata.id);
      onPaperLoaded?.();
    } catch (caught) {
      if (restorePreviousOnFailure) await restorePreviousPaper(previous, runtimeChanged);
      else currentPaper.unbind();
      throw caught;
    }
  };

  const createPaper = () => {
    if (paperLoadState === 'loading') return;
    onWorkspaceOperation(async () => {
      if (paperLoadState === 'ready') await autosave.flush();
      const previous = snapshotCurrentPaper();
      await createNewPaper(previous);
      await refreshPaperList();
    });
  };

  const createLogoPaper = () => {
    if (paperLoadState === 'loading') return;
    onWorkspaceOperation(async () => {
      if (paperLoadState === 'ready') await autosave.flush();
      const previous = snapshotCurrentPaper();
      await createNewPaper(previous, true, 'logo');
      await refreshPaperList();
    });
  };

  const importPaper = (file: File) => {
    if (paperLoadState !== 'ready') return;
    onWorkspaceOperation(async () => {
      const bytes = await readFileBytes(file);
      await autosave.flush();
      const previous = snapshotCurrentPaper();
      currentPaper.beginTransition();
      let runtimeChanged = false;
      let importResult: PaperImportResult = { shaderVersionWarnings: [], shaderParameterWarnings: [] };

      // SDK import validates the file before its bytes are persisted to the Workspace.
      try {
        runtimeChanged = true;
        importResult = await paper.importPaperFile(bytes);
        const metadata = await workspace.createPaper(bytes.slice(), { name: makeImportedPaperName(file.name) });
        currentPaper.bind(metadata.id);
      } catch (caught) {
        await restorePreviousPaper(previous, runtimeChanged);
        throw caught;
      }
      onPaperLoaded?.(importResult);
      await refreshPaperList();
    });
  };

  const duplicatePaper = (id: string) => {
    if (paperLoadState !== 'ready') return;
    onWorkspaceOperation(async () => {
      await autosave.flush();
      const source = (await workspace.listPapers()).find((entry) => entry.id === id);
      if (!source) throw new Error(`Paper not found: ${id}`);
      const bytes = await workspace.loadPaper(id);
      const previous = snapshotCurrentPaper();
      currentPaper.beginTransition();
      let runtimeChanged = false;
      let importResult: PaperImportResult = { shaderVersionWarnings: [], shaderParameterWarnings: [] };
      try {
        runtimeChanged = true;
        importResult = await paper.importPaperFile(bytes);
        const metadata = await workspace.createPaper(bytes.slice(), { name: `${source.name} copy` });
        currentPaper.bind(metadata.id);
      } catch (caught) {
        await restorePreviousPaper(previous, runtimeChanged);
        throw caught;
      }
      onPaperLoaded?.(importResult);
      await refreshPaperList();
    });
  };

  const renamePaper = (id: string, name: string) => {
    if (paperLoadState !== 'ready') return;
    onWorkspaceOperation(async () => {
      await autosave.flush();
      await workspace.renamePaper(id, name);
      await refreshPaperList();
    });
  };

  const movePaperToTop = (id: string) => {
    if (paperLoadState !== 'ready') return;
    onWorkspaceOperation(async () => {
      await workspace.movePaperToTop(id);
      await refreshPaperList();
    });
  };

  const exportPaper = (id: string, name: string) => {
    if (paperLoadState !== 'ready') return;
    onWorkspaceOperation(async () => {
      await autosave.flush();
      downloadBytes(await workspace.loadPaper(id), makePaperFilename(name));
    });
  };

  const exportWorkspace = () => {
    if (paperLoadState !== 'ready') return Promise.resolve();
    return Promise.resolve(onWorkspaceOperation(async () => {
      await autosave.flush();
      const archive = await archiveWorkspace();
      downloadBlob(archive, makeWorkspaceFilename());
    }));
  };

  const deletePaper = (id: string) => {
    if (paperLoadState !== 'ready') return;
    onWorkspaceOperation(async () => {
      await autosave.flush();
      const deletingCurrentPaper = id === currentPaper.currentPaperId;
      if (!deletingCurrentPaper) {
        await workspace.deletePaper(id);
        await refreshPaperList();
        return;
      }

      const previous = snapshotCurrentPaper();
      currentPaper.beginTransition();
      let workspaceChanged = false;
      try {
        const nextPaperId = await workspace.deletePaper(id);
        workspaceChanged = true;
        if (nextPaperId === null) {
          // An empty Workspace opens on the Logo Paper, not on a blank one.
          await createNewPaper(previous, false, 'logo');
        } else {
          const importResult = await paper.importPaperFile(await workspace.loadPaper(nextPaperId));
          currentPaper.bind(nextPaperId);
          onPaperLoaded?.(importResult);
        }
      } catch (caught) {
        if (workspaceChanged) {
          // The deleted Paper cannot be restored through this operation. If
          // the replacement fails, make the App enter its recovery state.
          await markCurrentPaperUnavailable();
        } else {
          await restorePreviousPaper(previous, false);
        }
        throw caught;
      }
      await refreshPaperList();
    });
  };

  const clearWorkspace = () => {
    if (paperLoadState !== 'ready') return;
    onWorkspaceOperation(async () => {
      autosave.discardPending();
      await autosave.waitForIdle();
      const previous = snapshotCurrentPaper();
      currentPaper.beginTransition();
      let workspaceChanged = false;
      try {
        await workspace.clear();
        workspaceChanged = true;
        // Clearing leaves the Workspace empty, which is the same state a first
        // launch starts from: it opens on the Logo Paper, not on a blank one.
        await createNewPaper(previous, false, 'logo');
      } catch (caught) {
        if (workspaceChanged) {
          // clear() has removed the previous persisted identity, so even a
          // successful runtime rollback would not make it safe to save.
          await markCurrentPaperUnavailable();
        } else {
          await restorePreviousPaper(previous, false);
        }
        throw caught;
      }
      await refreshPaperList();
    });
  };

  useEffect(() => {
    void refreshPaperList();
  }, [workspace]);

  return {
    papers,
    currentPaperId,
    selectPaper,
    createPaper,
    createLogoPaper,
    importPaper,
    duplicatePaper,
    renamePaper,
    movePaperToTop,
    exportPaper,
    exportWorkspace,
    deletePaper,
    clearWorkspace,
  };
}
