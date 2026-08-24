// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { createRoot } from 'react-dom/client';
import clsx from 'clsx';
import type { CSSProperties } from 'react';

import styles from './toolbar.module.css';

export interface ToolbarPreset {
  id: string;
  label: string;
  color: string;
  type: 'brush' | 'eraser';
}

interface ToolbarProps {
  presets: ToolbarPreset[];
  selectedPreset: string;
  onClearLayer(): void;
  onExport(): void;
  onRedo(): void;
  onSelectPreset(id: string): void;
  onUndo(): void;
}

export interface ToolbarMountOptions extends Omit<ToolbarProps, 'selectedPreset'> {
  root: HTMLElement;
  selectedPreset: string;
}

function Toolbar({
  presets,
  selectedPreset,
  onClearLayer,
  onExport,
  onRedo,
  onSelectPreset,
  onUndo,
}: ToolbarProps) {
  return (
    <div className={styles.toolbar} role="toolbar" aria-label="绘图工具栏">
      <button className={styles.fileButton} type="button" onClick={onExport}>导出</button>
      <div className={styles.separator} aria-hidden="true"></div>
      <button className={styles.iconButton} type="button" aria-label="撤销" onClick={onUndo}>↩</button>
      <button className={styles.iconButton} type="button" aria-label="重做" onClick={onRedo}>↪</button>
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
  );
}

/** Mount the drawing toolbar and expose its selected-preset render boundary. */
export function mountToolbar({ root, selectedPreset: initialSelectedPreset, ...props }: ToolbarMountOptions) {
  const reactRoot = createRoot(root);
  let selectedPreset = initialSelectedPreset;
  const render = () => reactRoot.render(<Toolbar {...props} selectedPreset={selectedPreset} />);
  render();

  return {
    render(nextSelectedPreset: string) {
      selectedPreset = nextSelectedPreset;
      render();
    },
    destroy() {
      reactRoot.unmount();
    },
  };
}
