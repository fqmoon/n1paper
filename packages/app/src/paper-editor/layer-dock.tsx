// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useWorkspaceSidebar } from '@/sidebar/workspace-layout';

import type { LayerStripLayer, LayerStripPaper } from '../toolbar/contracts';
import { LayerRail } from '../toolbar/layer-rail';
import { useLayerActions } from '../toolbar/use-layer-actions';
import { LayerSidebar } from './layer-sidebar';
import { LayerSidebarToggle } from './layer-sidebar-toggle';

export interface LayerDockProps {
  canvas: HTMLCanvasElement | null;
  paper: LayerStripPaper;
  canInteract(): boolean;
  onBeforeLayerMutation(): void;
  onBeforeMaterialMutation(): void;
  onLayerError?(message: string): void;
  onViewLinkedChange?(linked: boolean): void;
  onEditShader?(layer: LayerStripLayer): void;
  onOpenTemplateLibrary?(layer: LayerStripLayer): void;
}

/**
 * Owns Layer actions and collapsed sections. WorkspaceLayout owns Sidebar
 * visibility and Dock/Overlay placement; only an Overlay dismisses Canvas input.
 */
export function LayerDock({
  canvas, paper, canInteract,
  onBeforeLayerMutation, onBeforeMaterialMutation, onLayerError, onViewLinkedChange, onEditShader, onOpenTemplateLibrary,
}: LayerDockProps) {
  const { root, mode, setOpen } = useWorkspaceSidebar('layer');
  const sidebarOpen = mode !== 'hidden';
  const [collapsedLayerIds, setCollapsedLayerIds] = useState<ReadonlySet<string>>(() => new Set<string>());
  const dockRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const actions = useLayerActions(paper, onBeforeLayerMutation, canInteract, onLayerError, onViewLinkedChange);

  // A different Paper has different Layers; keep neither the overlay nor stale collapsed ids.
  useEffect(() => {
    setOpen(false);
    setCollapsedLayerIds(new Set<string>());
  }, [paper, setOpen]);

  // Canvas is "outside" for the overlay, mirroring the Paper Sidebar. The first
  // pointerdown dismisses the Sidebar instead of also reaching the drawing input.
  useEffect(() => {
    if (!canvas || mode !== 'overlay') return;
    const onCanvasPointerDown = (event: PointerEvent) => {
      setOpen(false);
      // Keep side-button mouse events available to the App's canvas history
      // shortcut and browser navigation prevention.
      if (event.pointerType !== 'mouse' || (event.button !== 3 && event.button !== 4)) event.preventDefault();
      event.stopImmediatePropagation();
    };
    canvas.addEventListener('pointerdown', onCanvasPointerDown, { capture: true });
    return () => canvas.removeEventListener('pointerdown', onCanvasPointerDown, { capture: true });
  }, [canvas, mode, setOpen]);

  useEffect(() => {
    if (mode !== 'overlay') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const focusWasInside = event.target instanceof Node
        && dockRef.current?.contains(event.target) === true
        && event.target !== toggleRef.current;
      event.preventDefault();
      setOpen(false);
      if (focusWasInside) toggleRef.current?.focus();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [mode, setOpen]);

  const toggleSidebar = () => setOpen(!sidebarOpen);

  const toggleCollapsed = (layerId: string) => {
    setCollapsedLayerIds((current) => {
      const next = new Set(current);
      if (next.has(layerId)) next.delete(layerId);
      else next.add(layerId);
      return next;
    });
  };

  const dock = <div ref={dockRef} className="layer-dock" data-open={String(sidebarOpen)} data-mode={mode}>
    <LayerSidebarToggle ref={toggleRef} expanded={sidebarOpen} onToggle={toggleSidebar} scope={paper} />
    <div className="layer-dock-body">
      {sidebarOpen
        ? <LayerSidebar
          id="layer-sidebar"
          paper={paper}
          actions={actions}
          collapsedLayerIds={collapsedLayerIds}
          canInteract={canInteract}
          onToggleCollapsed={toggleCollapsed}
          onExpandAll={() => setCollapsedLayerIds(new Set<string>())}
          onCollapseAll={() => setCollapsedLayerIds(new Set(paper.layers.items.map((layer) => layer.id)))}
          onBeforeMaterialMutation={onBeforeMaterialMutation}
          onEditShader={onEditShader}
          onOpenTemplateLibrary={onOpenTemplateLibrary}
        />
        : <LayerRail
          docked
          paper={paper}
          actions={actions}
        />}
    </div>
  </div>;
  return root ? createPortal(dock, root) : dock;
}
