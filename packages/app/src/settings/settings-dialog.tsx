// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { Button } from '@/components/button/Button';
import { DialogBody, DialogClose, DialogContent, DialogHeader, DialogRoot, DialogTitle, type DialogFinalFocus } from '@/components/dialog/Dialog';
import { Status } from '@/components/feedback/Feedback';
import { HelpPopover } from '@/components/help/HelpPopover';
import { SelectionGroup, SelectionGroupItem } from '@/components/selection-group/SelectionGroup';
import { Slider } from '@/components/slider/Slider';
import { Switch } from '@/components/switch/Switch';

import { t } from '../i18n/i18n';
import { isAppLocale, type AppLocale } from '../i18n/locale';
import { DEFAULT_SPEED_SMOOTHING_STRENGTH, MAX_SPEED_SMOOTHING_STRENGTH, SPEED_SMOOTHING_STEP } from '../input/speed-smoothing';
import { DEFAULT_POSITION_SMOOTHING_STRENGTH, MAX_POSITION_SMOOTHING_STRENGTH, POSITION_SMOOTHING_STEP } from '../input/position-smoothing';
import type { AnimationFrameRateSetting, RenderResolutionSetting } from './app-settings';
import { autoRenderQuality } from './app-settings';
import { settingLabel } from './setting-labels';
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
  fingerDrawingEnabled: boolean;
  onFingerDrawingEnabledChange(value: boolean): void;
  holdToEraseEnabled: boolean;
  onHoldToEraseEnabledChange(value: boolean): void;
  devicePixelRatio: number;
  /** The language this page load resolved; picking another one reloads into it. */
  locale: AppLocale;
  /** Resolves after the page reloads; rejects when unsaved work could not be written. */
  onLocaleChange(locale: AppLocale): Promise<void>;
  /** Reads the always-on diagnostics buffers into a downloaded archive. */
  onExportDiagnostics(): void;
  /**
   * Where focus goes when the dialog closes. Entries outside this dialog (the
   * Sidebar menu) name their own trigger; without it the primitive falls back to
   * whatever it last had focused.
   */
  finalFocus?: DialogFinalFocus;
  onOpenChange(open: boolean): void;
}

const frameRateOptions: readonly { value: AnimationFrameRateSetting; label: string }[] = [
  { value: 'off', label: '关闭' },
  { value: '15', label: '15 FPS' },
  { value: '30', label: '30 FPS' },
  { value: '60', label: '60 FPS' },
  { value: 'display', label: '无限制' },
];

/**
 * Each language names itself. These are not messages: translating them would
 * show "Chinese" inside an English interface, which is a step removed from
 * what the reader is choosing.
 */
const languageOptions: readonly { value: AppLocale; label: string }[] = [
  { value: 'zh-CN', label: '中文' },
  { value: 'en', label: 'English' },
];

function formatSmoothingStrength(value: number): string {
  return value === 0 ? '0（关闭）' : String(value);
}

/** How long the export confirmation stays visible, matching the App's status timing. */
const STATUS_VISIBLE_MS = 2200;

