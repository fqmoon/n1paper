// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Popover as PopoverPrimitive } from '@base-ui/react/popover';
import { SquarePenIcon, XIcon } from 'lucide-react';
import type { ReactNode, RefObject } from 'react';
import { HexAlphaColorPicker, HexColorInput } from 'react-colorful';

import styles from './toolbar.module.css';

interface LayerPopoverProps {
  actionsRef: RefObject<PopoverPrimitive.Root.Actions | null>;
  children: ReactNode;
  layerName: string;
  open: boolean;
  triggerId: string | null;
  canDelete: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onMoveUp(): void;
  onMoveDown(): void;
  enabled: boolean;
  pending: boolean;
  error: string;
  color: string;
  onColorChange(color: string): void;
  onToggleEnabled(): void;
  onDuplicate(): void;
  onDelete(): void;
  onClearLayer?(): void;
  onOpenChange(open: boolean): void;
  onEditShader?(): void;
  onOpenTemplateLibrary?(): void;
}

export function LayerPopover({
  actionsRef,
  children,
  layerName,
  open,
  triggerId,
  canDelete,
  canMoveUp,
  canMoveDown,
  onMoveUp,
  onMoveDown,
  enabled,
  pending,
  error,
  color,
  onColorChange,
  onToggleEnabled,
  onDuplicate,
  onDelete,
  onClearLayer,
  onOpenChange,
  onEditShader,
  onOpenTemplateLibrary,
}: LayerPopoverProps) {
  const changeColor = (hex: string) => {
    if (pending) return;
    const digits = hex.replace(/^#/, '');
    const expanded = digits.length === 3 || digits.length === 4
      ? Array.from(digits, (digit) => digit + digit).join('')
      : digits;
    onColorChange(`#${expanded.length === 6 ? `${expanded}ff` : expanded}`);
  };

  return (
    <PopoverPrimitive.Root actionsRef={actionsRef} open={open} triggerId={triggerId} onOpenChange={onOpenChange}>
      {children}
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Positioner className={styles.layerPopoverPositioner} side="left" align="center" sideOffset={12}>
          <PopoverPrimitive.Popup data-slot="layer-popover" className={styles.layerPopover} aria-label={`图层 ${layerName} 面板`}>
            <PopoverPrimitive.Title className={styles.layerPopoverTitle}>图层 {layerName}</PopoverPrimitive.Title>
            {/* Keep the color row during exit; changing the key resets the nested popup. */}
            <PopoverPrimitive.Root key={triggerId}>
              <PopoverPrimitive.Trigger className={styles.layerColorTrigger} disabled={pending} aria-label="编辑图层颜色">
                <span>颜色</span>
                <span className={styles.layerColorSwatch} style={{ borderColor: color.slice(0, 7) }} aria-hidden="true">
                  <span style={{ backgroundColor: color }} />
                </span>
              </PopoverPrimitive.Trigger>
              <PopoverPrimitive.Portal>
                <PopoverPrimitive.Positioner className={styles.layerColorPositioner} side="left" align="start" sideOffset={12}>
                  <PopoverPrimitive.Popup data-slot="layer-color-popover" className={styles.layerColorPopover} aria-label="图层颜色面板">
                    <div className={styles.layerColorHeader}>
                      <PopoverPrimitive.Title className={styles.layerColorTitle}>颜色</PopoverPrimitive.Title>
                      <PopoverPrimitive.Close className={styles.layerColorClose} aria-label="关闭颜色面板">
                        <XIcon size={16} aria-hidden="true" />
                      </PopoverPrimitive.Close>
                    </div>
                    <div className={styles.layerColorControl} role="group" aria-label="图层颜色" aria-disabled={pending} inert={pending}>
                      <HexAlphaColorPicker className={styles.layerColorPicker} color={color} onChange={changeColor} />
                      <label className={styles.brushControl}>
                        <span>HEX</span>
                        <HexColorInput className={styles.layerColorInput} aria-label="Layer Color" color={color} onChange={changeColor} alpha prefixed disabled={pending} />
                      </label>
                    </div>
                  </PopoverPrimitive.Popup>
                </PopoverPrimitive.Positioner>
              </PopoverPrimitive.Portal>
            </PopoverPrimitive.Root>
            <div className={styles.shaderActions}>
              <button
                className={styles.shaderTemplateButton}
                type="button"
                disabled={pending}
                onClick={() => {
                  onOpenChange(false);
                  onOpenTemplateLibrary?.();
                }}
              >
                模板库
              </button>
              <button
                className={styles.shaderEditButton}
                type="button"
                aria-label="Edit WGSL"
                title="Edit WGSL"
                disabled={pending}
                onClick={() => {
                  onOpenChange(false);
                  onEditShader?.();
                }}
              >
                <SquarePenIcon size={16} aria-hidden="true" />
              </button>
            </div>
            <div className={styles.layerPopoverDivider} />
            <button className={styles.layerPopoverAction} type="button" aria-label={enabled ? 'Disable Layer' : 'Enable Layer'} disabled={pending} onClick={onToggleEnabled}>
              {enabled ? 'Disable Layer' : 'Enable Layer'}
            </button>
            <button className={styles.layerPopoverAction} type="button" aria-label="Duplicate Layer" disabled={pending} onClick={onDuplicate}>
              {pending ? 'Duplicating…' : 'Duplicate Layer'}
            </button>
            <button className={styles.layerPopoverAction} type="button" disabled={pending || !canMoveUp} onClick={onMoveUp}>
              上移一层
            </button>
            <button className={styles.layerPopoverAction} type="button" disabled={pending || !canMoveDown} onClick={onMoveDown}>
              下移一层
            </button>
            {error && <div className={styles.layerPopoverError} role="alert">{error}</div>}
            <div className={styles.layerPopoverDivider} />
            {onClearLayer && <button
              className={styles.layerPopoverDelete}
              type="button"
              disabled={pending}
              onClick={onClearLayer}
            >
              清空图层
            </button>}
            <button
              className={styles.layerPopoverDelete}
              type="button"
              disabled={!canDelete}
              aria-label={`Delete Layer ${layerName}`}
              onClick={onDelete}
            >
              Delete Layer
            </button>
          </PopoverPrimitive.Popup>
        </PopoverPrimitive.Positioner>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
