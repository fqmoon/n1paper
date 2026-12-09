// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { memo } from 'react';
import type { PaperImportResult } from 'n1paper';

import type { AutosaveScheduler } from '@/autosave-scheduler';
import { PaperListPanel } from '@/paper-list-panel/paper-list-panel';
import type { CurrentPaperSession } from '@/paper-workspace/current-paper-session';
import type { PaperWorkspace } from '@/paper-workspace/paper-workspace';
import { usePaperWorkspace, type PaperLoadState } from '@/paper-workspace/use-paper-workspace';
import { Sidebar } from '@/sidebar/sidebar';

interface EditablePaper {
  readonly animation: { getTime(): number; setTime(timeUs: number): void };
  exportPaperFile(): Uint8Array;
  importPaperFile(bytes: Uint8Array): Promise<PaperImportResult>;
  /** May resolve asynchronously after installing a fresh Paper background. */
  newPaper(): void | Promise<void>;
  /** A fresh Paper that already carries the Logo strokes as ordinary strokes. */
  newLogoPaper(): void | Promise<void>;
}

/**
 * Business boundary of the Workspace sidebar. It owns the Paper Workspace
 * hook and Paper list, while the layout shell stays in `Sidebar`.
 */
export interface WorkspaceAreaProps {
  autosave: AutosaveScheduler;
  canvas: HTMLCanvasElement;
  currentPaper: CurrentPaperSession;
  onPaperLoadFailed?(): void;
  onOpenReleaseNotes(origin?: HTMLElement | null): void;
  onOpenSettings(origin?: HTMLElement | null): void;
  onOpenInputGuide(origin?: HTMLElement | null): void;
  documentTarget?: Document;
  onPaperLoaded?(result?: PaperImportResult): void;
  onWorkspaceOperation(operation: () => Promise<void>): void | Promise<void>;
  paper: EditablePaper;
  paperLoadState?: PaperLoadState;
  triggerRoot: HTMLElement;
  workspace: PaperWorkspace;
}

function WorkspaceAreaImpl({
  autosave,
  canvas,
  currentPaper,
  onPaperLoadFailed,
  onOpenReleaseNotes,
  onOpenSettings,
  onOpenInputGuide,
  documentTarget,
  onPaperLoaded,
  onWorkspaceOperation,
  paper,
  paperLoadState = 'ready',
  triggerRoot,
  workspace,
}: WorkspaceAreaProps) {
  const paperWorkspace = usePaperWorkspace({
    autosave,
    currentPaper,
    onPaperLoaded,
    onPaperLoadFailed,
    onWorkspaceOperation,
    paper,
    paperLoadState,
    workspace,
  });

  return (
    <Sidebar
      canvas={canvas}
      documentTarget={documentTarget}
      onOpenReleaseNotes={onOpenReleaseNotes}
      onOpenSettings={onOpenSettings}
      onOpenInputGuide={onOpenInputGuide}
      triggerRoot={triggerRoot}
    >
      <div className="paper-list-panel">
        <PaperListPanel
          actionsDisabled={paperLoadState !== 'ready'}
          navigationDisabled={paperLoadState === 'loading'}
          papers={paperWorkspace.papers}
          currentPaperId={paperWorkspace.currentPaperId}
          onSelect={paperWorkspace.selectPaper}
          onCreate={paperWorkspace.createPaper}
          onCreateLogoPaper={paperWorkspace.createLogoPaper}
          onImport={paperWorkspace.importPaper}
          onClearWorkspace={paperWorkspace.clearWorkspace}
          onRename={paperWorkspace.renamePaper}
          onDuplicate={paperWorkspace.duplicatePaper}
          onMoveToTop={paperWorkspace.movePaperToTop}
          onExport={paperWorkspace.exportPaper}
          onExportWorkspace={paperWorkspace.exportWorkspace}
          onDelete={paperWorkspace.deletePaper}
        />
      </div>
    </Sidebar>
  );
}

/** Region entry point; the shallow comparison isolates the Sidebar shell. */
export const WorkspaceArea = memo(WorkspaceAreaImpl);
