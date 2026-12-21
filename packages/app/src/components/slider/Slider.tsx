// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Slider as BaseSlider } from '@base-ui/react/slider';
import clsx from 'clsx';
import type { ReactNode, Ref } from 'react';

import { FieldLabel, type FieldHelp } from '../field-label/FieldLabel';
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
  help?: FieldHelp;
  /** Track geometry for composite controls that visually connect to another region. */
  trackRef?: Ref<HTMLDivElement>;
  /** Hide the label/help row visually while retaining the slider's accessible name. */
  hideLabel?: boolean;
  /** Hide the current-value readout visually; the accessible value stays on the thumb. */
  hideValue?: boolean;
  /** Compact toolbar layout without discrete tick labels; `compact-end` also mirrors the label and value to the right of the track. */
  appearance?: 'default' | 'compact' | 'compact-end';
  /** Decorative thumb content. It does not participate in hit testing. */
  thumb?: ReactNode;
}

/** A controlled range with a current-value label and optional discrete ticks. */
export function Slider({ id, label, value, min, max, step, onValueChange, formatValue = String, formatTick = String, ariaValueText, help, trackRef, hideLabel = false, hideValue = false, appearance = 'default', thumb }: SliderProps) {
  const compact = appearance === 'compact' || appearance === 'compact-end';
  const ticks = compact ? [] : Array.from({ length: Math.floor((max - min) / step) + 1 }, (_, index) => min + index * step);
  const valueText = formatValue(value);

  return (
    <BaseSlider.Root
      id={id}
      className={clsx(styles.field, compact && styles.compact, appearance === 'compact-end' && styles.compactEnd)}
      data-slot="slider"
      min={min}
      max={max}
      step={step}
      value={value}
      onValueChange={(next) => onValueChange(next)}
      aria-labelledby={`${id}-label`}
      thumbAlignment="center"
    >
      <div className={styles.header}>
        <div className={clsx(styles.labelWithHelp, hideLabel && styles.visuallyHidden)}>
          <FieldLabel id={`${id}-label`} className={styles.label} help={help}>{label}</FieldLabel>
        </div>
        <BaseSlider.Value className={clsx(hideValue && styles.visuallyHidden)}>{() => valueText}</BaseSlider.Value>
      </div>
      <div className={styles.range}>
        <BaseSlider.Control className={styles.control} data-slot="slider-control">
          <BaseSlider.Track ref={trackRef} className={styles.track} data-slot="slider-track">
            <BaseSlider.Indicator className={styles.indicator} />
            <BaseSlider.Thumb
              className={styles.thumb}
              data-slot="slider-thumb"
              aria-valuetext={ariaValueText ?? valueText}
            >
              {thumb}
            </BaseSlider.Thumb>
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
