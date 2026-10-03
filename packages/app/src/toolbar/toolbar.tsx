// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import clsx from 'clsx';
import { Eraser, PencilSparkles, Redo2, Undo2 } from 'lucide-react';
import { useCallback, useSyncExternalStore } from 'react';
import type { Brush, ToolType } from 'n1paper';

import type { LayerStripPaper } from './layer-rail';
import styles from './toolbar.module.css';

/**
 * Required SDK contract for per-layer brush and layer settings.
 */
export interface ToolbarPaper extends LayerStripPaper {
  readonly activeBrush: Brush | null;
  setBrush(brush: Brush): void;
}

export interface ToolbarProps {
  paper: ToolbarPaper;
  activeTool: ToolType;
  onBrushWidthChange(width: number): void;
  onRedo(): void;
  onSelectTool(tool: ToolType): void;
  onUndo(): void;
}

const BRUSH_WIDTH_STEPS = [1, 3, 5, 10, 30] as const;

function activeLayerBrush(paper: ToolbarPaper): Brush {
  const brush = paper.activeBrush;
  if (!brush) throw new Error('An active Layer Brush is required');
  return brush;
}

function useActiveLayerBrushWidth(paper: ToolbarPaper): number {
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

  const brush = activeLayerBrush(paper);
  return brush.baseWidth * 1000;
}

export function Toolbar({
  paper,
  activeTool,
  onBrushWidthChange,
  onRedo,
  onSelectTool,
  onUndo,
}: ToolbarProps) {
  const brushWidth = useActiveLayerBrushWidth(paper);
  const widthStep = BRUSH_WIDTH_STEPS.reduce((nearest, width, index) => (
    Math.abs(width - brushWidth) < Math.abs(BRUSH_WIDTH_STEPS[nearest] - brushWidth) ? index : nearest
  ), 0);

  return (
    <div className={styles.toolbar} role="toolbar" aria-label="绘图工具栏">
      <div className={styles.historyGroup}>
        <button className={styles.iconButton} type="button" aria-label="撤销" onClick={onUndo}>
          <Undo2 size={20} strokeWidth={2.25} aria-hidden="true" />
        </button>
        <button className={styles.iconButton} type="button" aria-label="重做" onClick={onRedo}>
          <Redo2 size={20} strokeWidth={2.25} aria-hidden="true" />
        </button>
      </div>

      <div className={styles.separator} aria-hidden="true" />

      <div className={styles.switchGroup} role="group" aria-label="绘图模式切换">
        <button
          className={clsx(styles.switchButton, activeTool === 'draw' && styles.switchActive)}
          type="button"
          aria-label="画笔"
          title="画笔"
          aria-pressed={activeTool === 'draw'}
          onClick={() => {
            if (activeTool !== 'draw') onSelectTool('draw');
          }}
        >
          <PencilSparkles size={20} strokeWidth={2.25} aria-hidden="true" />
        </button>
        <button
          className={clsx(styles.switchButton, activeTool === 'erase' && styles.switchActive)}
          type="button"
          aria-label="橡皮擦"
          title="橡皮擦"
          aria-pressed={activeTool === 'erase'}
          onClick={() => {
            if (activeTool !== 'erase') onSelectTool('erase');
          }}
        >
          <Eraser size={20} strokeWidth={2.25} aria-hidden="true" />
        </button>
      </div>

      {activeTool === 'draw' && <>
        <div className={styles.separator} aria-hidden="true" />
        <div className={styles.contextSlot} data-slot="context-slot" data-mode={activeTool}>
          <div className={styles.drawContext}>
            <label className={styles.contextControl}>
              <input
                aria-label="Width"
                type="range"
                min="0"
                max={BRUSH_WIDTH_STEPS.length - 1}
                step="1"
                value={widthStep}
                aria-valuetext={String(brushWidth)}
                onChange={(event) => {
                  const nextWidth = BRUSH_WIDTH_STEPS[event.currentTarget.valueAsNumber];
                  if (nextWidth !== undefined) onBrushWidthChange(nextWidth);
                }}
              />
              <span className={styles.widthTooltip} aria-hidden="true">{brushWidth}</span>
            </label>
          </div>
        </div>
      </>}
    </div>
  );
}
