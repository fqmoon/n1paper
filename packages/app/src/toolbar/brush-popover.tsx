// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Popover as PopoverPrimitive } from '@base-ui/react/popover';
import { SquarePenIcon, XIcon } from 'lucide-react';
import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { hexToU32RGBA } from 'n1paper';
import { HexAlphaColorPicker, HexColorInput } from 'react-colorful';

import type { LayerStripPaper } from './layer-rail';
import styles from './toolbar.module.css';

export interface BrushPopoverProps {
  paper: LayerStripPaper;
  children: ReactNode;
  open: boolean;
  onOpenChange(open: boolean): void;
  canInteract(): boolean;
  onBeforeMaterialMutation?(): void;
  onEditShader?(): void;
  onOpenTemplateLibrary?(): void;
}

export function BrushPopover({ paper, children, open, onOpenChange, canInteract, onBeforeMaterialMutation, onEditShader, onOpenTemplateLibrary }: BrushPopoverProps) {
  const subscribe = useCallback((notify: () => void) => {
    paper.addEventListener('contentchange', notify);
    paper.addEventListener('viewchange', notify);
    return () => {
      paper.removeEventListener('contentchange', notify);
      paper.removeEventListener('viewchange', notify);
    };
  }, [paper]);
  const getSnapshot = useCallback(() => `${paper.layers.active.id}:${paper.layers.active.getColor()}`, [paper]);
  useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const activeLayerId = paper.layers.active.id;
  const color = `#${paper.layers.active.getColor().toString(16).padStart(8, '0')}`;
  const pending = !canInteract();
  const [error, setError] = useState('');
  useEffect(() => { setError(''); }, [paper, activeLayerId]);
  const changeColor = (hex: string) => {
    // A detached picker must not write its previous layer's color to a new target.
    if (!open || !canInteract() || paper.layers.active.id !== activeLayerId) return;
    const digits = hex.replace(/^#/, '');
    const expanded = digits.length === 3 || digits.length === 4
      ? Array.from(digits, (digit) => digit + digit).join('') : digits;
    setError('');
    try {
      onBeforeMaterialMutation?.();
      paper.layers.active.setColor(hexToU32RGBA(`#${expanded.length === 6 ? `${expanded}ff` : expanded}`));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  };

  return <PopoverPrimitive.Root open={open} onOpenChange={onOpenChange}>
    {children}
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Positioner className={styles.layerPopoverPositioner} side="top" align="center" sideOffset={12}>
        <PopoverPrimitive.Popup data-slot="brush-popover" className={styles.layerPopover} aria-label="画笔面板">
          <PopoverPrimitive.Title className={styles.layerPopoverTitle}>画笔</PopoverPrimitive.Title>
          {/* Keep the color row during exit; changing the key resets the nested popup. */}
          <PopoverPrimitive.Root key={`${open}:${activeLayerId}`}>
            <PopoverPrimitive.Trigger className={styles.layerColorTrigger} disabled={pending} aria-label="编辑图层颜色">
              <span>颜色</span>
              <span className={styles.layerColorSwatch} style={{ borderColor: color.slice(0, 7) }} aria-hidden="true">
                <span style={{ backgroundColor: color }} />
              </span>
            </PopoverPrimitive.Trigger>
            <PopoverPrimitive.Portal>
              <PopoverPrimitive.Positioner className={styles.layerColorPositioner} side="top" align="start" sideOffset={12}>
                <PopoverPrimitive.Popup data-slot="layer-color-popover" className={styles.layerColorPopover} aria-label="图层颜色面板">
                  <div className={styles.layerColorHeader}>
                    <PopoverPrimitive.Title className={styles.layerColorTitle}>颜色</PopoverPrimitive.Title>
                    <PopoverPrimitive.Close className={styles.layerColorClose} aria-label="关闭颜色面板">
                      <XIcon size={16} aria-hidden="true" />
                    </PopoverPrimitive.Close>
                  </div>
                  <div className={styles.layerColorControl} role="group" aria-label="图层颜色" aria-disabled={pending} inert={pending}>
                    <HexAlphaColorPicker
                      className={styles.layerColorPicker}
                      color={color}
                      onChange={changeColor}
                      onPointerDown={(event) => {
                        // Keep the release and click inside the picker when dragging outside its Portal.
                        // Capture is released automatically on pointerup/pointercancel.
                        if (event.button === 0 && event.isPrimary) {
                          event.currentTarget.setPointerCapture(event.pointerId);
                        }
                      }}
                    />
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
          {error && <div className={styles.layerPopoverError} role="alert">{error}</div>}
        </PopoverPrimitive.Popup>
      </PopoverPrimitive.Positioner>
    </PopoverPrimitive.Portal>
  </PopoverPrimitive.Root>;
}
