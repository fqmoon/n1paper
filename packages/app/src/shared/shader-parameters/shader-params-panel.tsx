// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { useCallback, useId } from 'react';
import type { ShaderParamDefinition, ShaderParamValue } from 'n1paper';
import { HexAlphaColorPicker, HexColorInput } from 'react-colorful';

import { Button } from '@/components/button/Button';
import { InlineFeedback } from '@/components/feedback/Feedback';
import { NumericControl } from '@/components/numeric-control/NumericControl';
import { PopoverClose, PopoverContent, PopoverHeader, PopoverRoot, PopoverTitle, PopoverTrigger } from '@/components/popover/Popover';
import { Switch } from '@/components/switch/Switch';

import styles from './shader-params-panel.module.css';

export interface ShaderParamsPanelProps {
  definitions: readonly ShaderParamDefinition[];
  values: Readonly<Record<string, ShaderParamValue>>;
  onChange(name: string, value: ShaderParamValue): void;
  /** Synchronous, guarded read; null means the original target is unavailable. */
  getCurrentValue(name: string): ShaderParamValue | null;
  disabled?: boolean;
  parentOpen?: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function numericValueIsValid(definition: Extract<ShaderParamDefinition, { type: 'f32' | 'i32' }>, value: number): boolean {
  if (!Number.isFinite(value)) return false;
  if (definition.type === 'i32') {
    if (!Number.isInteger(value) || value < -2147483648 || value > 2147483647) return false;
  } else {
    const encoded = Math.fround(value);
    if (!Number.isFinite(encoded) || (value !== 0 && encoded === 0)) return false;
    value = encoded;
  }
  return value >= definition.min && value <= definition.max;
}

function isValidDefinition(candidate: unknown): candidate is ShaderParamDefinition {
  if (!isRecord(candidate)
    || typeof candidate.name !== 'string'
    || !/^n1_param_[\p{XID_Continue}]+$/u.test(candidate.name)
    || !Number.isInteger(candidate.line)
    || (candidate.line as number) < 1) return false;

  if (candidate.type === 'bool') {
    return candidate.control === 'switch'
      && typeof candidate.defaultValue === 'boolean'
      && !('min' in candidate) && !('max' in candidate);
  }
  if (candidate.type === 'color') {
    return candidate.control === 'color_picker'
      && typeof candidate.defaultValue === 'string'
      && /^#[\da-f]{8}$/i.test(candidate.defaultValue)
      && !('min' in candidate) && !('max' in candidate);
  }
  if (candidate.type !== 'f32' && candidate.type !== 'i32') return false;
  if (typeof candidate.defaultValue !== 'number') return false;
  if (candidate.control !== 'number'
    || typeof candidate.min !== 'number' || !Number.isFinite(candidate.min)
    || typeof candidate.max !== 'number' || !Number.isFinite(candidate.max)
    || candidate.min > candidate.max) return false;
  const numericDefinition = candidate as unknown as Extract<ShaderParamDefinition, { type: 'f32' | 'i32' }>;
  if (!numericValueIsValid(numericDefinition, candidate.min)
      || !numericValueIsValid(numericDefinition, candidate.max)) return false;
  return numericValueIsValid(numericDefinition, candidate.defaultValue)
    && candidate.defaultValue >= candidate.min && candidate.defaultValue <= candidate.max;
}

function isValidValue(definition: ShaderParamDefinition, value: unknown): value is ShaderParamValue {
  if (definition.type === 'bool') return typeof value === 'boolean';
  if (definition.type === 'color') return typeof value === 'string' && /^#[\da-f]{8}$/i.test(value);
  return typeof value === 'number' && numericValueIsValid(definition, value);
}

// react-colorful omits opaque alpha and accepts short HEX input.
function normalizeControlColor(color: string): string {
  let hex = color.slice(1).toUpperCase();
  if (hex.length === 3 || hex.length === 4) {
    hex = [...hex].map((digit) => digit + digit).join('');
  }
  return `#${hex.length === 6 ? hex + 'FF' : hex}`;
}

function parameterDisplayName(definition: ShaderParamDefinition): string {
  const label = typeof definition.label === 'string' ? definition.label.trim() : '';
  if (label && /^[\p{L} _-]+$/u.test(label)) return label;
  return definition.name.slice('n1_param_'.length);
}

interface NumericParameterProps {
  definition: Extract<ShaderParamDefinition, { type: 'f32' | 'i32' }>;
  value: number;
  controlId: string;
  disabled: boolean;
  onChange(name: string, value: number): void;
}

function NumericParameter({ definition, value, controlId, disabled, onChange, getCurrentValue }: NumericParameterProps & {
  getCurrentValue: ShaderParamsPanelProps['getCurrentValue'];
}) {
  // Keep the policy stable across accepted value updates, retaining drag fractions.
  const normalize = useCallback((candidate: number): number | null => {
    if (!Number.isFinite(candidate)) return null;
    const next = definition.type === 'i32' ? Math.round(candidate) : Math.fround(candidate);
    if (definition.type === 'f32' && candidate !== 0 && next === 0) return null;
    return numericValueIsValid(definition, next) ? next : null;
  }, [definition]);
  const normalizeInput = useCallback((candidate: number): number | null => {
    if (!numericValueIsValid(definition, candidate)) return null;
    const next = definition.type === 'f32' ? Math.fround(candidate) : candidate;
    return numericValueIsValid(definition, next) ? next : null;
  }, [definition]);
  const { min, max } = definition;
  return <NumericControl
    appearance="field"
    id={controlId}
    className={styles.number}
    value={value}
    min={min}
    max={max}
    normalize={normalize}
    normalizeInput={normalizeInput}
    dragMode="linear"
    dragSensitivity={200}
    step={definition.type === 'i32' ? 1 : (max - min) / 100}
    decimalPlaces={definition.type === 'i32' ? 0 : 2}
    label={parameterDisplayName(definition)}
    disabled={disabled}
    getCurrentValue={() => {
      const current = getCurrentValue(definition.name);
      return typeof current === 'number' && numericValueIsValid(definition, current) ? current : null;
    }}
    onChange={(next) => onChange(definition.name, next)}
  />;
}

interface ColorParameterProps {
  definition: Extract<ShaderParamDefinition, { type: 'color' }>;
  value: string;
  controlId: string;
  disabled: boolean;
  parentOpen: boolean;
  onChange(name: string, value: string): void;
}

// The nested color popup joins the shared overlay stack so it stays above its owning dialog.
function ColorParameter({ definition, value, controlId, disabled, parentOpen, onChange }: ColorParameterProps) {
  const displayName = parameterDisplayName(definition);
  const changeColor = (color: string) => {
    if (parentOpen && !disabled) onChange(definition.name, normalizeControlColor(color));
  };
  return <div className={styles.parameterRow} role="group" aria-label={displayName}>
    <label className={styles.label} htmlFor={controlId} title={displayName}>{displayName}</label>
    {/* Keep the entry during parent exit, but reset the nested popup on close or lock. */}
    <PopoverRoot key={`${parentOpen}:${disabled}`} onOpenChange={(open, details) => {
      if (open && (!parentOpen || disabled)) details.cancel();
    }}>
      <PopoverTrigger id={controlId} render={<Button variant="ghost" size="icon" className={styles.colorTrigger} />} disabled={disabled} aria-label={`编辑 ${displayName}`} aria-description={`当前颜色 ${value}`} title={`${displayName}: ${value}`}>
        <span className={styles.colorSwatch} style={{ borderColor: value.slice(0, 7) }} aria-hidden="true">
          <span style={{ backgroundColor: value.slice(0, 7) }} />
          <span style={{ backgroundColor: value }} />
        </span>
      </PopoverTrigger>
      <PopoverContent layer="stack" data-slot="shader-color-popover" className={styles.colorPopover} aria-label={`${displayName} 颜色面板`} side="top" align="start" sideOffset={12}>
        <PopoverHeader className={styles.colorHeader}>
          <PopoverTitle>{displayName}</PopoverTitle>
          <PopoverClose aria-label={`关闭 ${displayName} 颜色面板`} />
        </PopoverHeader>
        <div className={styles.colorControl} role="group" aria-label={`${displayName} 颜色控件`} aria-disabled={disabled} inert={disabled || !parentOpen}>
          <HexAlphaColorPicker
            className={styles.picker}
            color={value}
            onChange={changeColor}
            onPointerDown={(event) => {
              // Preserve pointerup/click during drags that leave this portal/control.
              if (event.button === 0 && event.isPrimary) event.currentTarget.setPointerCapture(event.pointerId);
            }}
          />
          <label className={styles.colorInputLabel} htmlFor={`${controlId}-hex`}>HEX</label>
          {/* HexColorInput owns partial HEX parsing and alpha normalization; a plain Input cannot replace it. */}
          <HexColorInput id={`${controlId}-hex`} className={styles.colorInput} aria-label={`${displayName} HEX`} color={value} onChange={changeColor} alpha prefixed disabled={disabled || !parentOpen} />
        </div>
      </PopoverContent>
    </PopoverRoot>
  </div>;
}

export function ShaderParamsPanel({ definitions, values, onChange, getCurrentValue, disabled = false, parentOpen = true }: ShaderParamsPanelProps) {
  const id = useId();
  const usable: ShaderParamDefinition[] = [];
  const seen = new Set<string>();
  if (Array.isArray(definitions)) {
    for (const candidate of definitions as readonly unknown[]) {
      if (isValidDefinition(candidate) && !seen.has(candidate.name)) {
        usable.push(candidate);
        seen.add(candidate.name);
      }
    }
  }
  if (usable.length === 0) return <p className={styles.empty}>此 Shader 没有可调参数</p>;

  return <div className={styles.panel} role="group" aria-label="Shader 参数" aria-disabled={disabled} inert={disabled}>
    {usable.map((definition) => {
      const value = isRecord(values) ? values[definition.name] : undefined;
      const controlId = `${id}-${definition.name}`;
      const displayName = parameterDisplayName(definition);
      const label = <label className={styles.label} htmlFor={controlId} title={displayName}>{displayName}</label>;
      if (!isValidValue(definition, value)) return <div className={styles.parameterRow} key={definition.name}>
        <span className={styles.label} title={displayName}>{displayName}</span>
        <InlineFeedback tone="error" role="status" className={styles.invalid}>参数值不可用</InlineFeedback>
      </div>;
      if (definition.type === 'bool') return <div className={styles.parameterRow} key={definition.name}>
        {label}
        <Switch id={controlId} checked={value as boolean} disabled={disabled || !parentOpen} onChange={(event) => onChange(definition.name, event.currentTarget.checked)} />
      </div>;
      if (definition.type === 'color') return <ColorParameter key={definition.name} definition={definition} value={value as string} controlId={controlId} disabled={disabled} parentOpen={parentOpen} onChange={onChange} />;
      return <div className={styles.parameterRow} key={definition.name}>
        {label}
        <NumericParameter definition={definition} value={value as number} controlId={controlId} disabled={disabled || !parentOpen} onChange={onChange} getCurrentValue={getCurrentValue} />
      </div>;
    })}
  </div>;
}
