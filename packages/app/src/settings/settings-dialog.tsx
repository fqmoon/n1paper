// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { Popover as PopoverPrimitive } from '@base-ui/react/popover';
import { CircleHelp, X } from 'lucide-react';
import { useRef } from 'react';

import { DialogContent } from '@/components/dialog/Dialog';

import { DEFAULT_SPEED_SMOOTHING_STRENGTH, MAX_SPEED_SMOOTHING_STRENGTH, SPEED_SMOOTHING_STEP } from '../input/speed-smoothing';
import { DEFAULT_POSITION_SMOOTHING_STRENGTH, MAX_POSITION_SMOOTHING_STRENGTH, POSITION_SMOOTHING_STEP } from '../input/position-smoothing';
import type { AnimationFrameRateSetting, RenderResolutionSetting } from './app-settings';
import styles from './settings-dialog.module.css';

export interface SettingsDialogProps {
  open: boolean;
  value: AnimationFrameRateSetting;
  onValueChange(value: AnimationFrameRateSetting): void;
  renderResolution: RenderResolutionSetting;
  onRenderResolutionChange(value: RenderResolutionSetting): void;
  positionSmoothingStrength: number;
  onPositionSmoothingStrengthChange(value: number): void;
  speedSmoothingStrength: number;
  onSpeedSmoothingStrengthChange(value: number): void;
  devicePixelRatio: number;
  onOpenChange(open: boolean): void;
}

const frameRateOptions: readonly { value: AnimationFrameRateSetting; label: string }[] = [
  { value: 'off', label: '关闭' },
  { value: '15', label: '15 FPS' },
  { value: '30', label: '30 FPS' },
  { value: '60', label: '60 FPS' },
  { value: 'display', label: '跟随显示器' },
];

const renderResolutionOptions: readonly RenderResolutionSetting[] = ['50', '60', '70', '80', '90', '100'];

