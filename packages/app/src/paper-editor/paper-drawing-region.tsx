// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { memo, type RefObject } from 'react';
import type { N1Paper } from 'n1paper';
import { DrawingSurface } from './drawing-surface';
import type { PaperCanvasController } from '../paper-editor/paper-canvas';
import type { LayerStripLayer } from '../toolbar/contracts';
import { LayerDock } from './layer-dock';
import type { PaperLoadState } from '../paper-workspace/use-paper-workspace';
import type { DrawingBlockedListener } from '../input/drawing-feedback';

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
  holdToEraseEnabled: boolean;
  fingerDrawingEnabled: boolean;
  canInteract(): boolean;
  onEditShader(layer: LayerStripLayer): void;
  onOpenTemplateLibrary(layer: LayerStripLayer): void;
  onLayerError?(message: string): void;
  onViewLinkedChange?(linked: boolean): void;
  onDrawingBlocked?: DrawingBlockedListener;
}

/** Owns the drawing surface and the Layer Dock for the current Paper. */
export const PaperDrawingRegion = memo(function PaperDrawingRegion({
  canvas, onCanvasReady, paper, paperLoadState, deviceLost, inputRef,
  resolutionScale, speedWindowMs, positionWindowMs, holdToEraseEnabled, fingerDrawingEnabled, canInteract, onEditShader, onOpenTemplateLibrary, onLayerError, onViewLinkedChange, onDrawingBlocked,
}: PaperDrawingRegionProps) {
  const endActiveStroke = () => inputRef.current?.endActiveStroke();
  return <>
    <DrawingSurface
      ref={inputRef}
      onCanvasReady={onCanvasReady}
      paper={paperLoadState === 'ready' && !deviceLost ? paper ?? undefined : undefined}
      resolutionScale={resolutionScale}
      positionWindowMs={positionWindowMs}
      speedWindowMs={speedWindowMs}
      holdToEraseEnabled={holdToEraseEnabled}
      fingerDrawingEnabled={fingerDrawingEnabled}
      canInteract={canInteract}
      onDrawingBlocked={onDrawingBlocked}
    />
    {paperLoadState === 'ready' && !deviceLost && paper && <LayerDock
      canvas={canvas}
      paper={paper}
      canInteract={canInteract}
      onBeforeLayerMutation={endActiveStroke}
      onBeforeMaterialMutation={endActiveStroke}
      onLayerError={onLayerError}
      onViewLinkedChange={onViewLinkedChange}
      onEditShader={onEditShader}
      onOpenTemplateLibrary={onOpenTemplateLibrary}
    />}
  </>;
});
