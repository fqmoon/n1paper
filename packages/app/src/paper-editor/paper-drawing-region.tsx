// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { memo, useEffect, useState, type RefObject } from 'react';
import type { N1Paper } from 'n1paper';
import { DrawingSurface } from './drawing-surface';
import type { PaperCanvasController } from '../paper-editor/paper-canvas';
import type { LayerStripLayer } from '../toolbar/contracts';
import { LayerDock } from './layer-dock';
import type { PaperLoadState } from '../paper-workspace/use-paper-workspace';

interface PaperDrawingRegionProps {
  canvas: HTMLCanvasElement | null;
  onCanvasReady(canvas: HTMLCanvasElement): void;
  paper: N1Paper | null;
  paperLoadState: PaperLoadState;
  deviceLost: boolean;
  inputRef: RefObject<PaperCanvasController | null>;
  resolutionScale: number;
  speedWindowMs: number;
  positionWindowMs: number;
  canInteract(): boolean;
  onEditShader(layer: LayerStripLayer): void;
  onOpenTemplateLibrary(layer: LayerStripLayer): void;
  onLayerError?(message: string): void;
}

/** The nearest common owner of tool/layer panels and their Canvas dismissal. */
export const PaperDrawingRegion = memo(function PaperDrawingRegion({
  canvas, onCanvasReady, paper, paperLoadState, deviceLost, inputRef,
  resolutionScale, speedWindowMs, positionWindowMs, canInteract, onEditShader, onOpenTemplateLibrary, onLayerError,
}: PaperDrawingRegionProps) {
  const [openToolPopover, setOpenToolPopover] = useState<'layer' | 'layer-params' | 'eraser' | null>(null);
  useEffect(() => { setOpenToolPopover(null); }, [paper, paperLoadState, deviceLost]);
  useEffect(() => {
    if (!canvas || !openToolPopover) return;
    const onCanvasPointerDown = (event: PointerEvent) => {
      setOpenToolPopover(null);
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    canvas.addEventListener('pointerdown', onCanvasPointerDown, { capture: true });
    return () => canvas.removeEventListener('pointerdown', onCanvasPointerDown, { capture: true });
  }, [canvas, openToolPopover]);
  const endActiveStroke = () => inputRef.current?.endActiveStroke();
  return <>
    <DrawingSurface
      ref={inputRef}
      onCanvasReady={onCanvasReady}
      paper={paperLoadState === 'ready' && !deviceLost ? paper ?? undefined : undefined}
      resolutionScale={resolutionScale}
      positionWindowMs={positionWindowMs}
      speedWindowMs={speedWindowMs}
      canInteract={canInteract}
      onBeforeMaterialMutation={endActiveStroke}
      eraserPopoverOpen={openToolPopover === 'eraser'}
      onEraserPopoverOpenChange={(open) => setOpenToolPopover((current) => open ? 'eraser' : current === 'eraser' ? null : current)}
      onBeforeLayerMutation={endActiveStroke}
      onClearLayer={() => { paper?.layers.active.clear(); }}
      layerParamsPopoverOpen={openToolPopover === 'layer-params'}
      onLayerParamsPopoverOpenChange={(open) => setOpenToolPopover((current) => open ? 'layer-params' : current === 'layer-params' ? null : current)}
      onEditShader={() => { if (paper) onEditShader(paper.layers.active); }}
      onOpenTemplateLibrary={() => { if (paper) onOpenTemplateLibrary(paper.layers.active); }}
    />
    {paperLoadState === 'ready' && !deviceLost && paper && <LayerDock
      canvas={canvas}
      paper={paper}
      canInteract={canInteract}
      railPopoverOpen={openToolPopover === 'layer'}
      onRailPopoverOpenChange={(open) => setOpenToolPopover((current) => open ? 'layer' : current === 'layer' ? null : current)}
      onBeforeLayerMutation={endActiveStroke}
      onBeforeMaterialMutation={endActiveStroke}
      onLayerError={onLayerError}
      onEditShader={onEditShader}
      onOpenTemplateLibrary={onOpenTemplateLibrary}
    />}
  </>;
});
