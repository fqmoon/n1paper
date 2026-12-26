// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { Button } from '@/components/button/Button';
import { DialogBody, DialogClose, DialogContent, DialogHeader, DialogRoot, DialogTitle, type DialogFinalFocus } from '@/components/dialog/Dialog';
import { Status } from '@/components/feedback/Feedback';
import { FieldLabel } from '@/components/field-label/FieldLabel';
import { SelectionGroup, SelectionGroupItem } from '@/components/selection-group/SelectionGroup';
import { Slider } from '@/components/slider/Slider';
import { Switch } from '@/components/switch/Switch';

import { currentLocale, t } from '../i18n/i18n';
import type { TextMessageKey } from '../i18n/messages';
import { isAppLocale, type AppLocale } from '../i18n/locale';
import type { PersistentStorageStatus, StorageStatus } from '../storage/persistent-storage';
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
  /** Live browser storage readout, refreshed by the host whenever the dialog opens. */
  storageStatus?: StorageStatus | null;
  /** Asks the browser for persistent storage; the host refreshes the readout and returns the outcome. */
  onGrantStorage?: () => Promise<PersistentStorageStatus>;
  /**
   * Where focus goes when the dialog closes. Entries outside this dialog (the
   * Sidebar menu) name their own trigger; without it the primitive falls back to
   * whatever it last had focused.
   */
  finalFocus?: DialogFinalFocus;
  onOpenChange(open: boolean): void;
}

/**
 * The frame rate choices, in the order the slider steps through them. Only the
 * first and the last are named; the numbers between them are read as they are.
 */
const frameRateValues: readonly AnimationFrameRateSetting[] = ['off', '15', '30', '60', 'display'];

/**
 * Each language names itself. Both message tables keep the same word for each
 * option: translating them would show "Chinese" inside an English interface,
 * which is a step removed from what the reader is choosing.
 */
const languageOptions: readonly { value: AppLocale; label: TextMessageKey }[] = [
  { value: 'zh-CN', label: 'settings.language.zh' },
  { value: 'en', label: 'settings.language.en' },
];

/**
 * Bytes in the largest unit that keeps the number readable. The unit symbols are
 * not words, so both languages print the same suffix.
 */
function formatBytes(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const text = unit === 0
    ? new Intl.NumberFormat(currentLocale(), { maximumFractionDigits: 0 }).format(value)
    : new Intl.NumberFormat(currentLocale(), { maximumFractionDigits: 1 }).format(value);
  return `${text} ${units[unit]}`;
}

/** How long the export confirmation stays visible, matching the App's status timing. */
const STATUS_VISIBLE_MS = 2200;

