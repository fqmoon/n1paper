// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

export interface PaperDebugWorkspace {
  getCurrentPaperId(): string | null;
  savePaper(id: string, bytes: Uint8Array): Promise<unknown>;
}

export interface PaperDebugAutosave {
  discardPending(): void;
  waitForIdle(): Promise<void>;
}

export interface PaperDebugWindow extends Pick<Window, '__N1PAPER_DEBUG__'> {}

export interface PaperDebugApi {
  corruptPaper(id?: string): Promise<void>;
}

declare global {
  interface Window {
    __N1PAPER_DEBUG__?: PaperDebugApi;
  }
}

/** Install a development-only helper that replaces a Paper with invalid bytes. */
export function installPaperDebugApi({
  enabled,
  windowTarget,
  workspace,
  autosave,
  endActiveStroke,
}: {
  enabled: boolean;
  windowTarget: PaperDebugWindow;
  workspace: PaperDebugWorkspace;
  autosave: PaperDebugAutosave;
  endActiveStroke: () => void;
}): () => void {
  if (!enabled) return () => {};

  const previousApi = windowTarget.__N1PAPER_DEBUG__;
  const api: PaperDebugApi = {
    async corruptPaper(id = workspace.getCurrentPaperId() ?? '') {
      endActiveStroke();
      autosave.discardPending();
      await autosave.waitForIdle();
      const paperId = id || workspace.getCurrentPaperId();
      if (!paperId) throw new Error('No current Paper is available to corrupt');
      await workspace.savePaper(paperId, new Uint8Array([0]));
    },
  };
  windowTarget.__N1PAPER_DEBUG__ = api;

  return () => {
    if (windowTarget.__N1PAPER_DEBUG__ === api) {
      windowTarget.__N1PAPER_DEBUG__ = previousApi;
    }
  };
}
