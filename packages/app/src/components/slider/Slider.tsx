// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type { ReactNode } from 'react';

import styles from './Slider.module.css';

export interface SliderProps {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onValueChange(value: number): void;
  formatValue?(value: number): string;
  formatTick?(value: number): string;
  ariaValueText?: string;
  help?: ReactNode;
}

/** A controlled range with a current-value label and equally spaced discrete ticks. */
export function Slider({ id, label, value, min, max, step, onValueChange, formatValue = String, formatTick = String, ariaValueText, help }: SliderProps) {
  const ticks = Array.from({ length: Math.floor((max - min) / step) + 1 }, (_, index) => min + index * step);
  const ticksId = `${id}-ticks`;
  const valueText = formatValue(value);

  return (
    <div className={styles.field}>
      <div className={styles.header}>
        <div className={styles.labelWithHelp}>
          <label htmlFor={id}>{label}</label>
          {help}
        </div>
        <output htmlFor={id}>{valueText}</output>
      </div>
      <input
        id={id}
        className={styles.slider}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        list={ticksId}
        aria-valuetext={ariaValueText ?? valueText}
        onChange={(event) => onValueChange(Number(event.currentTarget.value))}
      />
      <datalist id={ticksId}>
        {ticks.map((tick) => <option key={tick} value={tick} />)}
      </datalist>
      <div className={styles.ticks} aria-hidden="true">
        {ticks.map((tick) => <span key={tick}>{formatTick(tick)}</span>)}
      </div>
    </div>
  );
}
