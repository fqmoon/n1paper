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
}

interface UsePaperWorkspaceOptions {
  archiveWorkspace?: () => Promise<Blob>;
  autosave: AutosaveScheduler;
  blankPaperBytes: Uint8Array;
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
  blankPaperBytes,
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
      await refreshPaperList();
    });
  };

  const createPaper = () => {
    onWorkspaceOperation(async () => {
      await autosave.flush();
      const previousBytes = paper.exportPaperFile();
      await paper.importPaperFile(blankPaperBytes);
      try {
        await workspace.createPaper(blankPaperBytes.slice());
      } catch (caught) {
        await paper.importPaperFile(previousBytes);
        throw caught;
      }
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
      const nextPaperId = await workspace.deletePaper(id);
      if (deletingCurrentPaper) {
        if (nextPaperId === null) {
          await workspace.createPaper(blankPaperBytes.slice());
          await paper.importPaperFile(blankPaperBytes);
        } else await paper.importPaperFile(await workspace.loadPaper(nextPaperId));
      }
      await refreshPaperList();
    });
  };

  const clearWorkspace = () => {
    onWorkspaceOperation(async () => {
      autosave.discardPending();
      await autosave.waitForIdle();
      await workspace.clear();
      await paper.importPaperFile(blankPaperBytes);
      await workspace.createPaper(blankPaperBytes.slice());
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
