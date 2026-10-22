// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Slider as BaseSlider } from '@base-ui/react/slider';
import clsx from 'clsx';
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
  /** Compact toolbar layout without discrete tick labels. */
  appearance?: 'default' | 'compact';
}

/** A controlled range with a current-value label and optional discrete ticks. */
export function Slider({ id, label, value, min, max, step, onValueChange, formatValue = String, formatTick = String, ariaValueText, help, appearance = 'default' }: SliderProps) {
  const ticks = appearance === 'compact' ? [] : Array.from({ length: Math.floor((max - min) / step) + 1 }, (_, index) => min + index * step);
  const valueText = formatValue(value);

  return (
    <BaseSlider.Root
      id={id}
      className={clsx(styles.field, appearance === 'compact' && styles.compact)}
      data-slot="slider"
      min={min}
      max={max}
      step={step}
      value={value}
      onValueChange={(next) => onValueChange(next)}
      thumbAlignment="center"
    >
      <div className={styles.header}>
        <div className={styles.labelWithHelp}>
          <BaseSlider.Label className={styles.label}>{label}</BaseSlider.Label>
          {help}
        </div>
        <BaseSlider.Value>{() => valueText}</BaseSlider.Value>
      </div>
      <div className={styles.range}>
        <BaseSlider.Control className={styles.control} data-slot="slider-control">
          <BaseSlider.Track className={styles.track} data-slot="slider-track">
            <BaseSlider.Indicator className={styles.indicator} />
            <BaseSlider.Thumb
              className={styles.thumb}
              data-slot="slider-thumb"
              aria-valuetext={ariaValueText ?? valueText}
            />
          </BaseSlider.Track>
        </BaseSlider.Control>
        {ticks.length > 0 && <div className={styles.ticks} data-slot="slider-ticks" aria-hidden="true">
          {ticks.map((tick) => (
            <span key={tick} data-slot="slider-tick" style={{ left: `${((tick - min) / (max - min)) * 100}%` }}>
              {formatTick(tick)}
            </span>
          ))}
        </div>}
      </div>
    </BaseSlider.Root>
  );
}
