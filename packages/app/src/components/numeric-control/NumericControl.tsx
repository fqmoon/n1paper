// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import clsx from 'clsx';
import { MoveHorizontal } from 'lucide-react';
import { useCallback, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

import { shakeInvalidInput } from '../input/invalid-input-feedback';
import { formatNumericValue, fullDecimalValue, parseDecimalInput } from './numeric-format';
import styles from './NumericControl.module.css';

export interface NumericControlProps {
  /** Rendered business value. It may lie outside the adjustable range and is never written back while reading. */
  value: number;
  min: number;
  max: number;
  /** Maps a drag or step candidate to the value that may be written, or null when the candidate cannot be used. */
  normalize(value: number): number | null;
  dragMode: 'linear' | 'logarithmic';
  /** Linear: pixels covering the whole range. Logarithmic: pixels per doubling. */
  dragSensitivity: number;
  /** Increment applied by the keyboard and the wheel. Pointer drags stay continuous. */
  step: number;
  /** Fractional display precision, from 0 to 100; defaults to 2. Integers have no decimal suffix. */
  decimalPlaces?: number;
  /** Validates and encodes typed values without the drag policy's rounding or range clamping. */
  normalizeInput(value: number): number | null;
  label: string;
  /** ID of persistent help text, retained when switching to text editing. */
  'aria-describedby'?: string;
  /** Shown while typing. The words belong to the business; this layer only binds them to the mode. */
  editTitle: string;
  /** Shown on the slider, with the formatted value this control produced. */
  readTitle(valueText: string): string;
  id?: string;
  className?: string;
  /** Bordered field appearance for parameter forms; interaction stays shared. */
  appearance?: 'default' | 'field';
  disabled?: boolean;
  /** Returns null when the target owning this control is no longer valid. */
  getCurrentValue(): number | null;
  onChange(value: number): void;
}

interface DragSession {
  pointerId: number;
  lastX: number;
  /** Accumulated travel: value space for linear drags, log2 space for logarithmic drags. */
  position: number;
  /** The normalized value most recently written or required by this session. */
  expectedValue: number;
}

interface WheelSession {
  amount: number;
  time: number;
  /** The value observed after the previous wheel event, used to detect external changes. */
  value: number;
}

const WHEEL_STEP_PIXELS = 40;
const WHEEL_LINE_PIXELS = 16;
const WHEEL_IDLE_MS = 200;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const steppedValue = (current: number, step: number, steps: number) => current + steps * step;

export function NumericControl({
  value,
  min,
  max,
  normalize,
  dragMode,
  dragSensitivity,
  step,
  decimalPlaces = 2,
  normalizeInput,
  label,
  'aria-describedby': describedBy,
  editTitle,
  readTitle,
  id,
  className,
  appearance = 'default',
  disabled = false,
  getCurrentValue,
  onChange,
}: NumericControlProps) {
  const controlRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const editRef = useRef<{ initialValue: number; width: number } | null>(null);
  const restoreFocusRef = useRef(false);
  const editing = draft !== null;
  const dragRef = useRef<DragSession | null>(null);
  const wheelRef = useRef<WheelSession>({ amount: 0, time: 0, value: Number.NaN });

  const sliderMin = Math.min(min, max);
  const sliderMax = Math.max(min, max);
  const range = sliderMax - sliderMin;
  const canStep = !disabled && range > 0 && Number.isFinite(step) && step > 0;
  const canDrag = !disabled && range > 0 && Number.isFinite(dragSensitivity) && dragSensitivity > 0
    && (dragMode === 'linear' || sliderMin > 0);

  const endDrag = useCallback(() => {
    const drag = dragRef.current;
    dragRef.current = null;
    const control = controlRef.current;
    if (drag && control?.hasPointerCapture(drag.pointerId)) control.releasePointerCapture(drag.pointerId);
  }, []);

  const resetWheel = useCallback(() => {
    wheelRef.current = { amount: 0, time: 0, value: Number.NaN };
  }, []);

  const endEdit = useCallback((restoreFocus = false) => {
    editRef.current = null;
    restoreFocusRef.current = restoreFocus;
    setDraft(null);
  }, []);

  useLayoutEffect(() => {
    if (editing && editRef.current) {
      inputRef.current?.focus();
      inputRef.current?.select();
    } else if (restoreFocusRef.current) {
      restoreFocusRef.current = false;
      controlRef.current?.focus();
    }
  }, [editing]);

  // A value change this control did not write must not be overwritten by an older drag session.
  // Wheel accumulation only survives a value change that this control produced itself.
  useLayoutEffect(() => {
    const drag = dragRef.current;
    if (drag && drag.expectedValue !== value) endDrag();
    if (wheelRef.current.value !== value) resetWheel();
    if (editRef.current && editRef.current.initialValue !== value) endEdit();
  }, [value, endDrag, resetWheel, endEdit]);

  // Numeric configuration changes, including the normalization rule, invalidate the running interaction.
  // A plain re-render with new onChange or getCurrentValue identities does not.
  useLayoutEffect(() => {
    endDrag();
    resetWheel();
    endEdit();
  }, [min, max, step, dragMode, dragSensitivity, normalize, normalizeInput, disabled, endDrag, resetWheel, endEdit]);

  useLayoutEffect(() => () => {
    editRef.current = null;
    endDrag();
  }, [endDrag]);

  const write = useCallback((next: number): number | null => {
    const current = getCurrentValue();
    if (current === null) return null;
    if (next !== current) onChange(next);
    // The owner may reject a write, so the accepted value comes from a synchronous read-back.
    return getCurrentValue();
  }, [getCurrentValue, onChange]);

  // Steps clamp before normalizing, so a step past an endpoint stays a valid endpoint value
  // instead of looking like an unusable candidate.
  const normalizeCandidate = useCallback((candidate: number): number | null => {
    if (!Number.isFinite(candidate)) return null;
    const normalized = normalize(clamp(candidate, sliderMin, sliderMax));
    return normalized !== null && Number.isFinite(normalized) ? normalized : null;
  }, [normalize, sliderMin, sliderMax]);

  const commit = useCallback((candidate: number): number | null => {
    const normalized = normalizeCandidate(candidate);
    if (normalized === null) return null;
    return write(normalized);
  }, [normalizeCandidate, write]);

  // Installed as a layout effect so a commit that disables the control or changes its configuration
  // replaces the listener synchronously, instead of leaving a stale closure until passive effects run.
  useLayoutEffect(() => {
    const control = controlRef.current;
    if (!control || editing) return;
    const onWheel = (event: WheelEvent) => {
      if (editRef.current || controlRef.current !== control) return;
      // Leave browser zoom gestures alone.
      if (event.ctrlKey || event.metaKey || event.deltaY === 0) return;
      const current = getCurrentValue();
      if (!canStep || current === null || !Number.isFinite(current)) {
        endDrag();
        resetWheel();
        return;
      }
      event.preventDefault();
      endDrag();
      const wheel = wheelRef.current;
      const scale = event.deltaMode === 1 ? WHEEL_LINE_PIXELS : event.deltaMode === 2 ? control.clientHeight : 1;
      const delta = -event.deltaY * scale;
      // A pause, a direction change, or an external value change starts a fresh accumulation.
      if (event.timeStamp - wheel.time > WHEEL_IDLE_MS
        || Math.sign(delta) !== Math.sign(wheel.amount)
        || current !== wheel.value) {
        wheel.amount = 0;
      }
      wheel.amount += delta;
      wheel.time = event.timeStamp;
      const steps = Math.trunc(wheel.amount / WHEEL_STEP_PIXELS);
      if (steps === 0) {
        wheel.value = current;
        return;
      }
      wheel.amount -= steps * WHEEL_STEP_PIXELS;
      const expected = normalizeCandidate(steppedValue(current, step, steps));
      if (expected === null) {
        resetWheel();
        return;
      }
      // Pre-set the observation so a synchronous render of an accepted write keeps the accumulation.
      wheel.value = expected;
      const accepted = write(expected);
      // A rejected write, or a target that turns invalid during the read-back, clears the accumulation.
      if (accepted !== expected) {
        resetWheel();
        return;
      }
      wheel.value = accepted;
    };
    control.addEventListener('wheel', onWheel, { passive: false });
    return () => control.removeEventListener('wheel', onWheel);
  }, [canStep, editing, endDrag, getCurrentValue, normalizeCandidate, resetWheel, step, write]);

  const startDrag = (event: PointerEvent<HTMLButtonElement>) => {
    if (editRef.current || event.currentTarget !== controlRef.current
      || event.button !== 0 || !event.isPrimary || dragRef.current || !canDrag) return;
    const current = getCurrentValue();
    if (current === null || !Number.isFinite(current)) return;
    event.preventDefault();
    const control = event.currentTarget;
    control.focus();
    resetWheel();
    const clamped = clamp(current, sliderMin, sliderMax);
    dragRef.current = {
      pointerId: event.pointerId,
      lastX: event.clientX,
      position: dragMode === 'logarithmic' ? Math.log2(clamped) : clamped,
      expectedValue: current,
    };
    control.setPointerCapture(event.pointerId);
  };

  const moveDrag = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (editRef.current || event.currentTarget !== controlRef.current || !drag || drag.pointerId !== event.pointerId) return;
    const current = getCurrentValue();
    if (current === null || current !== drag.expectedValue) {
      endDrag();
      return;
    }
    const delta = event.clientX - drag.lastX;
    drag.lastX = event.clientX;
    if (delta === 0) return;
    const travelled = dragMode === 'logarithmic'
      ? drag.position + delta / dragSensitivity
      : drag.position + delta * range / dragSensitivity;
    // Boundary overshoot is discarded, so reversing immediately moves away from the edge again.
    drag.position = dragMode === 'logarithmic'
      ? clamp(travelled, Math.log2(sliderMin), Math.log2(sliderMax))
      : clamp(travelled, sliderMin, sliderMax);
    const candidate = dragMode === 'logarithmic' ? 2 ** drag.position : drag.position;
    const normalized = normalizeCandidate(candidate);
    // An unusable candidate keeps the accumulated travel so dragging back resumes without a jump.
    if (normalized === null) return;
    drag.expectedValue = normalized;
    const accepted = write(normalized);
    if (accepted !== normalized) endDrag();
  };

  const finishPointer = (event: PointerEvent<HTMLButtonElement>) => {
    if (dragRef.current?.pointerId === event.pointerId) endDrag();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (editRef.current || event.currentTarget !== controlRef.current
      || event.ctrlKey || event.metaKey || event.altKey || !canStep) return;
    const current = getCurrentValue();
    if (current === null || !Number.isFinite(current)) {
      endDrag();
      resetWheel();
      return;
    }
    let next: number;
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowUp': next = steppedValue(current, step, 1); break;
      case 'ArrowLeft':
      case 'ArrowDown': next = steppedValue(current, step, -1); break;
      case 'Home': next = sliderMin; break;
      case 'End': next = sliderMax; break;
      default: return;
    }
    event.preventDefault();
    endDrag();
    resetWheel();
    commit(next);
  };

  const startEdit = () => {
    if (disabled || editRef.current || !controlRef.current) return;
    const current = getCurrentValue();
    if (current === null || !Number.isFinite(current)) return;
    const width = controlRef.current.getBoundingClientRect().width;
    endDrag();
    resetWheel();
    editRef.current = { initialValue: current, width };
    setDraft(fullDecimalValue(current));
  };

  const inputCandidate = (text: string): number | null => {
    const parsed = parseDecimalInput(text);
    if (parsed === null || parsed < sliderMin || parsed > sliderMax) return null;
    const next = normalizeInput(parsed);
    return next !== null && Number.isFinite(next) && next >= sliderMin && next <= sliderMax ? next : null;
  };

  const submitEdit = (input: HTMLInputElement, fromBlur: boolean) => {
    const session = editRef.current;
    if (!session || inputRef.current !== input) return;
    const current = getCurrentValue();
    if (disabled || current === null || current !== session.initialValue) {
      endEdit(!fromBlur);
      return;
    }
    // Confirming untouched text must not encode, round or clamp the business value.
    if (input.value === fullDecimalValue(session.initialValue)) {
      endEdit(!fromBlur);
      return;
    }
    const next = inputCandidate(input.value);
    if (next === null) {
      if (fromBlur) endEdit();
      else shakeInvalidInput(input);
      return;
    }
    // End the session first: a synchronous write or a subsequent blur cannot submit it twice.
    endEdit(!fromBlur);
    write(next);
  };

  if (editing) return <input
    ref={inputRef}
    id={id}
    type="text"
    inputMode="decimal"
    aria-label={label}
    aria-describedby={describedBy}
    aria-invalid={draft !== fullDecimalValue(editRef.current?.initialValue ?? value) && inputCandidate(draft) === null}
    title={editTitle}
    className={clsx(styles.control, appearance === 'field' && styles.field, styles.editor, className)}
    style={{ width: editRef.current?.width }}
    disabled={disabled}
    value={draft}
    onChange={(event) => {
      if (editRef.current && event.currentTarget === inputRef.current) setDraft(event.currentTarget.value);
    }}
    onBlur={(event) => submitEdit(event.currentTarget, true)}
    onKeyDown={(event) => {
      if (!editRef.current || event.currentTarget !== inputRef.current || event.nativeEvent.isComposing) return;
      if (event.key === 'Enter') {
        event.preventDefault();
        event.stopPropagation();
        submitEdit(event.currentTarget, false);
      } else if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        endEdit(true);
      }
    }}
  />;

  return (
    <button
      ref={controlRef}
      id={id}
      type="button"
      role="slider"
      aria-label={label}
      aria-describedby={describedBy}
      aria-orientation="horizontal"
      aria-valuemin={sliderMin}
      aria-valuemax={sliderMax}
      aria-valuenow={value}
      aria-valuetext={fullDecimalValue(value)}
      title={readTitle(fullDecimalValue(value))}
      className={clsx(styles.control, appearance === 'field' && styles.field, className)}
      disabled={disabled}
      onPointerDown={startDrag}
      onPointerMove={moveDrag}
      onPointerUp={finishPointer}
      onPointerCancel={finishPointer}
      onLostPointerCapture={finishPointer}
      onKeyDown={onKeyDown}
      onDoubleClick={startEdit}
    >
      <MoveHorizontal size={16} strokeWidth={2.25} aria-hidden="true" />
      <span className={styles.value}>{formatNumericValue(value, decimalPlaces)}</span>
    </button>
  );
}
