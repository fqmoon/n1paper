// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { createPortal } from 'react-dom';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';

import type { AutosaveScheduler } from '@/autosave-scheduler';
import {
  PaperListPanel,
  type PaperListEntry,
} from '@/paper-list-panel/paper-list-panel';
import type { PaperWorkspace } from '@/paper-workspace';

export const NARROW_MEDIA_QUERY = '(max-width: 899px)';
export const SIDEBAR_STATE_STORAGE_KEY = 'n1paper.app.sidebar-open';

type SidebarMode = 'narrow' | 'wide';
type FocusTarget = 'close' | 'toggle' | null;
type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;
interface MediaQueryListLike {
  matches: boolean;
  addEventListener(type: 'change', listener: (event: MediaQueryListEvent) => void): void;
  removeEventListener(type: 'change', listener: (event: MediaQueryListEvent) => void): void;
}

interface EditablePaper {
  exportPaperFile(): Uint8Array;
  importPaperFile(bytes: Uint8Array): void;
}

export interface SidebarProps {
  autosave: AutosaveScheduler;
  blankPaperBytes: Uint8Array;
  canvas: HTMLCanvasElement;
  documentTarget?: Document;
  layoutRoot: HTMLElement;
  mediaQueryList?: MediaQueryListLike;
  onWorkspaceOperation(operation: () => Promise<void>): void;
  paper: EditablePaper;
  storage?: StorageLike | null;
  triggerRoot: HTMLElement;
  workspace: PaperWorkspace;
}

function getLocalStorage(windowTarget: Window): StorageLike | null {
  try {
    return windowTarget.localStorage;
  } catch {
    return null;
  }
}

function readStoredWideOpen(storage: StorageLike | null) {
  if (!storage) return true;
  try {
    const value = storage.getItem(SIDEBAR_STATE_STORAGE_KEY);
    if (value === 'false') return false;
  } catch {
    // Storage failures must not prevent the sidebar from opening.
  }
  return true;
}

