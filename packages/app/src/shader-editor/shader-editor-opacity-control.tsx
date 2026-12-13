// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import clsx from 'clsx';
import { Eye } from 'lucide-react';
import {
  useCallback, useEffect, useRef, useState,
  type CSSProperties, type Dispatch, type PointerEvent as ReactPointerEvent, type SetStateAction,
} from 'react';

import { Button } from '@/components/button/Button';
import { Slider } from '@/components/slider/Slider';
import { MAX_SHADER_EDITOR_OPACITY, MIN_SHADER_EDITOR_OPACITY as MIN_OPACITY } from '@/settings/app-settings';
import { t } from '@/i18n/i18n';
import styles from './shader-editor-opacity-control.module.css';
const PREVIEW_EXIT_MARGIN = 4;

export interface ShaderEditorOpacityValue {
  value: number;
  peeking: boolean;
}

interface ShaderEditorOpacityControlProps {
  value: ShaderEditorOpacityValue;
  onValueChange: Dispatch<SetStateAction<ShaderEditorOpacityValue>>;
  className?: string;
}

type ActiveInput =
  | { type: 'pointer'; source: 'button' | 'slider'; id: number; x: number }
  | { type: 'keyboard'; key: string };

/** One control for a persistent opacity and a momentary canvas preview. */
export function ShaderEditorOpacityControl({ value, onValueChange, className }: ShaderEditorOpacityControlProps) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const activeInput = useRef<ActiveInput | null>(null);
  const [dockDistance, setDockDistance] = useState(0);
  const measureTrack = useCallback((track: HTMLDivElement | null) => {
    if (!track) return;
    const measure = () => {
      const button = buttonRef.current;
      if (!button) return;
      const slot = button.getBoundingClientRect();
      setDockDistance(Math.max(0, track.getBoundingClientRect().left - slot.left - slot.width / 2));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(track);
    if (buttonRef.current) observer.observe(buttonRef.current);
    return () => observer.disconnect();
  }, []);
  const finish = useCallback(() => {
    activeInput.current = null;
    onValueChange((current) => current.peeking ? { ...current, peeking: false } : current);
  }, [onValueChange]);

  useEffect(() => {
    const finishPointer = (event: PointerEvent) => {
      const input = activeInput.current;
      if (input?.type === 'pointer' && input.id === event.pointerId) finish();
    };
    const onVisibilityChange = () => { if (document.hidden) finish(); };
    window.addEventListener('pointerup', finishPointer);
    window.addEventListener('pointercancel', finishPointer);
    window.addEventListener('touchcancel', finish);
    window.addEventListener('blur', finish);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pointerup', finishPointer);
      window.removeEventListener('pointercancel', finishPointer);
      window.removeEventListener('touchcancel', finish);
      window.removeEventListener('blur', finish);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [finish]);

  function finishPointer(event: { pointerId: number }) {
    const input = activeInput.current;
    if (input?.type === 'pointer' && input.id === event.pointerId) finish();
  }

  function startButtonPreview(event: ReactPointerEvent<HTMLElement>) {
    const button = buttonRef.current;
    if (!button || !event.isPrimary || event.button !== 0 || activeInput.current) return;
    // This dedicated hold gesture captures release outside the slot and keeps
    // focus outside the editor surface while that surface is inert.
    button.focus({ preventScroll: true });
    button.setPointerCapture(event.pointerId);
    activeInput.current = { type: 'pointer', source: 'button', id: event.pointerId, x: event.clientX };
    onValueChange((current) => ({ ...current, peeking: true }));
  }

  function updateSlider(next?: number) {
    const input = activeInput.current;
    const pointerX = input?.type === 'pointer' && input.source === 'slider' ? input.x : Infinity;
    const buttonRight = buttonRef.current?.getBoundingClientRect().right ?? -Infinity;
    onValueChange((current) => {
      if (pointerX <= buttonRight + (current.peeking ? PREVIEW_EXIT_MARGIN : 0)) {
        return current.peeking && current.value === MIN_OPACITY
          ? current
          : { value: MIN_OPACITY, peeking: true };
      }
      if (next !== undefined) return { value: next, peeking: false };
      return current.peeking ? { ...current, peeking: false } : current;
    });
  }

  return <div
    className={clsx(styles.root, className)}
    data-slot="shader-editor-opacity-control"
    data-peeking={value.peeking ? '' : undefined}
    style={{ '--opacity-dock-distance': `${dockDistance}px`, '--preview-icon-opacity': value.value / 100 } as CSSProperties}
    onPointerDownCapture={(event) => {
      // A returning thumb may briefly cross the slot. Presses there still
      // belong to the slot's hold action throughout the return animation.
      if (!(event.target instanceof Element) || !event.target.closest('[data-slot="slider-thumb"]')) return;
      const slot = buttonRef.current?.getBoundingClientRect();
      if (!slot || event.clientX < slot.left || event.clientX > slot.right || event.clientY < slot.top || event.clientY > slot.bottom) return;
      if (!event.isPrimary || event.button !== 0 || activeInput.current) return;
      event.preventDefault();
      event.stopPropagation();
      startButtonPreview(event);
    }}
    onPointerMoveCapture={(event) => {
      const input = activeInput.current;
      if (input?.type !== 'pointer' || input.source !== 'slider' || input.id !== event.pointerId) return;
      if (event.buttons === 0) {
        finish();
        return;
      }
      input.x = event.clientX;
      // Base UI retains pointer capture, including when its thumb moves over
      // the dock and its numeric value is already clamped at 50%.
      updateSlider();
    }}
    onPointerUpCapture={finishPointer}
    onPointerCancelCapture={finishPointer}
    onLostPointerCapture={finishPointer}
    onKeyDownCapture={(event) => { if (event.key === 'Tab') finish(); }}
    onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) finish();
    }}
  >
    <Button
      ref={buttonRef}
      type="button"
      variant="indicator"
      size="stretch"
      className={styles.previewButton}
      pressing={value.peeking}
      aria-label={t('shader.opacity.hold')}
      title={t('shader.opacity.holdTitle', Math.round(value.value))}
      onPointerDown={startButtonPreview}
      onKeyDown={(event) => {
        if (event.key !== ' ' && event.key !== 'Enter') return;
        event.preventDefault();
        if (activeInput.current) return;
        activeInput.current = { type: 'keyboard', key: event.key };
        onValueChange((current) => ({ ...current, peeking: true }));
      }}
      onKeyUp={(event) => {
        const input = activeInput.current;
        if (input?.type !== 'keyboard' || input.key !== event.key) return;
        event.preventDefault();
        finish();
      }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <span className={styles.slot} data-slot="button-indicator">
        <Eye className={styles.previewIcon} aria-hidden="true" />
      </span>
    </Button>
    <div
      className={styles.slider}
      title={t('shader.opacity.dragHint', MIN_OPACITY)}
      onPointerDownCapture={(event) => {
        if (!event.isPrimary || event.button !== 0 || activeInput.current) return;
        if (!(event.target instanceof Element) || !event.target.closest('[data-slot="slider-control"]')) return;
        activeInput.current = { type: 'pointer', source: 'slider', id: event.pointerId, x: event.clientX };
      }}
    >
      <Slider
        id="shader-editor-opacity"
        label={t('shader.opacity.label')}
        hideLabel
        hideValue
        min={MIN_OPACITY}
        max={MAX_SHADER_EDITOR_OPACITY}
        step={1}
        value={value.peeking ? MIN_OPACITY : value.value}
        trackRef={measureTrack}
        appearance="compact-end"
        ariaValueText={value.peeking ? t('shader.opacity.peekValue', Math.round(value.value)) : `${Math.round(value.value)}%`}
        onValueChange={updateSlider}
      />
    </div>
  </div>;
}
