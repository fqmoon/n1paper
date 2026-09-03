// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import clsx from 'clsx';
import { Redo2, Undo2 } from 'lucide-react';
import type { CSSProperties } from 'react';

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
  onRedo(): void;
  onSelectPreset(id: string): void;
  onUndo(): void;
}

export function Toolbar({
  paper,
  presets,
  selectedPreset,
  onClearLayer,
  onRedo,
  onSelectPreset,
  onUndo,
}: ToolbarProps) {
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
        {presets.map((preset) => {
          const isSelected = preset.id === selectedPreset;
          const colorStyle = { '--brush-color': preset.color } as CSSProperties;
          return (
            <button
              key={preset.id}
              className={clsx(styles.presetButton, isSelected && styles.active)}
              type="button"
              aria-pressed={isSelected}
              style={colorStyle}
              onClick={() => {
                if (isSelected && preset.type === 'eraser') onClearLayer();
                else onSelectPreset(preset.id);
              }}
            >
              {preset.label}
            </button>
          );
        })}
      </div>
      <LayerStrip paper={paper} />
    </div>
  );
}
