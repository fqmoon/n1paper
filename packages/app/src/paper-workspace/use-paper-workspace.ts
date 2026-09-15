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

interface UsePaperWorkspaceOptions {
  archiveWorkspace?: () => Promise<Blob>;
  autosave: AutosaveScheduler;
  onPaperLoaded?(): void;
  onWorkspaceOperation(operation: () => Promise<void>): void | Promise<void>;
  paper: EditablePaper;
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
  workspace,
}: UsePaperWorkspaceOptions) {
  const [papers, setPapers] = useState<PaperListEntry[]>([]);
  const [currentPaperId, setCurrentPaperId] = useState<string | null>(null);

  const refreshPaperList = async () => {
    setPapers(await workspace.listPapers());
    setCurrentPaperId(workspace.getCurrentPaperId());
  };

  const selectPaper = (id: string) => {
    onWorkspaceOperation(async () => {
      if (id === workspace.getCurrentPaperId()) return;
      await autosave.flush();
      const previousBytes = paper.exportPaperFile();
      await paper.importPaperFile(await workspace.loadPaper(id));
      try {
        await workspace.setCurrentPaper(id);
      } catch (caught) {
        await paper.importPaperFile(previousBytes);
        throw caught;
      }
      onPaperLoaded?.();
      await refreshPaperList();
    });
  };

  const createNewPaper = async (previousBytes = paper.exportPaperFile()) => {
    let paperReplaced = false;
    try {
      paper.newPaper();
      paperReplaced = true;
      await workspace.createPaper(paper.exportPaperFile());
      onPaperLoaded?.();
    } catch (caught) {
      if (paperReplaced) {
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
    onWorkspaceOperation(async () => {
      await autosave.flush();
      await createNewPaper();
      await refreshPaperList();
    });
  };

  const importPaper = (file: File) => {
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
    onWorkspaceOperation(async () => {
      await autosave.flush();
      await workspace.renamePaper(id, name);
      await refreshPaperList();
    });
  };

  const movePaperToTop = (id: string) => {
    onWorkspaceOperation(async () => {
      await workspace.movePaperToTop(id);
      await refreshPaperList();
    });
  };

  const exportPaper = (id: string, name: string) => {
    onWorkspaceOperation(async () => {
      await autosave.flush();
      downloadBytes(await workspace.loadPaper(id), makePaperFilename(name));
    });
  };

  const exportWorkspace = () => Promise.resolve(onWorkspaceOperation(async () => {
    await autosave.flush();
    const archive = await archiveWorkspace();
    downloadBlob(archive, makeWorkspaceFilename());
  }));

  const deletePaper = (id: string) => {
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