export function Sidebar({
  autosave,
  blankPaperBytes,
  canvas,
  documentTarget = document,
  layoutRoot,
  mediaQueryList = window.matchMedia(NARROW_MEDIA_QUERY),
  onWorkspaceOperation,
  paper,
  storage = getLocalStorage(window),
  triggerRoot,
  workspace,
}: SidebarProps) {
  const [papers, setPapers] = useState<PaperListEntry[]>([]);
  const [currentPaperId, setCurrentPaperId] = useState<string | null>(null);
  const [mode, setMode] = useState<SidebarMode>(mediaQueryList.matches ? 'narrow' : 'wide');
  const [wideOpen, setWideOpen] = useState(() => readStoredWideOpen(storage));
  const [narrowOpen, setNarrowOpen] = useState(false);
  const [transitionDisabled, setTransitionDisabled] = useState(false);
  const [focusTarget, setFocusTarget] = useState<FocusTarget>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLElement>(null);
  const toggleButton = useRef<HTMLButtonElement>(null);
  const isOpen = mode === 'wide' ? wideOpen : narrowOpen;

  const refreshPaperList = async () => {
    setPapers(await workspace.listPapers());
    setCurrentPaperId(workspace.getCurrentPaperId());
  };

  const selectPaper = (id: string) => {
    onWorkspaceOperation(async () => {
      if (id === workspace.getCurrentPaperId()) return;
      await autosave.flush();
      const previousBytes = paper.exportPaperFile();
      paper.importPaperFile(await workspace.loadPaper(id));
      try {
        await workspace.setCurrentPaper(id);
      } catch (caught) {
        paper.importPaperFile(previousBytes);
        throw caught;
      }
      await refreshPaperList();
    });
  };

  const createPaper = () => {
    onWorkspaceOperation(async () => {
      await autosave.flush();
      const previousBytes = paper.exportPaperFile();
      paper.importPaperFile(blankPaperBytes);
      try {
        await workspace.createPaper(blankPaperBytes.slice());
      } catch (caught) {
        paper.importPaperFile(previousBytes);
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

  const deletePaper = (id: string) => {
    onWorkspaceOperation(async () => {
      await autosave.flush();
      const deletingCurrentPaper = id === workspace.getCurrentPaperId();
      const nextPaperId = await workspace.deletePaper(id);
      if (deletingCurrentPaper) {
        if (nextPaperId === null) {
          await workspace.createPaper(blankPaperBytes.slice());
          paper.importPaperFile(blankPaperBytes);
        } else paper.importPaperFile(await workspace.loadPaper(nextPaperId));
      }
      await refreshPaperList();
    });
  };

  useEffect(() => {
    void refreshPaperList();
  }, [workspace]);

  const setOpen = (open: boolean) => {
    if (mode === 'wide') {
      if (wideOpen === open) return;
      setWideOpen(open);
      try {
        storage?.setItem(SIDEBAR_STATE_STORAGE_KEY, String(open));
      } catch {
        // Storage failures must not prevent the sidebar from changing state.
      }
      return;
    }
    if (narrowOpen !== open) setNarrowOpen(open);
  };

  const toggle = () => {
    const nextOpen = !isOpen;
    setOpen(nextOpen);
    setFocusTarget(nextOpen ? 'close' : 'toggle');
  };

  const close = () => {
    if (!isOpen) return;
    setOpen(false);
    setFocusTarget('toggle');
  };

  useEffect(() => {
    const onMediaChange = (event: MediaQueryListEvent) => {
      const nextMode: SidebarMode = event.matches ? 'narrow' : 'wide';
      setMode(nextMode);
      if (nextMode === 'narrow') setNarrowOpen(false);
      setTransitionDisabled(true);
      requestAnimationFrame(() => setTransitionDisabled(false));
    };
    mediaQueryList.addEventListener('change', onMediaChange);
    return () => mediaQueryList.removeEventListener('change', onMediaChange);
  }, [mediaQueryList]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || mode !== 'narrow' || !isOpen) return;
      event.preventDefault();
      close();
    };
    documentTarget.addEventListener('keydown', onKeyDown);
    return () => documentTarget.removeEventListener('keydown', onKeyDown);
  }, [documentTarget, isOpen, mode]);

  useEffect(() => {
    const onCanvasPointerDown = (event: PointerEvent) => {
      if (mode !== 'narrow' || !isOpen) return;
      close();
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    canvas.addEventListener('pointerdown', onCanvasPointerDown, { capture: true });
    return () => canvas.removeEventListener('pointerdown', onCanvasPointerDown, { capture: true });
  }, [canvas, isOpen, mode]);

  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    layoutRoot.classList.toggle('sidebar-open', isOpen);
    layoutRoot.classList.toggle('sidebar-collapsed', !isOpen);
    layoutRoot.dataset.layoutMode = mode;
    layoutRoot.dataset.sidebarOpen = String(isOpen);
    element.setAttribute('aria-hidden', String(!isOpen));
    element.inert = !isOpen;
    element.style.transition = transitionDisabled ? 'none' : '';
  }, [isOpen, layoutRoot, mode, transitionDisabled]);

  useLayoutEffect(() => {
    if (focusTarget === 'close') closeButton.current?.focus();
    if (focusTarget === 'toggle') toggleButton.current?.focus();
    if (focusTarget) setFocusTarget(null);
  }, [focusTarget]);

  return (
    <>
      <aside ref={root} id="sidebar" className="sidebar" aria-label="工作区侧栏">
        <div className="sidebar-header">
          <h2>-1paper</h2>
          <button ref={closeButton} type="button" aria-label="关闭侧栏" onClick={close}>
            <PanelLeftClose aria-hidden="true" />
          </button>
        </div>
        <div className="sidebar-content">
          <div className="paper-list-panel">
            <PaperListPanel
              papers={papers}
              currentPaperId={currentPaperId}
              onSelect={selectPaper}
              onCreate={createPaper}
              onRename={renamePaper}
              onDelete={deletePaper}
            />
          </div>
        </div>
        <div className="sidebar-footer">
          <a
            href="https://github.com/fqmoon/n1paper"
            target="_blank"
            rel="noreferrer"
            aria-label="在 GitHub 查看 -1paper 仓库"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 2a10 10 0 0 0-3.16 19.49c.5.09.68-.22.68-.48v-1.7c-2.78.6-3.37-1.18-3.37-1.18-.46-1.15-1.11-1.46-1.11-1.46-.91-.61.07-.6.07-.6 1 .07 1.54 1.03 1.54 1.03.9 1.53 2.35 1.09 2.92.83.09-.65.35-1.09.64-1.34-2.22-.25-4.56-1.1-4.56-4.94 0-1.09.39-1.98 1.03-2.68-.1-.25-.45-1.27.1-2.65 0 0 .84-.27 2.75 1.02A9.6 9.6 0 0 1 12 6.8c.85 0 1.7.11 2.5.33 1.91-1.29 2.75-1.02 2.75-1.02.55 1.38.2 2.4.1 2.65.64.7 1.03 1.59 1.03 2.68 0 3.85-2.35 4.69-4.58 4.94.36.31.68.91.68 1.84v2.73c0 .27.18.58.69.48A10 10 0 0 0 12 2Z" fill="currentColor" />
            </svg>
          </a>
        </div>
      </aside>
      {createPortal(
        <button
          ref={toggleButton}
          className="sidebar-toggle"
          type="button"
          aria-controls="sidebar"
          aria-expanded={isOpen}
          aria-label={isOpen ? '收起侧栏' : '打开侧栏'}
          hidden={isOpen}
          onClick={toggle}
        >
          <PanelLeftOpen aria-hidden="true" />
        </button>,
        triggerRoot,
      )}
    </>
  );
}
