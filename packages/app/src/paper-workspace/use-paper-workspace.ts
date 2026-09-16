// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { useEffect, useState } from 'react';

import type { AutosaveScheduler } from '@/autosave-scheduler';
import { createWorkspaceArchive, makeWorkspaceFilename } from '@/archive/workspace-archive';
import { downloadBlob, downloadBytes } from '@/file/download';
import { makeImportedPaperName, makePaperFilename, readFileBytes } from '@/file/paper-file';
import type { PaperListEntry } from '@/paper-list-panel/paper-list-panel';
import { dumpWorkspace } from '@/storage/browser-storage';
import type { PaperWorkspace } from './paper-workspace';

interface EditablePaper {
  exportPaperFile(): Uint8Array;
  importPaperFile(bytes: Uint8Array): Promise<void>;
  newPaper(): void;
}

export type PaperLoadState = 'loading' | 'ready' | 'failed';

interface UsePaperWorkspaceOptions {
  archiveWorkspace?: () => Promise<Blob>;
  autosave: AutosaveScheduler;
  onPaperLoaded?(): void;
  onWorkspaceOperation(operation: () => Promise<void>): void | Promise<void>;
  paper: EditablePaper;
  paperLoadState?: PaperLoadState;
  workspace: PaperWorkspace;
}

async function createWorkspaceArchiveFromStorage(): Promise<Blob> {
  return createWorkspaceArchive(await dumpWorkspace());
}

export function usePaperWorkspace({
  archiveWorkspace = createWorkspaceArchiveFromStorage,
  autosave,
  onPaperLoaded,
  onWorkspaceOperation,
  paper,
  paperLoadState = 'ready',
  workspace,
}: UsePaperWorkspaceOptions) {
  const [papers, setPapers] = useState<PaperListEntry[]>([]);
  const [currentPaperId, setCurrentPaperId] = useState<string | null>(null);

  const refreshPaperList = async () => {
    setPapers(await workspace.listPapers());
    setCurrentPaperId(workspace.getCurrentPaperId());
  };

  const selectPaper = (id: string) => {
    if (paperLoadState === 'loading') return;
    onWorkspaceOperation(async () => {
      if (id === workspace.getCurrentPaperId()) return;
      if (paperLoadState === 'ready') await autosave.flush();

      const previousBytes = paperLoadState === 'ready' ? paper.exportPaperFile() : null;
      await paper.importPaperFile(await workspace.loadPaper(id));
      try {
        await workspace.setCurrentPaper(id);
      } catch (caught) {
        if (previousBytes) await paper.importPaperFile(previousBytes);
        throw caught;
      }
      onPaperLoaded?.();
      await refreshPaperList();
    });
  };

  const createNewPaper = async (previousBytes?: Uint8Array) => {
    let paperReplaced = false;
    try {
      paper.newPaper();
      paperReplaced = true;
      await workspace.createPaper(paper.exportPaperFile());
      onPaperLoaded?.();
    } catch (caught) {
      if (paperReplaced && previousBytes) {
        try {
          await paper.importPaperFile(previousBytes);
        } catch (rollbackError) {
          console.error('Failed to restore previous Paper', rollbackError);
        }
      }
      throw caught;
    }
  };

  const createPaper = () => {
    if (paperLoadState === 'loading') return;
    onWorkspaceOperation(async () => {
      let previousBytes: Uint8Array | undefined;
      if (paperLoadState === 'ready') {
        await autosave.flush();
        previousBytes = paper.exportPaperFile();
      }
      await createNewPaper(previousBytes);
      await refreshPaperList();
    });
  };

  const importPaper = (file: File) => {
    if (paperLoadState !== 'ready') return;
    onWorkspaceOperation(async () => {
      const bytes = await readFileBytes(file);
      await autosave.flush();
      const previousBytes = paper.exportPaperFile();

      // SDK import validates the file before its bytes are persisted to the Workspace.
      try {
        await paper.importPaperFile(bytes);
        await workspace.createPaper(bytes.slice(), { name: makeImportedPaperName(file.name) });
      } catch (caught) {
        await paper.importPaperFile(previousBytes);
        throw caught;
      }
      onPaperLoaded?.();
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
      const deletingCurrentPaper = id === workspace.getCurrentPaperId();
      const previousBytes = deletingCurrentPaper ? paper.exportPaperFile() : null;
      const nextPaperId = await workspace.deletePaper(id);
      if (deletingCurrentPaper) {
        if (nextPaperId === null) await createNewPaper(previousBytes!);
        else {
          await paper.importPaperFile(await workspace.loadPaper(nextPaperId));
          onPaperLoaded?.();
        }
      }
      await refreshPaperList();
    });
  };

  const clearWorkspace = () => {
    if (paperLoadState !== 'ready') return;
    onWorkspaceOperation(async () => {
      autosave.discardPending();
      await autosave.waitForIdle();
      const previousBytes = paper.exportPaperFile();
      await workspace.clear();
      await createNewPaper(previousBytes);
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
    importPaper,
    renamePaper,
    movePaperToTop,
    exportPaper,
    exportWorkspace,
    deletePaper,
    clearWorkspace,
  };
}