export function SettingsDialog({ finalFocus, open, value, onValueChange, renderResolution, onRenderResolutionChange, speedSmoothingStrength, onSpeedSmoothingStrengthChange, positionSmoothingStrength, onPositionSmoothingStrengthChange, fingerDrawingEnabled, onFingerDrawingEnabledChange, holdToEraseEnabled, onHoldToEraseEnabledChange, devicePixelRatio, locale, onLocaleChange, onExportDiagnostics, storageStatus = null, onGrantStorage, onOpenChange }: SettingsDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [exported, setExported] = useState(false);
  // The grant button reports its outcome with the same transient line as the
  // diagnostics export; the persistent readout above it stays the lasting state.
  const [granting, setGranting] = useState(false);
  const [grantResult, setGrantResult] = useState<PersistentStorageStatus | null>(null);
  // Each open/close starts a new session: a request that finishes after the dialog
  // was closed belongs to the abandoned one and must not surface in the next open.
  const grantSessionRef = useRef(0);
  const grantStorage = async () => {
    if (!onGrantStorage || granting) return;
    const session = grantSessionRef.current;
    setGranting(true);
    setGrantResult(null);
    let result: PersistentStorageStatus;
    try {
      result = await onGrantStorage();
    } catch (error) {
      console.warn('Persistent storage grant failed', error);
      result = 'denied';
    }
    if (grantSessionRef.current !== session) return;
    setGrantResult(result);
    setGranting(false);
  };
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
  useEffect(() => {
    if (grantResult === null) return;
    const timer = setTimeout(() => setGrantResult(null), STATUS_VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [grantResult]);
  // Closing the dialog abandons the switch: nothing was saved, and the group must
  // not keep showing the reason for a pick the reader has walked away from. The
  // grant session resets on both ends so a reopened dialog starts clean.
  useEffect(() => {
    grantSessionRef.current += 1;
    setGrantResult(null);
    setGranting(false);
    if (open) return;
    switchingRef.current = false;
    setLanguageFailed(false);
  }, [open]);
  const autoResolutionPercent = Number((autoRenderQuality(devicePixelRatio) * 100).toFixed(2));
  // The formatting locale is the page's language, not the group's displayed value:
  // a pick that has not reloaded yet must not reword the numbers around it.
  const autoPercent = new Intl.NumberFormat(currentLocale(), { maximumFractionDigits: 2 }).format(autoResolutionPercent);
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
  // Names and readouts are resolved per render, never at module scope: the language
  // is a startup parameter, and a module-level `t()` would freeze the language of
  // whichever import happened to run first.
  const renderResolutionName = t('setting.renderResolution.label');
  const speedSmoothingName = t('setting.speedSmoothing.label');
  const positionSmoothingName = t('setting.positionSmoothing.label');
  const diagnosticsLogName = t('setting.diagnosticsLog.label');
  const storagePersistenceName = t('setting.storagePersistence.label');
  const storageUsageName = t('setting.storageUsage.label');
  const storagePersistenceText = storageStatus === null
    ? t('setting.storagePersistence.pending')
    : t(`setting.storagePersistence.${storageStatus.persistence}`);
  const storageUsageText = storageStatus?.usage == null
    ? t('setting.storageUsage.unavailable')
    : formatBytes(storageStatus.usage);
  const formatResolution = () => renderResolution === 'auto'
    ? t('setting.renderResolution.autoCurrent', autoPercent)
    : `${renderResolution}%`;
  const frameRateName = (rate: AnimationFrameRateSetting) => rate === 'off'
    ? t('setting.frameRate.off')
    : rate === 'display' ? t('setting.frameRate.unlimited') : `${rate} FPS`;
  const frameRateTick = (rate: AnimationFrameRateSetting) => rate === '15' || rate === '30' || rate === '60'
    ? rate
    : frameRateName(rate);
  const formatStrength = (strength: number) => strength === 0
    ? t('setting.smoothingStrength.zero')
    : String(strength);
  return (
    <DialogRoot open={open} onOpenChange={onOpenChange}>
      <DialogContent
        ref={dialogRef}
        finalFocus={finalFocus}
        centered
        className={styles.popup}
        aria-label={t('settings.title')}
      >
        <DialogHeader className={styles.header}>
          <DialogTitle>{t('settings.title')}</DialogTitle>
          <DialogClose aria-label={t('settings.close')}>
            <X size={18} aria-hidden="true" />
          </DialogClose>
        </DialogHeader>
        {/* The title row and the scroll region are separate rows of the shell: the body
            owns the scroll, so the close affordance never scrolls away. */}
        <DialogBody className={styles.body} role="region" aria-label={t('settings.body')} tabIndex={0}>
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
                  {t(option.label)}
                </SelectionGroupItem>)}
              </SelectionGroup>
            </div>
            <Status appearance="inline" tone="error" visible={languageFailed}>{t('settings.language.failed')}</Status>
          </section>
          <section className={styles.section} aria-labelledby="settings-storage-heading">
            <h2 id="settings-storage-heading" className={styles.sectionTitle}>{t('settings.section.storage')}</h2>
            <div className={styles.toggleRow}>
              <div className={styles.toggleLabel}>
                <FieldLabel
                  id="storage-persistence-label"
                  className={styles.label}
                  help={{
                    container: dialogRef,
                    label: t('setting.helpLabel', storagePersistenceName),
                    content: t('setting.storagePersistence.help'),
                  }}
                >{storagePersistenceName}</FieldLabel>
              </div>
              <Button id="storage-persistence-grant" type="button" aria-describedby="storage-persistence-label"
                disabled={storageStatus?.persistence !== 'denied' || granting || !onGrantStorage}
                onClick={() => { void grantStorage(); }}
              >
                {t('setting.storagePersistence.grant')}
              </Button>
            </div>
            <span className={styles.value} data-slot="storage-persistence">{storagePersistenceText}</span>
            <Status appearance="inline" tone={grantResult === 'granted' ? 'success' : 'warning'} visible={grantResult !== null}>
              {grantResult === 'granted'
                ? t('setting.storagePersistence.grantedFeedback')
                : grantResult === 'unsupported'
                  ? t('setting.storagePersistence.unsupported')
                  : t('setting.storagePersistence.deniedFeedback')}
            </Status>
            <div className={styles.readoutRow}>
              <span className={styles.label}>{storageUsageName}</span>
              <span className={styles.value} data-slot="storage-usage">{storageUsageText}</span>
            </div>
          </section>
          <section className={styles.section} aria-labelledby="settings-rendering-heading">
            <h2 id="settings-rendering-heading" className={styles.sectionTitle}>{t('settings.section.rendering')}</h2>
            <Slider
              id="render-resolution"
              label={renderResolutionName}
              value={resolutionIndex}
              min={0}
              max={resolutionOptions.length - 1}
              step={1}
              onValueChange={(index) => onRenderResolutionChange(resolutionOptions[index].value)}
              formatValue={formatResolution}
              formatTick={(index) => resolutionOptions[index].value === 'auto' ? t('setting.renderResolution.auto') : resolutionOptions[index].value}
              help={{
                container: dialogRef,
                label: t('setting.helpLabel', renderResolutionName),
                content: t('setting.renderResolution.help'),
              }}
            />
            <Slider
              id="animation-frame-rate"
              label={t('setting.frameRate.label')}
              value={frameRateValues.indexOf(value)}
              min={0}
              max={frameRateValues.length - 1}
              step={1}
              onValueChange={(index) => onValueChange(frameRateValues[index])}
              formatValue={(index) => frameRateName(frameRateValues[index])}
              formatTick={(index) => frameRateTick(frameRateValues[index])}
            />
          </section>
          <section className={styles.section} aria-labelledby="settings-input-heading">
            <h2 id="settings-input-heading" className={styles.sectionTitle}>{t('settings.section.input')}</h2>
            <div className={styles.toggleRow}>
              <div className={styles.toggleLabel}>
                <FieldLabel
                  id="finger-drawing-enabled-label"
                  className={styles.label}
                  help={{
                    container: dialogRef,
                    label: t('setting.helpLabel', settingLabel('fingerDrawing')),
                    content: t('setting.fingerDrawing.help'),
                  }}
                >{settingLabel('fingerDrawing')}</FieldLabel>
              </div>
              <Switch
                id="finger-drawing-enabled"
                aria-labelledby="finger-drawing-enabled-label"
                checked={fingerDrawingEnabled}
                onChange={(event) => onFingerDrawingEnabledChange(event.currentTarget.checked)}
              />
            </div>
            <div className={styles.toggleRow}>
              <div className={styles.toggleLabel}>
                <FieldLabel
                  id="hold-to-erase-enabled-label"
                  className={styles.label}
                  help={{
                    container: dialogRef,
                    label: t('setting.helpLabel', settingLabel('holdToErase')),
                    content: t('setting.holdToErase.help'),
                  }}
                >{settingLabel('holdToErase')}</FieldLabel>
              </div>
              <Switch
                id="hold-to-erase-enabled"
                aria-labelledby="hold-to-erase-enabled-label"
                checked={holdToEraseEnabled}
                onChange={(event) => onHoldToEraseEnabledChange(event.currentTarget.checked)}
              />
            </div>
            <Slider
              id="speed-smoothing-strength"
              label={speedSmoothingName}
              value={speedSmoothingStrength}
              min={0}
              max={MAX_SPEED_SMOOTHING_STRENGTH}
              step={SPEED_SMOOTHING_STEP}
              onValueChange={onSpeedSmoothingStrengthChange}
              formatValue={formatStrength}
              ariaValueText={speedSmoothingStrength === 0 ? t('setting.speedSmoothing.offValue') : String(speedSmoothingStrength)}
              help={{
                container: dialogRef,
                label: t('setting.helpLabel', speedSmoothingName),
                content: t('setting.speedSmoothing.help', DEFAULT_SPEED_SMOOTHING_STRENGTH),
              }}
            />
            <Slider
              id="position-smoothing-strength"
              label={positionSmoothingName}
              value={positionSmoothingStrength}
              min={0}
              max={MAX_POSITION_SMOOTHING_STRENGTH}
              step={POSITION_SMOOTHING_STEP}
              onValueChange={onPositionSmoothingStrengthChange}
              formatValue={formatStrength}
              ariaValueText={positionSmoothingStrength === 0 ? t('setting.positionSmoothing.offValue') : String(positionSmoothingStrength)}
              help={{
                container: dialogRef,
                label: t('setting.helpLabel', positionSmoothingName),
                content: t('setting.positionSmoothing.help', DEFAULT_POSITION_SMOOTHING_STRENGTH),
              }}
            />
          </section>
          <section className={styles.section} aria-labelledby="settings-diagnostics-heading">
            <h2 id="settings-diagnostics-heading" className={styles.sectionTitle}>{t('settings.section.diagnostics')}</h2>
            <div className={styles.toggleRow}>
              <div className={styles.toggleLabel}>
                <FieldLabel
                  id="diagnostics-log-label"
                  className={styles.label}
                  help={{
                    container: dialogRef,
                    label: t('setting.helpLabel', diagnosticsLogName),
                    content: t('setting.diagnosticsLog.help'),
                  }}
                >{diagnosticsLogName}</FieldLabel>
              </div>
              <Button type="button" aria-describedby="diagnostics-log-label"
                onClick={() => { onExportDiagnostics(); setExported(true); }}
              >
                {t('setting.diagnosticsLog.export')}
              </Button>
            </div>
            <Status appearance="inline" tone="success" visible={exported}>{t('setting.diagnosticsLog.exported')}</Status>
          </section>
        </DialogBody>
      </DialogContent>
    </DialogRoot>
  );
}
