// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { X } from 'lucide-react';

import { DialogContent } from '@/components/dialog/Dialog';

import type { AnimationFrameRateSetting } from './app-settings';
import styles from './settings-dialog.module.css';

export interface SettingsDialogProps {
  open: boolean;
  value: AnimationFrameRateSetting;
  onValueChange(value: AnimationFrameRateSetting): void;
  onOpenChange(open: boolean): void;
}

const frameRateOptions: readonly { value: AnimationFrameRateSetting; label: string }[] = [
  { value: 'off', label: '关闭' },
  { value: '15', label: '15 FPS' },
  { value: '30', label: '30 FPS' },
  { value: '60', label: '60 FPS' },
  { value: 'display', label: '跟随显示器' },
];

export function SettingsDialog({ open, value, onValueChange, onOpenChange }: SettingsDialogProps) {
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
