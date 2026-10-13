// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Popover as PopoverPrimitive } from '@base-ui/react/popover';
import clsx from 'clsx';
import { ChevronDown, ChevronUp, Eraser, PencilSparkles, Redo2, Undo2 } from 'lucide-react';
import { useCallback, useRef, useSyncExternalStore } from 'react';
import type { Brush, ToolType } from 'n1paper';

import type { LayerStripPaper } from './layer-rail';
import styles from './toolbar.module.css';
import { WidthControl } from './width-control';
import { LayerParamsPopover } from './layer-params-popover';
import { EraserPopover } from './eraser-popover';

/**
 * Required SDK contract for per-layer brush and layer settings.
 */
export interface ToolbarPaper extends LayerStripPaper {
  readonly activeBrush: Brush | null;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  setBrush(brush: Brush): void;
}

export interface ToolbarProps {
  paper: ToolbarPaper;
  eraserPopoverOpen: boolean;
  onEraserPopoverOpenChange(open: boolean): void;
  onBeforeLayerMutation?(): void;
  onClearLayer?(): void;
  layerParamsPopoverOpen: boolean;
  onLayerParamsPopoverOpenChange(open: boolean): void;
  canInteract(): boolean;
  onBeforeMaterialMutation?(): void;
  onEditShader?(): void;
  onOpenTemplateLibrary?(): void;
  activeTool: ToolType;
  eraserWidth: number;
  getEraserWidth(): number;
  onEraserWidthChange(width: number): void;
  onBrushWidthChange(width: number): void;
  onRedo(): void;
  onSelectTool(tool: ToolType): void;
  onUndo(): void;
}

function activeLayerBrush(paper: ToolbarPaper): Brush {
  const brush = paper.activeBrush;
  if (!brush) throw new Error('An active Layer Brush is required');
  return brush;
}

function activeLayerBrushWidth(paper: ToolbarPaper): number {
  return Number((activeLayerBrush(paper).baseWidth * 1000).toPrecision(12));
}

function useToolbarSnapshot(paper: ToolbarPaper): void {
  const subscribe = useCallback((onStoreChange: () => void) => {
    paper.addEventListener('contentchange', onStoreChange);
    paper.addEventListener('viewchange', onStoreChange);
    return () => {
      paper.removeEventListener('contentchange', onStoreChange);
      paper.removeEventListener('viewchange', onStoreChange);
    };
  }, [paper]);

  const getSnapshot = useCallback(() => {
    const brush = activeLayerBrush(paper);
    return `${paper.layers.active.id}:${brush.baseWidth}:${paper.canUndo}:${paper.canRedo}`;
  }, [paper]);

  useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function Toolbar({
  paper,
  eraserPopoverOpen,
  onEraserPopoverOpenChange,
  onBeforeLayerMutation,
  onClearLayer,
  layerParamsPopoverOpen,
  onLayerParamsPopoverOpenChange,
  canInteract,
  onBeforeMaterialMutation,
  onEditShader,
  onOpenTemplateLibrary,
  activeTool,
  eraserWidth,
  getEraserWidth,
  onEraserWidthChange,
  onBrushWidthChange,
  onRedo,
  onSelectTool,
  onUndo,
}: ToolbarProps) {
  useToolbarSnapshot(paper);
  const brushWidth = activeLayerBrushWidth(paper);
  const activeLayerId = paper.layers.active.id;
  const eraserTriggerRef = useRef<HTMLButtonElement>(null);
  const EraserChevron = eraserPopoverOpen ? ChevronUp : ChevronDown;
  const LayerParamsChevron = layerParamsPopoverOpen ? ChevronUp : ChevronDown;

  return (
    <div className={styles.toolbar} role="toolbar" aria-label="绘图工具栏">
      <div className={styles.historyGroup}>
        <button className={styles.iconButton} type="button" aria-label="撤销" disabled={!paper.canUndo} onClick={onUndo}>
          <Undo2 size={20} strokeWidth={2.25} aria-hidden="true" />
        </button>
        <button className={styles.iconButton} type="button" aria-label="重做" disabled={!paper.canRedo} onClick={onRedo}>
          <Redo2 size={20} strokeWidth={2.25} aria-hidden="true" />
        </button>
      </div>

      <div className={styles.separator} aria-hidden="true" />

      <div className={styles.switchGroup} role="group" aria-label="绘图模式切换">
        <LayerParamsPopover paper={paper} open={layerParamsPopoverOpen} onOpenChange={onLayerParamsPopoverOpenChange} canInteract={canInteract} onBeforeMaterialMutation={onBeforeMaterialMutation} onEditShader={onEditShader} onOpenTemplateLibrary={onOpenTemplateLibrary}>
          <PopoverPrimitive.Trigger
            className={clsx(styles.switchButton, activeTool === 'draw' && styles.switchActive)}
            type="button"
            aria-label="画笔"
            title="画笔"
            aria-pressed={activeTool === 'draw'}
            onClick={(event) => {
              if (!canInteract() || activeTool !== 'draw') {
                event.preventBaseUIHandler();
                if (canInteract()) {
                  onEraserPopoverOpenChange(false);
                  onSelectTool('draw');
                }
              }
            }}
          >
            <PencilSparkles size={20} strokeWidth={2.25} aria-hidden="true" />
            <LayerParamsChevron className={styles.brushChevron} size={12} strokeWidth={2.25} aria-hidden="true" />
          </PopoverPrimitive.Trigger>
        </LayerParamsPopover>
        <EraserPopover paper={paper} open={eraserPopoverOpen} onOpenChange={onEraserPopoverOpenChange} canInteract={canInteract} triggerRef={eraserTriggerRef} onBeforeLayerMutation={onBeforeLayerMutation} onClearLayer={onClearLayer}>
          <PopoverPrimitive.Trigger
            ref={eraserTriggerRef}
            className={clsx(styles.switchButton, activeTool === 'erase' && styles.switchActive)}
            type="button"
            aria-label="橡皮擦"
            title="橡皮擦"
            aria-pressed={activeTool === 'erase'}
            onClick={(event) => {
              if (!canInteract() || activeTool !== 'erase') {
                event.preventBaseUIHandler();
                if (canInteract()) {
                  onLayerParamsPopoverOpenChange(false);
                  onSelectTool('erase');
                }
              }
            }}
          >
            <Eraser size={20} strokeWidth={2.25} aria-hidden="true" />
            <EraserChevron className={styles.brushChevron} size={12} strokeWidth={2.25} aria-hidden="true" />
          </PopoverPrimitive.Trigger>
        </EraserPopover>
      </div>

      <div className={styles.separator} aria-hidden="true" />
      <div className={styles.contextSlot} data-slot="context-slot" data-mode={activeTool}>
        <WidthControl
          key={activeTool === 'draw' ? `draw:${activeLayerId}` : 'erase'}
          value={activeTool === 'draw' ? brushWidth : eraserWidth}
          getCurrentValue={() => activeTool === 'erase' ? getEraserWidth()
            : paper.layers.active.id === activeLayerId ? activeLayerBrushWidth(paper) : null}
          onChange={activeTool === 'draw' ? onBrushWidthChange : onEraserWidthChange}
        />
      </div>
    </div>
  );
}
