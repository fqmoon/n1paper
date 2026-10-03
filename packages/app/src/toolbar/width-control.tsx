// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { MoveHorizontal } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, type PointerEvent } from 'react';

import styles from './toolbar.module.css';

interface WidthControlProps {
  value: number;
  /** Returns null when the Layer owning this control is no longer active. */
  getCurrentValue(): number | null;
  onChange(value: number): void;
}

interface DragSession {
  pointerId: number;
  lastX: number;
  logValue: number;
  expectedValue: number;
}

const MAX_LOG_VALUE = Math.log2(100);
const clamp = (value: number) => Math.max(1, Math.min(100, value));

export function WidthControl({ value, getCurrentValue, onChange }: WidthControlProps) {
  const controlRef = useRef<HTMLButtonElement>(null);
  const dragRef = useRef<DragSession | null>(null);
  const wheelRef = useRef({ amount: 0, time: 0 });

  const endDrag = useCallback(() => {
    const drag = dragRef.current;
    dragRef.current = null;
    const control = controlRef.current;
    if (drag && control?.hasPointerCapture(drag.pointerId)) {
      control.releasePointerCapture(drag.pointerId);
    }
  }, []);

  // An external Brush change must not be overwritten by an older drag session.
  useLayoutEffect(() => {
    if (dragRef.current && dragRef.current.expectedValue !== value) endDrag();
  }, [value, endDrag]);

  useLayoutEffect(() => endDrag, [endDrag]);

  const commit = useCallback((next: number) => {
    const current = getCurrentValue();
    if (current === null) return null;
    const rounded = Math.round(clamp(next));
    if (rounded !== current) onChange(rounded);
    // The owner may reject a write while interactions are disabled.
    return getCurrentValue();
  }, [getCurrentValue, onChange]);

  useEffect(() => {
    const control = controlRef.current;
    if (!control) return;
    const onWheel = (event: WheelEvent) => {
      // Leave browser zoom gestures alone.
      if (event.ctrlKey || event.metaKey || event.deltaY === 0) return;
      event.preventDefault();
      endDrag();
      const current = getCurrentValue();
      if (current === null) return;
      const wheel = wheelRef.current;
      const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? control.clientHeight : 1;
      const delta = -event.deltaY * scale;
      if (event.timeStamp - wheel.time > 200 || Math.sign(delta) !== Math.sign(wheel.amount)) {
        wheel.amount = 0;
      }
      wheel.time = event.timeStamp;
      wheel.amount += delta;
      const steps = Math.trunc(wheel.amount / 40);
      if (steps !== 0) {
        wheel.amount -= steps * 40;
        commit(Math.round(current) + steps);
      }
    };
    control.addEventListener('wheel', onWheel, { passive: false });
    return () => control.removeEventListener('wheel', onWheel);
  }, [commit, endDrag, getCurrentValue]);

  const startDrag = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || !event.isPrimary || dragRef.current) return;
    const current = getCurrentValue();
    if (current === null || !Number.isFinite(current)) return;
    event.preventDefault();
    event.currentTarget.focus();
    wheelRef.current.amount = 0;
    dragRef.current = {
      pointerId: event.pointerId,
      lastX: event.clientX,
      logValue: Math.log2(clamp(current)),
      expectedValue: current,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const moveDrag = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (getCurrentValue() !== drag.expectedValue) {
      endDrag();
      return;
    }
    const delta = event.clientX - drag.lastX;
    drag.lastX = event.clientX;
    if (delta === 0) return;
    // Integrate in log space, retaining fractions and discarding boundary overshoot.
    drag.logValue = Math.max(0, Math.min(MAX_LOG_VALUE, drag.logValue + delta / 80));
    const next = Math.round(clamp(2 ** drag.logValue));
    drag.expectedValue = next;
    const accepted = commit(next);
    if (accepted !== next) endDrag();
  };

  const finishPointer = (event: PointerEvent<HTMLButtonElement>) => {
    if (dragRef.current?.pointerId === event.pointerId) endDrag();
  };

  return <button
    ref={controlRef}
    type="button"
    role="slider"
    aria-label="Width"
    aria-orientation="horizontal"
    aria-valuemin={1}
    aria-valuemax={100}
    aria-valuenow={value}
    aria-valuetext={String(value)}
    title="左右拖动调整粗细"
    className={styles.widthControl}
    onPointerDown={startDrag}
    onPointerMove={moveDrag}
    onPointerUp={finishPointer}
    onPointerCancel={finishPointer}
    onLostPointerCapture={finishPointer}
    onKeyDown={(event) => {
      const current = getCurrentValue();
      if (current === null || event.ctrlKey || event.metaKey || event.altKey) return;
      let next: number;
      switch (event.key) {
        case 'ArrowRight':
        case 'ArrowUp': next = Math.round(current) + 1; break;
        case 'ArrowLeft':
        case 'ArrowDown': next = Math.round(current) - 1; break;
        case 'Home': next = 1; break;
        case 'End': next = 100; break;
        default: return;
      }
      event.preventDefault();
      endDrag();
      wheelRef.current.amount = 0;
      commit(next);
    }}
  >
    <MoveHorizontal size={16} strokeWidth={2.25} aria-hidden="true" />
    <span>{value}</span>
  </button>;
}
