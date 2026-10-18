// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { forwardRef, useRef, useState } from 'react';
import { Brush, type N1Paper, type ToolType } from 'n1paper';

import { Toolbar } from '../toolbar/toolbar';
import { PaperCanvas, type PaperCanvasController } from './paper-canvas';

interface DrawingSurfaceProps {
  onCanvasReady(canvas: HTMLCanvasElement): void;
  paper?: N1Paper;
  resolutionScale: number;
  speedWindowMs: number;
  positionWindowMs: number;
  canInteract(): boolean;
  onBeforeMaterialMutation(): void;
  eraserPopoverOpen: boolean;
  onEraserPopoverOpenChange(open: boolean): void;
  onBeforeLayerMutation(): void;
  onClearLayer(): void;
  layerParamsPopoverOpen: boolean;
  onLayerParamsPopoverOpenChange(open: boolean): void;
  onEditShader(): void;
  onOpenTemplateLibrary(): void;
}

/** Keep mounted across Paper transitions so the selected tool survives them. */
export const DrawingSurface = forwardRef<PaperCanvasController, DrawingSurfaceProps>(function DrawingSurface({ onCanvasReady, paper, resolutionScale, speedWindowMs, positionWindowMs, canInteract, onBeforeMaterialMutation, eraserPopoverOpen, onEraserPopoverOpenChange, onBeforeLayerMutation, onClearLayer, layerParamsPopoverOpen, onLayerParamsPopoverOpenChange, onEditShader, onOpenTemplateLibrary }, ref) {
  const [activeTool, setActiveTool] = useState<ToolType>('draw');
  const [eraserWidth, setEraserWidth] = useState(() => new Brush().baseWidth * 1000);
  // WidthControl reads accepted writes synchronously, before React renders them.
  const eraserWidthRef = useRef(eraserWidth);

  return <>
    <PaperCanvas
      ref={ref}
      onCanvasReady={onCanvasReady}
      paper={paper}
      resolutionScale={resolutionScale}
      speedWindowMs={speedWindowMs}
      positionWindowMs={positionWindowMs}
      activeTool={activeTool}
      eraserWidth={eraserWidth}
    />
    {paper && <Toolbar
      paper={paper}
      eraserPopoverOpen={eraserPopoverOpen}
      onEraserPopoverOpenChange={onEraserPopoverOpenChange}
      onBeforeLayerMutation={onBeforeLayerMutation}
      onClearLayer={onClearLayer}
      layerParamsPopoverOpen={layerParamsPopoverOpen}
      onLayerParamsPopoverOpenChange={onLayerParamsPopoverOpenChange}
      canInteract={canInteract}
      onBeforeMaterialMutation={onBeforeMaterialMutation}
      onEditShader={onEditShader}
      onOpenTemplateLibrary={onOpenTemplateLibrary}
      activeTool={activeTool}
      eraserWidth={eraserWidth}
      getEraserWidth={() => eraserWidthRef.current}
      onEraserWidthChange={(width) => {
        if (!canInteract()) return;
        eraserWidthRef.current = width;
        setEraserWidth(width);
      }}
      onSelectTool={(tool) => {
        if (canInteract()) setActiveTool(tool);
      }}
      onBrushWidthChange={(width) => {
        if (!canInteract() || !paper.activeBrush) return;
        paper.setBrush(new Brush({ baseWidth: width / 1000 }));
      }}
      onUndo={() => paper.undo()}
      onRedo={() => paper.redo()}
    />}
  </>;
});
