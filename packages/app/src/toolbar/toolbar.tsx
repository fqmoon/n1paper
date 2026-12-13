// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Eraser, PencilSparkles, Redo2, Undo2 } from 'lucide-react';
import { useCallback, useSyncExternalStore } from 'react';
import type { Brush, ToolType } from 'n1paper';

import { Button } from '@/components/button/Button';
import { SelectionGroup, SelectionGroupItem } from '@/components/selection-group/SelectionGroup';
import { t } from '@/i18n/i18n';
import type { LayerStripPaper } from './contracts';
import styles from './toolbar.module.css';
import { WidthControl } from './width-control';

/**
 * SDK state read by the drawing tool and width controls.
 */
export interface ToolbarPaper extends LayerStripPaper {
  readonly activeBrush: Brush | null;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
}

export interface ToolbarProps {
  paper: ToolbarPaper;
  canInteract(): boolean;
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
  canInteract,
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

  return (
    <div className={styles.toolbar} role="toolbar" aria-label={t('toolbar.label')}>
      <div className={styles.historyGroup}>
        <Button variant="neutral" size="icon" className={styles.iconButton} type="button" aria-label={t('toolbar.undo')} disabled={!paper.canUndo} onClick={onUndo}>
          <Undo2 size={20} strokeWidth={2.25} aria-hidden="true" />
        </Button>
        <Button variant="neutral" size="icon" className={styles.iconButton} type="button" aria-label={t('toolbar.redo')} disabled={!paper.canRedo} onClick={onRedo}>
          <Redo2 size={20} strokeWidth={2.25} aria-hidden="true" />
        </Button>
      </div>

      <div className={styles.separator} aria-hidden="true" />

      <SelectionGroup
        className={styles.switchGroup}
        aria-label={t('toolbar.toolGroup')}
        value={activeTool}
        onValueChange={(tool) => {
          if (!canInteract()) return false;
          if (tool !== 'draw' && tool !== 'erase') return false;
          onSelectTool(tool);
        }}
      >
        <SelectionGroupItem
          value="draw"
          className={styles.switchButton}
          aria-label={t('toolbar.brush')}
          title={t('toolbar.brush')}
        >
          <PencilSparkles size={20} strokeWidth={2.25} aria-hidden="true" />
        </SelectionGroupItem>
        <SelectionGroupItem
          value="erase"
          className={styles.switchButton}
          aria-label={t('toolbar.eraser')}
          title={t('toolbar.eraser')}
        >
          <Eraser size={20} strokeWidth={2.25} aria-hidden="true" />
        </SelectionGroupItem>
      </SelectionGroup>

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
