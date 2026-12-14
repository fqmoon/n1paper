// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { useId } from 'react';
import type { PaperShaderParameterWarning } from 'n1paper';

import { Button } from '../components/button/Button';
import { Notice } from '../components/feedback/Feedback';
import { t } from '@/i18n/i18n';
import type { TextMessageKey } from '@/i18n/messages';
import styles from './shader-parameter-recovery-notice.module.css';

/** One Layer's persisted-parameter recovery reports, numbered by display order. */
export interface ShaderParameterWarningGroup {
  readonly layerNumber: number;
  readonly warnings: readonly PaperShaderParameterWarning[];
}

/**
 * Attaches the Paper's own Layer numbering to the recovery warnings. A warning
 * for a Layer that is no longer part of the Paper has no number to show and is
 * dropped instead of inventing one.
 */
export function groupShaderParameterWarnings(
  layers: readonly { readonly id: string }[],
  warnings: readonly PaperShaderParameterWarning[] | undefined,
): readonly ShaderParameterWarningGroup[] {
  if (!warnings || warnings.length === 0) return [];
  const layerNumbers = new Map<string, number>();
  layers.forEach((layer, index) => {
    if (!layerNumbers.has(layer.id)) layerNumbers.set(layer.id, index);
  });
  const groups = new Map<number, PaperShaderParameterWarning[]>();
  for (const warning of warnings) {
    const layerNumber = layerNumbers.get(warning.layerId);
    if (layerNumber === undefined) continue;
    const group = groups.get(layerNumber);
    if (group) group.push(warning);
    else groups.set(layerNumber, [warning]);
  }
  return [...groups.entries()]
    .sort(([left], [right]) => left - right)
    .map(([layerNumber, items]) => ({ layerNumber, warnings: Object.freeze(items) }));
}

interface RecoveryDescription {
  /** What happened to the saved value, independent of the SDK message wording. */
  readonly action: TextMessageKey;
  /** Why, in the App's own words rather than the SDK's. */
  readonly reason: TextMessageKey;
  /** The SDK's specific detail, kept for locating the offending value. */
  readonly detail: string | null;
}

/**
 * The SDK reports in English; the notice explains the outcome itself and only
 * keeps the per-parameter detail that helps find the saved value.
 */
function describeRecovery(warning: PaperShaderParameterWarning): RecoveryDescription {
  switch (warning.code) {
    case 'invalid-values': return {
      action: 'notice.shaderParameters.action.groupDefaults',
      reason: 'notice.shaderParameters.reason.invalidValues',
      detail: null,
    };
    case 'invalid-name': return {
      action: 'notice.shaderParameters.action.ignored',
      reason: 'notice.shaderParameters.reason.invalidName',
      detail: null,
    };
    case 'unknown-parameter': return {
      action: 'notice.shaderParameters.action.ignored',
      reason: 'notice.shaderParameters.reason.unknownParameter',
      detail: null,
    };
    case 'invalid-value': return {
      action: 'notice.shaderParameters.action.defaultValue',
      reason: 'notice.shaderParameters.reason.invalidValue',
      detail: warning.message,
    };
  }
}

interface ShaderParameterRecoveryNoticeProps {
  readonly groups: readonly ShaderParameterWarningGroup[];
  readonly expanded: boolean;
  onToggleDetails(): void;
  onDismiss(): void;
}

/**
 * Non-blocking summary of the persisted Shader parameters recovered while
 * loading. Details stay behind an explicit disclosure so a large recovery
 * report cannot cover the drawing area; the owner keeps open/closed state.
 */
export function ShaderParameterRecoveryNotice({
  groups, expanded, onToggleDetails, onDismiss,
}: ShaderParameterRecoveryNoticeProps) {
  const detailsId = useId();
  const warningCount = groups.reduce((total, group) => total + group.warnings.length, 0);
  return (
    <Notice
      data-slot="paper-shader-parameter-warning"
      tone="warning"
      dismissLabel={t('notice.dismiss')}
      dismissAriaLabel={t('notice.shaderParameters.close')}
      onDismiss={onDismiss}
    >
      <div className={styles.summary}>
        <span>{t('notice.shaderParameters.summary', groups.length, warningCount)}</span>
        <Button
          variant="ghost"
          size="stretch"
          type="button"
          className={styles.toggle}
          aria-expanded={expanded}
          aria-controls={detailsId}
          onClick={onToggleDetails}
        >
          {t('notice.shaderParameters.toggle', expanded)}
        </Button>
      </div>
      {/* Kept mounted so the disclosure keeps an existing `aria-controls` target. */}
      <ul id={detailsId} className={styles.details} hidden={!expanded} tabIndex={0} aria-label={t('notice.shaderParameters.details')}>
        {groups.map((group) => <li key={group.layerNumber} className={styles.layer}>
          <span className={styles.layerTitle}>Layer {group.layerNumber}</span>
          <ul className={styles.items}>
            {group.warnings.map((warning, index) => {
              const recovery = describeRecovery(warning);
              return <li key={`${warning.code}:${warning.parameterName ?? ''}:${index}`}>
                <span className={styles.action}>{t(recovery.action)}</span>{' '}
                {warning.parameterName !== null
                  && <><span className={styles.parameter}>{warning.parameterName}</span>
                    {t('notice.shaderParameters.parameterSeparator')}</>}
                {t(recovery.reason)}
                {/* The SDK detail stays in its original language; only the brackets follow the reader. */}
                {recovery.detail !== null && <>{t('notice.shaderParameters.detailOpen')}<span lang="en">{recovery.detail}</span>{t('notice.shaderParameters.detailClose')}</>}
              </li>;
            })}
          </ul>
        </li>)}
      </ul>
    </Notice>
  );
}