export function SettingsDialog({ open, value, onValueChange, renderResolution, onRenderResolutionChange, speedSmoothingStrength, onSpeedSmoothingStrengthChange, positionSmoothingStrength, onPositionSmoothingStrengthChange, devicePixelRatio, onOpenChange }: SettingsDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const autoPercent = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 }).format(100 / devicePixelRatio);
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogContent
        ref={dialogRef}
        open={open}
        backdropClassName={styles.backdrop}
        className={styles.popup}
        aria-label="设置"
      >
        <header className={styles.header}>
          <DialogPrimitive.Title className={styles.title}>设置</DialogPrimitive.Title>
          <button className={styles.closeButton} type="button" aria-label="关闭设置" onClick={() => onOpenChange(false)}>
            <X size={18} aria-hidden="true" />
          </button>
        </header>
        <section className={styles.section} aria-labelledby="settings-rendering-heading">
          <h2 id="settings-rendering-heading" className={styles.sectionTitle}>渲染</h2>
          <div className={styles.field}>
            <label htmlFor="render-resolution">渲染分辨率</label>
            <select
              id="render-resolution"
              value={renderResolution}
              onChange={(event) => onRenderResolutionChange(event.currentTarget.value as RenderResolutionSetting)}
            >
              <option value="auto">自动（当前 {autoPercent}%）</option>
              {renderResolutionOptions.map((option) => (
                <option key={option} value={option}>{option}%</option>
              ))}
            </select>
          </div>
          <div className={styles.field}>
            <label htmlFor="animation-frame-rate">动画帧率</label>
            <select
              id="animation-frame-rate"
              value={value}
              onChange={(event) => onValueChange(event.currentTarget.value as AnimationFrameRateSetting)}
            >
              {frameRateOptions.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </div>
        </section>
        <section className={styles.section} aria-labelledby="settings-input-heading">
          <h2 id="settings-input-heading" className={styles.sectionTitle}>输入</h2>
          <div className={styles.field}>
            <div className={styles.sliderHeader}>
              <div className={styles.labelWithHelp}>
                <label htmlFor="speed-smoothing-strength">粗细平滑强度</label>
                <PopoverPrimitive.Root>
                  <PopoverPrimitive.Trigger
                    className={styles.helpButton}
                    aria-label="粗细平滑强度说明"
                    openOnHover
                    closeDelay={150}
                  >
                    <CircleHelp size={16} aria-hidden="true" />
                  </PopoverPrimitive.Trigger>
                  <PopoverPrimitive.Portal container={dialogRef} className={styles.helpPortal}>
                    <PopoverPrimitive.Positioner className={styles.helpPositioner} side="top" sideOffset={8}>
                      <PopoverPrimitive.Popup className={styles.helpPopup} aria-label="粗细平滑强度说明">
                        <PopoverPrimitive.Description className={styles.description}>
                          强度越高，笔画粗细变化越平稳，对运笔速度变化的响应也越慢。0 关闭平滑，默认 {DEFAULT_SPEED_SMOOTHING_STRENGTH}。下一笔生效，不平滑笔迹位置。
                        </PopoverPrimitive.Description>
                      </PopoverPrimitive.Popup>
                    </PopoverPrimitive.Positioner>
                  </PopoverPrimitive.Portal>
                </PopoverPrimitive.Root>
              </div>
              <output htmlFor="speed-smoothing-strength">{speedSmoothingStrength === 0 ? '0（关闭）' : speedSmoothingStrength}</output>
            </div>
            <input
              id="speed-smoothing-strength"
              className={styles.slider}
              type="range"
              min={0}
              max={MAX_SPEED_SMOOTHING_STRENGTH}
              step={SPEED_SMOOTHING_STEP}
              value={speedSmoothingStrength}
              list="speed-smoothing-ticks"
              aria-valuetext={speedSmoothingStrength === 0 ? '关闭粗细平滑' : String(speedSmoothingStrength)}
              onChange={(event) => onSpeedSmoothingStrengthChange(Number(event.currentTarget.value))}
            />
            <datalist id="speed-smoothing-ticks">
              {Array.from({ length: MAX_SPEED_SMOOTHING_STRENGTH / SPEED_SMOOTHING_STEP + 1 }, (_, i) => i * SPEED_SMOOTHING_STEP).map((strength) => (
                <option key={strength} value={strength} />
              ))}
            </datalist>
            <div className={styles.ticks} aria-hidden="true">
              {Array.from({ length: MAX_SPEED_SMOOTHING_STRENGTH / SPEED_SMOOTHING_STEP + 1 }, (_, i) => i * SPEED_SMOOTHING_STEP).map((strength) => (
                <span key={strength}>{strength}</span>
              ))}
            </div>
          </div>
          <div className={styles.field}>
            <div className={styles.sliderHeader}>
              <div className={styles.labelWithHelp}>
                <label htmlFor="position-smoothing-strength">位置平滑强度</label>
                <PopoverPrimitive.Root>
                  <PopoverPrimitive.Trigger
                    className={styles.helpButton}
                    aria-label="位置平滑强度说明"
                    openOnHover
                    closeDelay={150}
                  >
                    <CircleHelp size={16} aria-hidden="true" />
                  </PopoverPrimitive.Trigger>
                  <PopoverPrimitive.Portal container={dialogRef} className={styles.helpPortal}>
                    <PopoverPrimitive.Positioner className={styles.helpPositioner} side="top" sideOffset={8}>
                      <PopoverPrimitive.Popup className={styles.helpPopup} aria-label="位置平滑强度说明">
                        <PopoverPrimitive.Description className={styles.description}>
                          强度越高，越能减少笔迹抖动，但急弯和细小转折更容易被拉平。0 关闭平滑，默认 {DEFAULT_POSITION_SMOOTHING_STRENGTH}。下一笔生效，不影响粗细平滑。
                        </PopoverPrimitive.Description>
                      </PopoverPrimitive.Popup>
                    </PopoverPrimitive.Positioner>
                  </PopoverPrimitive.Portal>
                </PopoverPrimitive.Root>
              </div>
              <output htmlFor="position-smoothing-strength">{positionSmoothingStrength === 0 ? '0（关闭）' : positionSmoothingStrength}</output>
            </div>
            <input
              id="position-smoothing-strength"
              className={styles.slider}
              type="range"
              min={0}
              max={MAX_POSITION_SMOOTHING_STRENGTH}
              step={POSITION_SMOOTHING_STEP}
              value={positionSmoothingStrength}
              list="position-smoothing-ticks"
              aria-valuetext={positionSmoothingStrength === 0 ? '关闭位置平滑' : String(positionSmoothingStrength)}
              onChange={(event) => onPositionSmoothingStrengthChange(Number(event.currentTarget.value))}
            />
            <datalist id="position-smoothing-ticks">
              {Array.from({ length: MAX_POSITION_SMOOTHING_STRENGTH / POSITION_SMOOTHING_STEP + 1 }, (_, i) => i * POSITION_SMOOTHING_STEP).map((strength) => (
                <option key={strength} value={strength} />
              ))}
            </datalist>
            <div className={styles.ticks} aria-hidden="true">
              {Array.from({ length: MAX_POSITION_SMOOTHING_STRENGTH / POSITION_SMOOTHING_STEP + 1 }, (_, i) => i * POSITION_SMOOTHING_STEP).map((strength) => (
                <span key={strength}>{strength}</span>
              ))}
            </div>
          </div>
        </section>
      </DialogContent>
    </DialogPrimitive.Root>
  );
}