export function SettingsDialog({ finalFocus, open, value, onValueChange, renderResolution, onRenderResolutionChange, speedSmoothingStrength, onSpeedSmoothingStrengthChange, positionSmoothingStrength, onPositionSmoothingStrengthChange, fingerDrawingEnabled, onFingerDrawingEnabledChange, holdToEraseEnabled, onHoldToEraseEnabledChange, devicePixelRatio, locale, onLocaleChange, onExportDiagnostics, onOpenChange }: SettingsDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [exported, setExported] = useState(false);
  // Guards against a second pick while the first one is still saving: the page is
  // about to reload, and the group's value cannot move before it does.
  const switchingRef = useRef(false);
  const [languageFailed, setLanguageFailed] = useState(false);
  const selectLanguage = (next: string) => {
    if (!isAppLocale(next) || next === locale || switchingRef.current) return false;
    switchingRef.current = true;
    setLanguageFailed(false);
    void onLocaleChange(next).catch(() => {
      switchingRef.current = false;
      setLanguageFailed(true);
    });
    return true;
  };
  useEffect(() => {
    if (!exported) return;
    const timer = setTimeout(() => setExported(false), STATUS_VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [exported]);
  // Closing the dialog abandons the switch: nothing was saved, and the group must
  // not keep showing the reason for a pick the reader has walked away from.
  useEffect(() => {
    if (open) return;
    switchingRef.current = false;
    setLanguageFailed(false);
  }, [open]);
  const autoResolutionPercent = Number((autoRenderQuality(devicePixelRatio) * 100).toFixed(2));
  const autoPercent = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 }).format(autoResolutionPercent);
  const resolutionOptions = Array.from({ length: 10 }, (_, index) => {
    const percent = (index + 1) * 10;
    const value: RenderResolutionSetting = Math.abs(percent - autoResolutionPercent) < 1 ? 'auto' : String(percent) as RenderResolutionSetting;
    return { value, percent };
  });
  if (!resolutionOptions.some((option) => option.value === 'auto')) {
    resolutionOptions.push({ value: 'auto', percent: autoResolutionPercent });
    resolutionOptions.sort((left, right) => left.percent - right.percent);
  }
  const resolutionIndex = resolutionOptions.findIndex((option) => option.value === renderResolution
    || (renderResolution !== 'auto' && option.percent === Number(renderResolution)));
  const formatResolution = () => renderResolution === 'auto'
    ? `自动（当前 ${autoPercent}%）`
    : `${renderResolution}%`;
  return (
    <DialogRoot open={open} onOpenChange={onOpenChange}>
      <DialogContent
        ref={dialogRef}
        finalFocus={finalFocus}
        centered
        className={styles.popup}
        aria-label="设置"
      >
        <DialogHeader className={styles.header}>
          <DialogTitle>设置</DialogTitle>
          <DialogClose aria-label="关闭设置">
            <X size={18} aria-hidden="true" />
          </DialogClose>
        </DialogHeader>
        {/* The title row and the scroll region are separate rows of the shell: the body
            owns the scroll, so the close affordance never scrolls away. */}
        <DialogBody className={styles.body} role="region" aria-label="设置内容" tabIndex={0}>
          {/* The interface section comes first: the language decides how every
              section below reads, and it is a startup parameter rather than a
              setting — picking one saves and reloads, so the group never shows the
              pick before the page does. */}
          <section className={styles.section} aria-labelledby="settings-interface-heading">
            <h2 id="settings-interface-heading" className={styles.sectionTitle}>{t('settings.interface.title')}</h2>
            <div className={styles.toggleRow}>
              <span className={styles.label} id="settings-language-label">{t('settings.language.title')}</span>
              <SelectionGroup
                aria-labelledby="settings-language-label"
                value={locale}
                onValueChange={selectLanguage}
              >
                {languageOptions.map((option) => <SelectionGroupItem key={option.value} value={option.value}>
                  {option.label}
                </SelectionGroupItem>)}
              </SelectionGroup>
            </div>
            <Status appearance="inline" tone="error" visible={languageFailed}>{t('settings.language.failed')}</Status>
          </section>
          <section className={styles.section} aria-labelledby="settings-rendering-heading">
            <h2 id="settings-rendering-heading" className={styles.sectionTitle}>渲染</h2>
            <Slider
              id="render-resolution"
              label="渲染分辨率"
              value={resolutionIndex}
              min={0}
              max={resolutionOptions.length - 1}
              step={1}
              onValueChange={(index) => onRenderResolutionChange(resolutionOptions[index].value)}
              formatValue={formatResolution}
              formatTick={(index) => resolutionOptions[index].value === 'auto' ? '自动' : resolutionOptions[index].value}
              help={
                <HelpPopover container={dialogRef} label="渲染分辨率说明">
                  越高画面越细腻，也越占性能。自动会按当前设备的屏幕选一个足够清晰、又不至于太吃性能的档位；掉帧或发烫时往下调。
                </HelpPopover>
              }
            />
            <Slider
              id="animation-frame-rate"
              label="动画帧率"
              value={frameRateOptions.findIndex((option) => option.value === value)}
              min={0}
              max={frameRateOptions.length - 1}
              step={1}
              onValueChange={(index) => onValueChange(frameRateOptions[index].value)}
              formatValue={(index) => frameRateOptions[index].label}
              formatTick={(index) => {
                const option = frameRateOptions[index];
                return option.value === 'off' || option.value === 'display' ? option.label : option.value;
              }}
            />
          </section>
          <section className={styles.section} aria-labelledby="settings-input-heading">
            <h2 id="settings-input-heading" className={styles.sectionTitle}>输入</h2>
            <div className={styles.toggleRow}>
              <div className={styles.toggleLabel}>
                <label className={styles.label} htmlFor="finger-drawing-enabled">{settingLabel('fingerDrawing')}</label>
                <HelpPopover container={dialogRef} label={t('setting.helpLabel', settingLabel('fingerDrawing'))}>
                  关闭后，单指触摸画布不再书写，而是平移画布；双指平移与缩放、手写笔和鼠标的操作都不受影响。默认开启。
                </HelpPopover>
              </div>
              <Switch
                id="finger-drawing-enabled"
                checked={fingerDrawingEnabled}
                onChange={(event) => onFingerDrawingEnabledChange(event.currentTarget.checked)}
              />
            </div>
            <div className={styles.toggleRow}>
              <div className={styles.toggleLabel}>
                <label className={styles.label} htmlFor="hold-to-erase-enabled">{settingLabel('holdToErase')}</label>
                <HelpPopover container={dialogRef} label={t('setting.helpLabel', settingLabel('holdToErase'))}>
                  画笔落笔后按住不动约 0.5 秒，这一笔会临时变成橡皮擦，抬起笔后恢复画笔。它只影响当前这一笔，不改变工具栏选择的工具；手写笔、触摸和鼠标都适用。
                </HelpPopover>
              </div>
              <Switch
                id="hold-to-erase-enabled"
                checked={holdToEraseEnabled}
                onChange={(event) => onHoldToEraseEnabledChange(event.currentTarget.checked)}
              />
            </div>
            <Slider
              id="speed-smoothing-strength"
              label="粗细平滑强度"
              value={speedSmoothingStrength}
              min={0}
              max={MAX_SPEED_SMOOTHING_STRENGTH}
              step={SPEED_SMOOTHING_STEP}
              onValueChange={onSpeedSmoothingStrengthChange}
              formatValue={formatSmoothingStrength}
              ariaValueText={speedSmoothingStrength === 0 ? '关闭粗细平滑' : String(speedSmoothingStrength)}
              help={
                <HelpPopover container={dialogRef} label="粗细平滑强度说明">
                  强度越高，笔画粗细变化越平稳，对运笔速度变化的响应也越慢。0 关闭平滑，默认 {DEFAULT_SPEED_SMOOTHING_STRENGTH}。下一笔生效，不平滑笔迹位置。
                </HelpPopover>
              }
            />
            <Slider
              id="position-smoothing-strength"
              label="位置平滑强度"
              value={positionSmoothingStrength}
              min={0}
              max={MAX_POSITION_SMOOTHING_STRENGTH}
              step={POSITION_SMOOTHING_STEP}
              onValueChange={onPositionSmoothingStrengthChange}
              formatValue={formatSmoothingStrength}
              ariaValueText={positionSmoothingStrength === 0 ? '关闭位置平滑' : String(positionSmoothingStrength)}
              help={
                <HelpPopover container={dialogRef} label="位置平滑强度说明">
                  强度越高，越能减少笔迹抖动，但急弯和细小转折更容易被拉平。0 关闭平滑，默认 {DEFAULT_POSITION_SMOOTHING_STRENGTH}。下一笔生效，不影响粗细平滑。
                </HelpPopover>
              }
            />
          </section>
          <section className={styles.section} aria-labelledby="settings-diagnostics-heading">
            <h2 id="settings-diagnostics-heading" className={styles.sectionTitle}>诊断</h2>
            <div className={styles.toggleRow}>
              <div className={styles.toggleLabel}>
                <span className={styles.label} id="diagnostics-log-label">诊断日志</span>
                <HelpPopover container={dialogRef} label="诊断日志说明">
                  导出最近的控制台输出、未捕获的错误和指针输入采样，以及浏览器、画布与版本信息，用于在打不开开发者工具的设备上排查问题。记录一直在后台保留最近一小段，导出只是把它读出来，不会开始新的记录。文件是 zip 压缩的纯文本。
                </HelpPopover>
              </div>
              <Button type="button" aria-describedby="diagnostics-log-label"
                onClick={() => { onExportDiagnostics(); setExported(true); }}
              >
                导出
              </Button>
            </div>
            <Status appearance="inline" tone="success" visible={exported}>诊断日志已下载</Status>
          </section>
        </DialogBody>
      </DialogContent>
    </DialogRoot>
  );
}
