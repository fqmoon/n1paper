// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import clsx from 'clsx';
import { Redo2, Undo2 } from 'lucide-react';
import { Fragment, useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import type { CSSProperties } from 'react';

import { BrushPopover } from './brush-popover';
import { LayerStrip, type LayerStripPaper } from './layer-strip';
import styles from './toolbar.module.css';

export interface ToolbarPreset {
  id: string;
  label: string;
  color: string;
  type: 'brush' | 'eraser';
}

export interface ToolbarProps {
  paper: LayerStripPaper;
  presets: ToolbarPreset[];
  selectedPreset: string;
  onClearLayer(): void;
  onEditShader?(): void;
  onRedo(): void;
  onSelectPreset(id: string): void;
  onUndo(): void;
}

export function Toolbar({
  paper,
  presets,
  selectedPreset,
  onClearLayer,
  onEditShader,
  onRedo,
  onSelectPreset,
  onUndo,
}: ToolbarProps) {
  const [openPopover, setOpenPopover] = useState<'brush' | 'layer' | null>(null);
  const subscribe = useCallback((onStoreChange: () => void) => {
    paper.addEventListener('contentchange', onStoreChange);
    paper.addEventListener('viewchange', onStoreChange);
    return () => {
      paper.removeEventListener('contentchange', onStoreChange);
      paper.removeEventListener('viewchange', onStoreChange);
    };
  }, [paper]);
  const getSnapshot = useCallback(() => paper.layers.active.id, [paper]);
  const activeLayerId = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  useEffect(() => setOpenPopover(null), [activeLayerId]);

  const setPopoverOpen = (popover: 'brush' | 'layer', open: boolean) => {
    setOpenPopover((current) => open ? popover : current === popover ? null : current);
  };

  const toggleBrush = () => {
    setOpenPopover((current) => current === 'brush' ? null : 'brush');
  };

  const renderPreset = (preset: ToolbarPreset) => {
    const isSelected = preset.id === selectedPreset;
    const colorStyle = { '--brush-color': preset.color } as CSSProperties;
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
        layerId={activeLayerId}
        open={openPopover === 'brush'}
        onOpenChange={(open) => setPopoverOpen('brush', open)}
        onEditShader={() => { setOpenPopover(null); onEditShader?.(); }}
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
