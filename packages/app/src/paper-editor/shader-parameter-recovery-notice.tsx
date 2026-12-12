// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { useId } from 'react';
import type { PaperShaderParameterWarning } from 'n1paper';

import { Button } from '../components/button/Button';
import { Notice } from '../components/feedback/Feedback';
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
  readonly action: string;
  /** The reason in the App's own language. */
  readonly reason: string;
  /** The SDK's specific detail, kept for locating the offending value. */
  readonly detail: string | null;
}

/**
 * The SDK reports in English; the notice explains the outcome itself and only
 * keeps the per-parameter detail that helps find the saved value.
 */
function describeRecovery(warning: PaperShaderParameterWarning): RecoveryDescription {
  switch (warning.code) {
    case 'invalid-values': return { action: '整组已用默认值', reason: '保存的参数集合无效。', detail: null };
    case 'invalid-name': return { action: '已忽略', reason: '参数名不合法。', detail: null };
    case 'unknown-parameter': return { action: '已忽略', reason: '当前 Shader 未声明该参数。', detail: null };
    case 'invalid-value': return { action: '已用默认值', reason: '保存的取值无效。', detail: warning.message };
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
      dismissLabel="关闭"
      dismissAriaLabel="关闭 Shader 参数恢复提示"
      onDismiss={onDismiss}
    >
      <div className={styles.summary}>
        <span>
          部分图层保存的 Shader 参数无法恢复，已忽略无效项或改用默认值（{groups.length} 个图层，共 {warningCount} 项）。
        </span>
        <Button
          variant="ghost"
          size="stretch"
          type="button"
          className={styles.toggle}
          aria-expanded={expanded}
          aria-controls={detailsId}
          onClick={onToggleDetails}
        >
          {expanded ? '收起详情' : '查看详情'}
        </Button>
      </div>
      {/* Kept mounted so the disclosure keeps an existing `aria-controls` target. */}
      <ul id={detailsId} className={styles.details} hidden={!expanded} tabIndex={0} aria-label="Shader 参数恢复详情">
        {groups.map((group) => <li key={group.layerNumber} className={styles.layer}>
          <span className={styles.layerTitle}>Layer {group.layerNumber}</span>
          <ul className={styles.items}>
            {group.warnings.map((warning, index) => {
              const recovery = describeRecovery(warning);
              return <li key={`${warning.code}:${warning.parameterName ?? ''}:${index}`}>
                <span className={styles.action}>{recovery.action}</span>{' '}
                {warning.parameterName !== null
                  && <><span className={styles.parameter}>{warning.parameterName}</span>：</>}
                {recovery.reason}
                {/* The SDK detail stays in its original language. */}
                {recovery.detail !== null && <>（<span lang="en">{recovery.detail}</span>）</>}
              </li>;
            })}
          </ul>
        </li>)}
      </ul>
    </Notice>
  );
}
