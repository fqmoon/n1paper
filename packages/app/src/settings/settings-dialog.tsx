// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { X } from 'lucide-react';

import { DialogContent } from '@/components/dialog/Dialog';

import type { AnimationFrameRateSetting, RenderResolutionSetting } from './app-settings';
import styles from './settings-dialog.module.css';

export interface SettingsDialogProps {
  open: boolean;
  value: AnimationFrameRateSetting;
  onValueChange(value: AnimationFrameRateSetting): void;
  renderResolution: RenderResolutionSetting;
  onRenderResolutionChange(value: RenderResolutionSetting): void;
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

export function SettingsDialog({ open, value, onValueChange, renderResolution, onRenderResolutionChange, devicePixelRatio, onOpenChange }: SettingsDialogProps) {
  const autoPercent = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 }).format(100 / devicePixelRatio);
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogContent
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
      </DialogContent>
    </DialogPrimitive.Root>
  );
}
