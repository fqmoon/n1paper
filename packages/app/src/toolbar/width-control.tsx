// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { NumericControl } from '../components/numeric-control/NumericControl';
import { t } from '@/i18n/i18n';
import styles from './toolbar.module.css';

interface WidthControlProps {
  value: number;
  /** Returns null when the Layer owning this control is no longer active. */
  getCurrentValue(): number | null;
  onChange(value: number): void;
}

const MIN_WIDTH = 1;
const MAX_WIDTH = 100;
const PIXELS_PER_DOUBLING = 80;

// A stable reference keeps the shared control from treating a re-render as a configuration change.
const normalizeWidth = (next: number) => Math.round(Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, next)));
const normalizeInputWidth = (next: number) => Number.isInteger(next) && next >= MIN_WIDTH && next <= MAX_WIDTH ? next : null;

export function WidthControl({ value, getCurrentValue, onChange }: WidthControlProps) {
  return <NumericControl
    value={value}
    min={MIN_WIDTH}
    max={MAX_WIDTH}
    normalize={normalizeWidth}
    normalizeInput={normalizeInputWidth}
    decimalPlaces={0}
    dragMode="logarithmic"
    dragSensitivity={PIXELS_PER_DOUBLING}
    step={1}
    label={t('toolbar.width.label')}
    editTitle={t('toolbar.width.editTitle')}
    readTitle={() => t('toolbar.width.editTitle')}
    className={styles.widthControl}
    getCurrentValue={getCurrentValue}
    onChange={onChange}
  />;
}
