// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { Button } from '@/components/button/Button';

import type { LayerStripLayer, LayerStripPaper } from '../toolbar/contracts';
import { LayerRail } from '../toolbar/layer-rail';
import { useLayerActions } from '../toolbar/use-layer-actions';
import { LayerSidebar } from './layer-sidebar';

export interface LayerDockProps {
  canvas: HTMLCanvasElement | null;
  paper: LayerStripPaper;
  canInteract(): boolean;
  railPopoverOpen: boolean;
  onRailPopoverOpenChange(open: boolean): void;
  onBeforeLayerMutation(): void;
  onBeforeMaterialMutation(): void;
  onLayerError?(message: string): void;
  onEditShader?(layer: LayerStripLayer): void;
  onOpenTemplateLibrary?(layer: LayerStripLayer): void;
}

/**
 * Owns the Canvas right edge: a toggle next to either the Layer Rail or the
 * Layer Sidebar. The two panels are mutually exclusive, and only the Sidebar is
 * a transient overlay dismissed by Canvas pointerdown or Escape.
 */
export function LayerDock({
  canvas, paper, canInteract,
  railPopoverOpen, onRailPopoverOpenChange,
  onBeforeLayerMutation, onBeforeMaterialMutation, onLayerError, onEditShader, onOpenTemplateLibrary,
}: LayerDockProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsedLayerIds, setCollapsedLayerIds] = useState<ReadonlySet<string>>(() => new Set<string>());
  const dockRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const actions = useLayerActions(paper, onBeforeLayerMutation, canInteract, onLayerError);

  // A different Paper has different Layers; keep neither the overlay nor stale collapsed ids.
  useEffect(() => {
    setSidebarOpen(false);
    setCollapsedLayerIds(new Set<string>());
  }, [paper]);

  // Canvas is "outside" for the overlay, mirroring the Paper Sidebar. The first
  // pointerdown dismisses the Sidebar instead of also reaching the drawing input.
  useEffect(() => {
    if (!canvas || !sidebarOpen) return;
    const onCanvasPointerDown = (event: PointerEvent) => {
      setSidebarOpen(false);
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    canvas.addEventListener('pointerdown', onCanvasPointerDown, { capture: true });
    return () => canvas.removeEventListener('pointerdown', onCanvasPointerDown, { capture: true });
  }, [canvas, sidebarOpen]);

  useEffect(() => {
    if (!sidebarOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const focusWasInside = event.target instanceof Node
        && dockRef.current?.contains(event.target) === true
        && event.target !== toggleRef.current;
      event.preventDefault();
      setSidebarOpen(false);
      if (focusWasInside) toggleRef.current?.focus();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [sidebarOpen]);

  const toggleSidebar = () => {
    if (sidebarOpen) {
      setSidebarOpen(false);
      return;
    }
    // The Rail leaves the DOM while the Sidebar is open; close its popover so it
    // cannot reopen on the Rail when the Sidebar closes.
    if (railPopoverOpen) onRailPopoverOpenChange(false);
    setSidebarOpen(true);
  };

  const toggleCollapsed = (layerId: string) => {
    setCollapsedLayerIds((current) => {
      const next = new Set(current);
      if (next.has(layerId)) next.delete(layerId);
      else next.add(layerId);
      return next;
    });
  };

  return <div ref={dockRef} className="layer-dock" data-open={String(sidebarOpen)}>
    <Button
      ref={toggleRef}
      className="layer-dock-toggle"
      variant="outline"
      size="icon"
      type="button"
      aria-label={sidebarOpen ? '关闭图层侧栏' : '打开图层侧栏'}
      aria-expanded={sidebarOpen}
      aria-controls={sidebarOpen ? 'layer-sidebar' : undefined}
      title={sidebarOpen ? '关闭图层侧栏' : '打开图层侧栏'}
      onClick={toggleSidebar}
    >
      {sidebarOpen
        ? <ChevronRight aria-hidden="true" />
        : <ChevronLeft aria-hidden="true" />}
    </Button>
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
        popoverOpen={railPopoverOpen}
        onPopoverOpenChange={onRailPopoverOpenChange}
        onBeforeLayerMutation={onBeforeLayerMutation}
      />}
  </div>;
}
