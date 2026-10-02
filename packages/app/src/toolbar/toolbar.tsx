// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import clsx from 'clsx';
import { Redo2, Undo2 } from 'lucide-react';
import { useCallback, useSyncExternalStore } from 'react';
import type { CSSProperties } from 'react';
import type { Brush, ToolType } from 'n1paper';

import { BrushPopover } from './brush-popover';
import type { LayerStripPaper } from './layer-rail';
import styles from './toolbar.module.css';

/**
 * Required SDK contract for per-layer brush settings.
 *
 * `setBrush` updates the active Layer width used to compute subsequent Draw
 * samples, without changing completed strokes or stroke undo/redo history.
 * It emits `contentchange` after an update; layer activation emits `viewchange`.
 */
export interface ToolbarPaper extends LayerStripPaper {
  readonly activeBrush: Brush | null;
  setBrush(brush: Brush): void;
}

export interface ToolbarProps {
  paper: ToolbarPaper;
  activeTool: ToolType;
  onBrushWidthChange(width: number): void;
  onClearLayer(): void;
  brushPopoverOpen: boolean;
  onBrushPopoverOpenChange(open: boolean): void;
  onRedo(): void;
  onSelectTool(tool: ToolType): void;
  onUndo(): void;
}

function activeLayerBrush(paper: ToolbarPaper): Brush {
  const brush = paper.activeBrush;
  if (!brush) throw new Error('An active Layer Brush is required');
  return brush;
}

function useActiveLayerBrush(paper: ToolbarPaper): Brush {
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
    return `${paper.layers.active.id}:${brush.baseWidth}`;
  }, [paper]);
  useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return activeLayerBrush(paper);
}

export function Toolbar({
  paper,
  activeTool,
  onBrushWidthChange,
  onClearLayer,
  brushPopoverOpen,
  onBrushPopoverOpenChange,
  onRedo,
  onSelectTool,
  onUndo,
}: ToolbarProps) {
  const brush = useActiveLayerBrush(paper);
  const brushWidth = brush.baseWidth * 1000;

  const toggleBrush = () => onBrushPopoverOpenChange(!brushPopoverOpen);

  const drawButton = (
    <button
      className={clsx(styles.presetButton, activeTool === 'draw' && styles.active)}
      type="button"
      aria-pressed={activeTool === 'draw'}
      style={{ '--brush-color': '#000000' } as CSSProperties}
      onClick={() => {
        if (activeTool === 'draw') toggleBrush();
        else onSelectTool('draw');
      }}
    >
      画笔 1 (黑)
    </button>
  );

  return (
    <div className={styles.toolbar} role="toolbar" aria-label="绘图工具栏">
      <div className={styles.tools}>
        <button className={styles.iconButton} type="button" aria-label="撤销" onClick={onUndo}>
          <Undo2 size={20} strokeWidth={2.25} aria-hidden="true" />
        </button>
        <button className={styles.iconButton} type="button" aria-label="重做" onClick={onRedo}>
          <Redo2 size={20} strokeWidth={2.25} aria-hidden="true" />
        </button>
        <div className={styles.separator} aria-hidden="true"></div>
        {activeTool === 'draw' ? (
          <BrushPopover
            width={brushWidth}
            open={brushPopoverOpen}
            onOpenChange={onBrushPopoverOpenChange}
            onWidthChange={onBrushWidthChange}
          >
            {drawButton}
          </BrushPopover>
        ) : drawButton}
        <button
          className={clsx(styles.presetButton, activeTool === 'erase' && styles.active)}
          type="button"
          aria-pressed={activeTool === 'erase'}
          style={{ '--brush-color': '#007aff' } as CSSProperties}
          onClick={() => {
            if (activeTool === 'erase') onClearLayer();
            else onSelectTool('erase');
          }}
        >
          橡皮擦
        </button>
      </div>
    </div>
  );
}
