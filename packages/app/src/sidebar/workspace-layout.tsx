// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { allocateSidebars, setSidebarOpen, sidebarMode, type SidebarId, type SidebarLayout } from './sidebar-layout';

export const SIDEBAR_STATE_STORAGE_KEY = 'n1paper.app.sidebar-open';
export type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function localStorage(): StorageLike | null {
  try { return window.localStorage; } catch { return null; }
}

const LayoutContext = createContext<{
  root: HTMLElement | null;
  layout: SidebarLayout;
  setOpen(id: SidebarId, open: boolean): void;
  closeOverlay(id: SidebarId): void;
} | null>(null);

/** Owns both sidebars' space allocation; observe the stable Workspace, not Canvas. */
export function WorkspaceLayout({ root, children, storage = localStorage(), initialPaperOpen }: {
  root: HTMLElement | null;
  children: ReactNode;
  storage?: StorageLike | null;
  initialPaperOpen?: boolean;
}) {
  const initialized = useRef(false);
  const [layout, setLayout] = useState<SidebarLayout>(() => ({
    open: [], docks: [], space: { width: 0, paper: 281, layer: 281, canvas: 620 },
  }));
  // Event listeners stay stable while commands read the latest allocation,
  // including another command or measurement in the same React batch.
  const currentLayout = useRef(layout);

  useLayoutEffect(() => {
    if (!root) return;
    // Resolve CSS widths through actual boxes, including their borders. The
    // probes never participate in grid sizing and cannot feed back into width.
    const probes = (['paper', 'layer', 'canvas'] as const).map((id) => {
      const probe = document.createElement('div');
      const width = id === 'paper'
        ? 'calc(var(--sidebar-width) + var(--safe-area-left, 0px))'
        : id === 'layer'
          ? 'calc(var(--layer-sidebar-width) + var(--safe-area-right, 0px))'
          : 'var(--canvas-min-width)';
      probe.style.cssText = `position:absolute;visibility:hidden;pointer-events:none;height:0;width:${width};${id === 'canvas' ? '' : 'border-left:1px solid transparent;'}`;
      root.append(probe);
      return probe;
    });
    const measure = () => {
      const space = {
        width: root.clientWidth,
        paper: probes[0]!.getBoundingClientRect().width,
        layer: probes[1]!.getBoundingClientRect().width,
        canvas: probes[2]!.getBoundingClientRect().width,
      };
      const current = currentLayout.current;
      let next: SidebarLayout;
      if (!initialized.current) {
        initialized.current = true;
        let saved = true;
        try { saved = storage?.getItem(SIDEBAR_STATE_STORAGE_KEY) !== 'false'; } catch { /* Use default. */ }
        const open = initialPaperOpen ?? (saved && space.width >= space.paper + space.canvas);
        next = allocateSidebars(open ? ['paper'] : [], [], space);
      } else {
        if (Object.keys(space).every((key) => space[key as keyof typeof space] === current.space[key as keyof typeof space])) return;
        next = allocateSidebars(current.open, current.docks, space);
      }
      currentLayout.current = next;
      setLayout(next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    for (const probe of probes) observer.observe(probe);
    return () => {
      observer.disconnect();
      for (const probe of probes) probe.remove();
    };
  }, [root, storage, initialPaperOpen]);

  useLayoutEffect(() => {
    if (!root) return;
    const paperMode = sidebarMode(layout, 'paper');
    const layerMode = sidebarMode(layout, 'layer');
    root.dataset.paperMode = paperMode;
    root.dataset.layerMode = layerMode;
    root.dataset.sidebarOpen = String(paperMode !== 'hidden');
    root.classList.toggle('sidebar-open', paperMode !== 'hidden');
    root.classList.toggle('sidebar-collapsed', paperMode === 'hidden');
    root.style.setProperty('--paper-dock-space', layout.docks.includes('paper') ? `${layout.space.paper}px` : '0px');
    root.style.setProperty('--layer-dock-space', layout.docks.includes('layer') ? `${layout.space.layer}px` : '0px');
    return () => {
      delete root.dataset.paperMode;
      delete root.dataset.layerMode;
      delete root.dataset.sidebarOpen;
      root.classList.remove('sidebar-open', 'sidebar-collapsed');
      root.style.removeProperty('--paper-dock-space');
      root.style.removeProperty('--layer-dock-space');
    };
  }, [root, layout]);

  const setOpen = useCallback((id: SidebarId, open: boolean) => {
    const current = currentLayout.current;
    const next = setSidebarOpen(current, id, open);
    currentLayout.current = next;
    setLayout(next);
    // Only explicit changes to Paper intent are persisted. Resize never writes.
    if (current.open.includes('paper') !== next.open.includes('paper')) {
      try { storage?.setItem(SIDEBAR_STATE_STORAGE_KEY, String(next.open.includes('paper'))); } catch { /* Interaction remains available. */ }
    }
  }, [storage]);

  const closeOverlay = useCallback((id: SidebarId) => {
    if (sidebarMode(currentLayout.current, id) === 'overlay') setOpen(id, false);
  }, [setOpen]);

  return <LayoutContext.Provider value={{ root, layout, setOpen, closeOverlay }}>{children}</LayoutContext.Provider>;
}

export function useWorkspaceSidebar(id: SidebarId) {
  const context = useContext(LayoutContext);
  const setOpen = useCallback((open: boolean) => context?.setOpen(id, open), [context?.setOpen, id]);
  const closeOverlay = useCallback(() => context?.closeOverlay(id), [context?.closeOverlay, id]);
  if (!context) throw new Error('Sidebars require WorkspaceLayout');
  return {
    root: context.root,
    mode: sidebarMode(context.layout, id),
    desiredOpen: context.layout.open.includes(id),
    setOpen,
    closeOverlay,
  };
}
