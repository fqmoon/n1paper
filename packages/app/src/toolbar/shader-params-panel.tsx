// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { useEffect, useId, useState, type ChangeEvent } from 'react';
import type { ShaderParamDefinition, ShaderParamValue } from 'n1paper';
import { HexAlphaColorPicker, HexColorInput } from 'react-colorful';

import styles from './shader-params-panel.module.css';

export interface ShaderParamsPanelProps {
  definitions: readonly ShaderParamDefinition[];
  values: Readonly<Record<string, ShaderParamValue>>;
  onChange(name: string, value: ShaderParamValue): void;
  disabled?: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function numericValueIsValid(definition: ShaderParamDefinition, value: number): boolean {
  if (!Number.isFinite(value)) return false;
  if (definition.type === 'i32') {
    if (!Number.isInteger(value) || value < -2147483648 || value > 2147483647) return false;
  } else {
    const encoded = Math.fround(value);
    if (!Number.isFinite(encoded) || (value !== 0 && encoded === 0)) return false;
    value = encoded;
  }
  if ('min' in definition && definition.min !== undefined && value < definition.min) return false;
  if ('max' in definition && definition.max !== undefined && value > definition.max) return false;
  return true;
}

function isValidDefinition(candidate: unknown): candidate is ShaderParamDefinition {
  if (!isRecord(candidate)
    || typeof candidate.name !== 'string'
    || !/^n1_param_[\p{XID_Continue}]+$/u.test(candidate.name)
    || !Number.isInteger(candidate.line)
    || (candidate.line as number) < 1) return false;

  if (candidate.type === 'bool') {
    return (candidate.control === 'checkbox' || candidate.control === 'switch')
      && typeof candidate.defaultValue === 'boolean'
      && !('min' in candidate) && !('max' in candidate);
  }
  if (candidate.type === 'color') {
    return (candidate.control === 'picker' || candidate.control === 'hex')
      && typeof candidate.defaultValue === 'string'
      && /^#[\da-f]{8}$/i.test(candidate.defaultValue)
      && !('min' in candidate) && !('max' in candidate);
  }
  if (candidate.type !== 'f32' && candidate.type !== 'i32') return false;
  if (typeof candidate.defaultValue !== 'number') return false;
  const hasMin = 'min' in candidate;
  const hasMax = 'max' in candidate;
  if (hasMin !== hasMax) return false;
  if (hasMin && (typeof candidate.min !== 'number' || !Number.isFinite(candidate.min)
      || typeof candidate.max !== 'number' || !Number.isFinite(candidate.max) || candidate.min > candidate.max)) return false;
  if (candidate.control === 'slider' && !hasMin) return false;
  if (candidate.control !== 'number' && candidate.control !== 'slider') return false;
  const numericDefinition = candidate as unknown as Extract<ShaderParamDefinition, { type: 'f32' | 'i32' }>;
  if (hasMin && (!numericValueIsValid(numericDefinition, candidate.min as number)
      || !numericValueIsValid(numericDefinition, candidate.max as number))) return false;
  return numericValueIsValid(numericDefinition, candidate.defaultValue)
    && (!hasMin || (candidate.defaultValue >= (candidate.min as number) && candidate.defaultValue <= (candidate.max as number)));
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

function parseNumericInput(text: string): number | null {
  if (!/^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/.test(text)) return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

interface NumericParameterProps {
  definition: Extract<ShaderParamDefinition, { type: 'f32' | 'i32' }>;
  value: number;
  controlId: string;
  disabled: boolean;
  onChange(name: string, value: number): void;
}

function NumericParameter({ definition, value, controlId, disabled, onChange }: NumericParameterProps) {
  const [draft, setDraft] = useState(String(value));
  const [editing, setEditing] = useState(false);
  const candidate = parseNumericInput(draft);
  const draftIsValid = candidate !== null && numericValueIsValid(definition, candidate);

  useEffect(() => {
    if (!editing) setDraft(String(value));
  }, [editing, value]);

  if (definition.control === 'slider') return <>
    <input
      id={controlId}
      className={styles.slider}
      type="range"
      min={definition.min}
      max={definition.max}
      step={definition.type === 'i32' ? 1 : 'any'}
      value={value}
      disabled={disabled}
      onChange={(event) => {
        const next = event.currentTarget.valueAsNumber;
        if (numericValueIsValid(definition, next)) onChange(definition.name, next);
      }}
    />
    <output htmlFor={controlId}>{value}</output>
  </>;

  return <>
    <input
      id={controlId}
      className={styles.number}
      type="number"
      inputMode={definition.type === 'i32' ? 'numeric' : 'decimal'}
      min={'min' in definition ? definition.min : undefined}
      max={'max' in definition ? definition.max : undefined}
      step={definition.type === 'i32' ? 1 : 'any'}
      value={draft}
      disabled={disabled}
      aria-invalid={draft !== '' && !draftIsValid}
      onFocus={() => setEditing(true)}
      onChange={(event: ChangeEvent<HTMLInputElement>) => {
        const text = event.currentTarget.value;
        setDraft(text);
        const next = parseNumericInput(text);
        if (next !== null && numericValueIsValid(definition, next)) onChange(definition.name, next);
      }}
      onBlur={() => {
        setEditing(false);
        setDraft(String(value));
      }}
    />
    <output htmlFor={controlId}>{value}</output>
  </>;
}

export function ShaderParamsPanel({ definitions, values, onChange, disabled = false }: ShaderParamsPanelProps) {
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
  if (usable.length === 0) return <p className={styles.empty}>此画笔没有可调参数</p>;

  return <div className={styles.panel} role="group" aria-label="画笔参数" aria-disabled={disabled} inert={disabled}>
    {usable.map((definition) => {
      const value = isRecord(values) ? values[definition.name] : undefined;
      const controlId = `${id}-${definition.name}`;
      const label = <label className={styles.label} htmlFor={controlId}>{definition.name}</label>;
      if (!isValidValue(definition, value)) return <div className={styles.parameterRow} key={definition.name}>
        <span className={styles.label}>{definition.name}</span>
        <span className={styles.invalid} role="status">参数值不可用</span>
      </div>;
      if (definition.type === 'bool') return <div className={styles.parameterRow} key={definition.name}>
        {label}
        <input className={styles.boolean} id={controlId} type="checkbox" role={definition.control === 'switch' ? 'switch' : undefined} checked={value as boolean} disabled={disabled} onChange={(event) => onChange(definition.name, event.currentTarget.checked)} />
      </div>;
      if (definition.type === 'color') return <div className={styles.colorParameter} key={definition.name} role="group" aria-label={definition.name}>
        {label}
        {definition.control === 'picker' && <HexAlphaColorPicker
          className={styles.picker}
          color={value as string}
          onChange={(color) => onChange(definition.name, normalizeControlColor(color))}
          onPointerDown={(event) => {
            // Preserve pointerup/click during drags that leave this portal/control.
            if (event.button === 0 && event.isPrimary) event.currentTarget.setPointerCapture(event.pointerId);
          }}
        />}
        <HexColorInput id={controlId} className={styles.colorInput} aria-label={`${definition.name} HEX`} color={value as string} onChange={(color) => onChange(definition.name, normalizeControlColor(color))} alpha prefixed disabled={disabled} />
      </div>;
      return <div className={styles.parameterRow} key={definition.name}>
        {label}
        <NumericParameter definition={definition} value={value as number} controlId={controlId} disabled={disabled} onChange={onChange} />
      </div>;
    })}
  </div>;
}
