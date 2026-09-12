// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import clsx from 'clsx';
import { Redo2, Undo2 } from 'lucide-react';
import { Fragment, useCallback, useState, useSyncExternalStore } from 'react';
import type { CSSProperties } from 'react';
import { Brush } from 'n1paper';

import { BrushPopover } from './brush-popover';
import { LayerStrip, type LayerStripPaper } from './layer-strip';
import styles from './toolbar.module.css';

export interface ToolbarPreset {
  id: string;
  label: string;
  color: string;
  type: 'brush' | 'eraser';
}

/**
 * Required SDK contract for per-layer brush settings.
 *
 * `setBrush` updates the active Layer brush used by a subsequent no-argument
 * `beginStroke`, without changing completed strokes or stroke undo/redo
 * history. It emits `contentchange` after an update; layer activation emits
 * `viewchange`.
 */
export interface ToolbarPaper extends LayerStripPaper {
  readonly activeBrush: Brush | null;
  setBrush(brush: Brush): void;
}

export interface ToolbarProps {
  paper: ToolbarPaper;
  presets: ToolbarPreset[];
  selectedPreset: string;
  onBrushWidthChange(width: number): void;
  onBrushColorChange(color: string): void;
  onClearLayer(): void;
  onEditShader?(): void;
  onOpenTemplateLibrary?(): void;
  onRedo(): void;
  onSelectPreset(id: string): void;
  onUndo(): void;
}

function brushColorToHex(color: number): string {
  return `#${((color >>> 24) & 0xff).toString(16).padStart(2, '0')}${((color >>> 16) & 0xff).toString(16).padStart(2, '0')}${((color >>> 8) & 0xff).toString(16).padStart(2, '0')}`;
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
    return `${paper.layers.active.id}:${brush.name}:${brush.type}:${brush.baseWidth}:${brush.color}`;
  }, [paper]);
  useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return activeLayerBrush(paper);
}

export function Toolbar({
  paper,
  presets,
  selectedPreset,
  onBrushWidthChange,
  onBrushColorChange,
  onClearLayer,
  onEditShader,
  onOpenTemplateLibrary,
  onRedo,
  onSelectPreset,
  onUndo,
}: ToolbarProps) {
  const [openPopover, setOpenPopover] = useState<'brush' | 'layer' | null>(null);
  const brush = useActiveLayerBrush(paper);
  const brushWidth = brush.baseWidth * 1000;
  const brushColor = brushColorToHex(brush.color);

  const setPopoverOpen = (popover: 'brush' | 'layer', open: boolean) => {
    setOpenPopover((current) => open ? popover : current === popover ? null : current);
  };

  const toggleBrush = () => {
    setOpenPopover((current) => current === 'brush' ? null : 'brush');
  };

  const renderPreset = (preset: ToolbarPreset) => {
    const isSelected = preset.id === selectedPreset;
    const colorStyle = { '--brush-color': preset.id === 'black' ? brushColor : preset.color } as CSSProperties;
    const button = (
      <button
        className={clsx(styles.presetButton, isSelected && styles.active)}
        type="button"
        aria-pressed={isSelected}
        style={colorStyle}
        onClick={() => {
          if (isSelected && preset.type === 'eraser') onClearLayer();
          else if (isSelected && preset.id === 'black') toggleBrush();
          else onSelectPreset(preset.id);
        }}
      >
        {preset.label}
      </button>
    );
    if (preset.id !== 'black' || !isSelected) return <Fragment key={preset.id}>{button}</Fragment>;
    return (
      <BrushPopover
        key={preset.id}
        width={brushWidth}
        color={brushColor}
        open={openPopover === 'brush'}
        onOpenChange={(open) => setPopoverOpen('brush', open)}
        onWidthChange={onBrushWidthChange}
        onColorChange={onBrushColorChange}
        onEditShader={() => { setOpenPopover(null); onEditShader?.(); }}
        onOpenTemplateLibrary={() => { setOpenPopover(null); onOpenTemplateLibrary?.(); }}
      >
        {button}
      </BrushPopover>
    );
  };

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
        {presets.map(renderPreset)}
      </div>
      <LayerStrip
        paper={paper}
        popoverOpen={openPopover === 'layer'}
        onPopoverOpenChange={(open) => setPopoverOpen('layer', open)}
      />
    </div>
  );
}
