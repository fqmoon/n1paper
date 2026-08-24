// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { createRoot } from 'react-dom/client';
import { createPortal } from 'react-dom';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import {
  PaperListPanel,
  type PaperListEntry,
  type PaperListPanelProps,
} from '@/paper-list-panel/paper-list-panel';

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

interface SidebarCallbacks extends Pick<PaperListPanelProps, 'onSelect' | 'onCreate' | 'onRename' | 'onDelete'> {}

interface SidebarProps extends SidebarCallbacks {
  canvas: HTMLCanvasElement;
  documentTarget: Document;
  layoutRoot: HTMLElement;
  mediaQueryList: MediaQueryListLike;
  root: HTMLElement;
  storage: StorageLike | null;
  triggerRoot: HTMLElement;
  papers: PaperListEntry[];
  currentPaperId: string | null;
}

export interface SidebarMountOptions extends SidebarCallbacks {
  root: HTMLElement;
  layoutRoot: HTMLElement;
  triggerRoot: HTMLElement;
  canvas: HTMLCanvasElement;
  documentTarget?: Document;
  mediaQueryList?: MediaQueryListLike;
  storage?: StorageLike | null;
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

function Sidebar({
  canvas,
  currentPaperId,
  documentTarget,
  layoutRoot,
  mediaQueryList,
  papers,
  root,
  storage,
  triggerRoot,
  onCreate,
  onDelete,
  onRename,
  onSelect,
}: SidebarProps) {
  const [mode, setMode] = useState<SidebarMode>(mediaQueryList.matches ? 'narrow' : 'wide');
  const [wideOpen, setWideOpen] = useState(() => readStoredWideOpen(storage));
  const [narrowOpen, setNarrowOpen] = useState(false);
  const [transitionDisabled, setTransitionDisabled] = useState(false);
  const [focusTarget, setFocusTarget] = useState<FocusTarget>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const toggleButton = useRef<HTMLButtonElement>(null);
  const isOpen = mode === 'wide' ? wideOpen : narrowOpen;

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
    layoutRoot.classList.toggle('sidebar-open', isOpen);
    layoutRoot.classList.toggle('sidebar-collapsed', !isOpen);
    layoutRoot.dataset.layoutMode = mode;
    layoutRoot.dataset.sidebarOpen = String(isOpen);
    root.setAttribute('aria-hidden', String(!isOpen));
    root.inert = !isOpen;
    root.style.transition = transitionDisabled ? 'none' : '';
  }, [isOpen, layoutRoot, mode, root, transitionDisabled]);

  useLayoutEffect(() => {
    if (focusTarget === 'close') closeButton.current?.focus();
    if (focusTarget === 'toggle') toggleButton.current?.focus();
    if (focusTarget) setFocusTarget(null);
  }, [focusTarget]);

  return (
    <>
      <div className="sidebar-header">
        <h2>工作区</h2>
        <button ref={closeButton} type="button" aria-label="关闭侧栏" onClick={close}>关闭</button>
      </div>
      <div className="paper-list-panel">
        <PaperListPanel
          papers={papers}
          currentPaperId={currentPaperId}
          onSelect={onSelect}
          onCreate={onCreate}
          onRename={onRename}
          onDelete={onDelete}
        />
      </div>
      {createPortal(
        <button
          ref={toggleButton}
          className="sidebar-toggle"
          type="button"
          aria-controls={root.id}
          aria-expanded={isOpen}
          aria-label={isOpen ? '收起侧栏' : '打开侧栏'}
          hidden={isOpen}
          onClick={toggle}
        >
          侧栏
        </button>,
        triggerRoot,
      )}
    </>
  );
}

/** Mount the complete App sidebar and return its Paper-list data boundary. */
export function mountSidebar({
  canvas,
  documentTarget = document,
  layoutRoot,
  mediaQueryList = window.matchMedia(NARROW_MEDIA_QUERY),
  root,
  storage = getLocalStorage(window),
  triggerRoot,
  onCreate,
  onDelete,
  onRename,
  onSelect,
}: SidebarMountOptions) {
  const reactRoot = createRoot(root);
  let papers: PaperListEntry[] = [];
  let currentPaperId: string | null = null;
  const render = () => reactRoot.render(
    <Sidebar
      root={root}
      layoutRoot={layoutRoot}
      triggerRoot={triggerRoot}
      canvas={canvas}
      documentTarget={documentTarget}
      mediaQueryList={mediaQueryList}
      storage={storage}
      papers={papers}
      currentPaperId={currentPaperId}
      onSelect={onSelect}
      onCreate={onCreate}
      onRename={onRename}
      onDelete={onDelete}
    />,
  );
  render();
  return {
    render(nextPapers: PaperListEntry[], nextCurrentPaperId: string | null) {
      papers = nextPapers;
      currentPaperId = nextCurrentPaperId;
      render();
    },
    destroy() {
      reactRoot.unmount();
    },
  };
}
