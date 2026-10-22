// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import clsx from 'clsx';
import { createContext, useContext, useEffect, useLayoutEffect, useRef, type ComponentProps, type RefObject } from 'react';

import { Button, type ButtonProps } from '../button/Button';
import styles from './SelectionGroup.module.css';

interface SelectionGroupContextValue {
  value: string | null;
  disabled: boolean;
  select(value: string): boolean;
}

const SelectionGroupContext = createContext<SelectionGroupContextValue | null>(null);
const groupSelector = '[data-slot="selection-group"]';
const itemSelector = '[data-selection-item]';

export interface SelectionGroupProps extends Omit<ComponentProps<'div'>, 'role' | 'onChange'> {
  value: string | null;
  /** Returning false rejects selection and preserves the keyboard focus. */
  onValueChange(value: string): boolean | void;
  orientation?: 'horizontal' | 'vertical';
  disabled?: boolean;
}

function enabledItems(group: HTMLDivElement) {
  return Array.from(group.querySelectorAll<HTMLButtonElement>(itemSelector))
    .filter((item) => item.closest(groupSelector) === group && !item.disabled);
}

interface IndicatorTarget {
  value: string | null;
  x: number;
  y: number;
  width: number;
  height: number;
}

function useSelectionIndicator(groupRef: RefObject<HTMLDivElement | null>, indicatorRef: RefObject<HTMLSpanElement | null>, value: string | null) {
  const targetRef = useRef<IndicatorTarget | null>(null);
  const animationRef = useRef<Animation | null>(null);

  useLayoutEffect(() => {
    const group = groupRef.current;
    const indicator = indicatorRef.current;
    if (!group || !indicator) return;
    const items = Array.from(group.querySelectorAll<HTMLButtonElement>(itemSelector))
      .filter((item) => item.closest(groupSelector) === group);
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => {
      const selected = items.find((item) => item.getAttribute('aria-checked') === 'true');
      if (!selected) {
        animationRef.current?.cancel();
        indicator.hidden = true;
        targetRef.current = null;
        return;
      }
      const groupRect = group.getBoundingClientRect();
      const itemRect = selected.getBoundingClientRect();
      const next = {
        value,
        x: itemRect.left - groupRect.left - group.clientLeft + group.scrollLeft,
        y: itemRect.top - groupRect.top - group.clientTop + group.scrollTop,
        width: itemRect.width,
        height: itemRect.height,
      };
      const previous = targetRef.current;
      indicator.toggleAttribute('data-disabled', selected.disabled);
      if (previous?.value === value && previous.x === next.x && previous.y === next.y
        && previous.width === next.width && previous.height === next.height) return;
      const animate = previous && previous.value !== value && !reducedMotion.matches;
      // Read the currently painted position before cancelling an interrupted move.
      const current = animate ? getComputedStyle(indicator) : null;
      const from = current ? { transform: current.transform, width: current.width, height: current.height } : null;
      animationRef.current?.cancel();
      const to = { transform: `translate(${next.x}px, ${next.y}px)`, width: `${next.width}px`, height: `${next.height}px` };
      indicator.hidden = false;
      Object.assign(indicator.style, to);
      if (from) animationRef.current = indicator.animate([from, to], { duration: 200, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
      targetRef.current = next;
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(group);
    for (const item of items) observer.observe(item);
    const stopMotion = () => { if (reducedMotion.matches) animationRef.current?.cancel(); };
    reducedMotion.addEventListener('change', stopMotion);
    return () => {
      observer.disconnect();
      reducedMotion.removeEventListener('change', stopMotion);
    };
  });

  useEffect(() => () => { animationRef.current?.cancel(); }, []);
}

/** Controlled, mutually exclusive buttons. Layout and selected appearance belong to the caller. */
export function SelectionGroup({
  value, onValueChange, orientation = 'horizontal', disabled = false,
  children, className, onKeyDown, ref, ...props
}: SelectionGroupProps) {
  const groupRef = useRef<HTMLDivElement | null>(null);
  const indicatorRef = useRef<HTMLSpanElement | null>(null);
  const previousEntry = useRef<{ value: string | null; item: HTMLButtonElement | undefined; index: number } | null>(null);
  const select = (next: string) => !disabled && (next === value || onValueChange(next) !== false);

  // Derive the sole Tab entry from committed DOM order, including wrapped/dynamic items.
  // No selection or item registry is copied into component state.
  useLayoutEffect(() => {
    const group = groupRef.current;
    if (!group) return;
    const items = enabledItems(group);
    const entry = items.find((item) => item.getAttribute('aria-checked') === 'true') ?? items[0];
    for (const item of items) item.tabIndex = item === entry ? 0 : -1;
    const index = entry ? items.indexOf(entry) : -1;
    const previous = previousEntry.current;
    if (!previous || previous.value !== value || previous.item !== entry || previous.index !== index) {
      if (group.contains(document.activeElement)) entry?.focus({ preventScroll: true });
      entry?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    previousEntry.current = { value, item: entry, index };
  });

  useSelectionIndicator(groupRef, indicatorRef, value);

  return <SelectionGroupContext.Provider value={{ value, disabled, select }}>
    <div
      {...props}
      className={clsx(styles.root, className)}
      ref={(element) => {
        groupRef.current = element;
        if (typeof ref === 'function') return ref(element);
        if (ref) ref.current = element;
      }}
      data-slot="selection-group"
      role="radiogroup"
      aria-orientation={orientation}
      aria-disabled={disabled || undefined}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || disabled) return;
        const group = event.currentTarget;
        const target = event.target instanceof Element ? event.target.closest<HTMLButtonElement>(itemSelector) : null;
        if (!target || target.closest(groupSelector) !== group) return;
        const items = enabledItems(group);
        const position = items.indexOf(target);
        if (position < 0) return;
        let nextPosition: number;
        switch (event.key) {
          case 'ArrowDown':
          case 'ArrowRight': nextPosition = (position + 1) % items.length; break;
          case 'ArrowUp':
          case 'ArrowLeft': nextPosition = (position + items.length - 1) % items.length; break;
          case 'Home': nextPosition = 0; break;
          case 'End': nextPosition = items.length - 1; break;
          default: return;
        }
        event.preventDefault();
        const next = items[nextPosition];
        if (select(next.dataset.value!)) next.focus({ preventScroll: true });
      }}
    >
      <span ref={indicatorRef} className={styles.indicator} data-slot="selection-indicator" aria-hidden="true" hidden />
      {children}
    </div>
  </SelectionGroupContext.Provider>;
}

export interface SelectionGroupItemProps extends Omit<ButtonProps, 'value' | 'role' | 'aria-checked' | 'aria-pressed' | 'tabIndex'> {
  value: string;
}

export function SelectionGroupItem({ value, disabled = false, onClick, className, ...props }: SelectionGroupItemProps) {
  const group = useContext(SelectionGroupContext);
  if (!group) throw new Error('SelectionGroupItem must be inside SelectionGroup');
  const selected = group.value === value;
  const unavailable = disabled || group.disabled;

  return <Button
    variant="ghost"
    {...props}
    className={clsx(styles.item, className)}
    data-selection-item=""
    data-value={value}
    type="button"
    role="radio"
    aria-checked={selected}
    tabIndex={selected && !unavailable ? 0 : -1}
    disabled={unavailable}
    onClick={(event) => {
      onClick?.(event);
      if (!event.defaultPrevented && !unavailable) group.select(value);
    }}
  />;
}
