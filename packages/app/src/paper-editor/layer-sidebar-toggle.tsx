// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { GripVertical } from 'lucide-react';
import { useImperativeHandle, useLayoutEffect, useRef, type Ref } from 'react';

import { Button } from '@/components/button/Button';
import { t } from '@/i18n/i18n';

import styles from './layer-sidebar-toggle.module.css';

interface LayerSidebarToggleProps {
  expanded: boolean;
  onToggle(): void;
  /** A document change invalidates feedback even when this component stays mounted. */
  scope: object;
  ref?: Ref<HTMLButtonElement>;
}

/** Keeps decorative motion off the button's stationary hit and focus surface. */
export function LayerSidebarToggle({ expanded, onToggle, scope, ref }: LayerSidebarToggleProps) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const surfaceRef = useRef<HTMLSpanElement>(null);
  const latest = useRef({ expanded, onToggle });
  const controller = useRef<{ sync(expanded: boolean): void; activate(event: MouseEvent): void } | null>(null);
  useImperativeHandle(ref, () => buttonRef.current!, []);

  useLayoutEffect(() => {
    const button = buttonRef.current!;
    const surface = surfaceRef.current!;
    const document = button.ownerDocument;
    const window = document.defaultView!;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const mouseHover = window.matchMedia('(hover: hover) and (pointer: fine)');
    let animation: Animation | null = null;
    let unlockHover: (() => void) | null = null;
    let expectedOpen: boolean | null = null;
    let previousOpen = latest.current.expanded;
    let bounds = button.getBoundingClientRect();

    const cancelAnimation = () => {
      const previous = animation;
      animation = null;
      previous?.cancel();
      delete button.dataset.animating;
    };
    const clearInput = () => {
      delete button.dataset.input;
      delete button.dataset.hover;
    };
    const reset = () => {
      cancelAnimation();
      clearInput();
      // A resize or external close must not re-enable hover under a still mouse.
      bounds = button.getBoundingClientRect();
    };
    const releaseHover = () => {
      unlockHover?.();
      unlockHover = null;
      delete button.dataset.hoverBlocked;
    };
    const blockHover = () => {
      if (unlockHover) return;
      button.dataset.hoverBlocked = '';
      const onMove = (event: PointerEvent) => {
        if (event.pointerType !== 'mouse') return;
        const rect = button.getBoundingClientRect();
        const extendInlineStart = parseFloat(getComputedStyle(button).getPropertyValue('--tab-hit-extend-inline-start'));
        if (event.clientX < rect.left - extendInlineStart || event.clientX >= rect.right
          || event.clientY < rect.top || event.clientY >= rect.bottom) releaseHover();
      };
      // Boundary events can be generated solely by moving the Sidebar. Only a
      // physical mouse move out of the new hit box unlocks the next hover.
      document.addEventListener('pointermove', onMove, { passive: true });
      unlockHover = () => document.removeEventListener('pointermove', onMove);
    };
    const onEnter = (event: PointerEvent) => {
      if (event.pointerType === 'mouse' && mouseHover.matches && !unlockHover) {
        button.dataset.input = 'mouse';
        button.dataset.hover = '';
      }
    };
    const onLeave = () => { delete button.dataset.hover; };
    const onDown = (event: PointerEvent) => {
      if (!event.isPrimary || event.button !== 0) return;
      button.dataset.input = event.pointerType;
      if (event.pointerType !== 'mouse') delete button.dataset.hover;
    };
    const onCancel = () => { clearInput(); };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Enter' || event.key === ' ') clearInput();
    };
    const onClick = (event: MouseEvent) => {
      const pointerType = event instanceof PointerEvent ? event.pointerType : '';
      const mouse = pointerType === 'mouse' || (event.detail > 0 && button.dataset.input === 'mouse');
      // Physical clicks already got their outward motion on pointerdown. detail
      // also covers browsers that deliver touch/pen clicks as plain MouseEvents.
      const pointer = mouse || pointerType === 'touch' || pointerType === 'pen' || event.detail > 0;
      const start = getComputedStyle(surface).transform;
      const interruptedSequence = animation !== null;
      cancelAnimation();
      delete button.dataset.hover;
      if (mouse) blockHover();
      // Capture the operation before Workspace changes the presented mode.
      const opening = !latest.current.expanded;
      expectedOpen = opening;
      if (!reducedMotion.matches) {
        if (!pointer || interruptedSequence) {
          button.dataset.animating = '';
          // CSS transitions outrank WAAPI effects. A quick switch of input
          // must not leave an old mouse return hiding the new click sequence.
          for (const effect of surface.getAnimations()) {
            if (effect instanceof CSSTransition && effect.transitionProperty === 'transform') effect.cancel();
          }
        }
        if (pointer && interruptedSequence) {
          // Preserve the sampled WAAPI position before handing back to CSS.
          surface.style.transform = start;
          void getComputedStyle(surface).transform;
          delete button.dataset.animating;
          surface.style.removeProperty('transform');
        }
        if (!pointer) {
          const css = getComputedStyle(button);
          const peak = css.getPropertyValue(opening ? '--tab-open-press' : '--tab-close-press').trim();
          const outward = parseFloat(css.getPropertyValue('--tab-out-duration'));
          const returning = parseFloat(css.getPropertyValue('--tab-return-duration'));
          const easing = css.getPropertyValue('--tab-easing').trim();
          const current = surface.animate([
            { transform: start, offset: 0, easing },
            { transform: `translateX(${peak})`, offset: outward / (outward + returning), easing },
            { transform: 'translateX(0px)', offset: 1 },
          ], { duration: outward + returning });
          animation = current;
          void current.finished.then(() => {
            if (animation !== current) return;
            animation = null;
            delete button.dataset.animating;
          }, () => { /* Superseded activations and unmount cancel their own effects. */ });
        }
        // Pointer release already targets zero through CSS. It must not replay
        // the outward stage after the click changes aria-expanded.
      }
      latest.current.onToggle();
    };
    const onResize = () => {
      const next = button.getBoundingClientRect();
      if (next.x !== bounds.x || next.y !== bounds.y || next.width !== bounds.width || next.height !== bounds.height) reset();
    };
    const onPreference = () => { if (reducedMotion.matches || !mouseHover.matches) reset(); };
    const onBlur = () => { reset(); releaseHover(); };

    controller.current = {
      activate: onClick,
      sync(open) {
        if (open !== previousOpen) {
          if (expectedOpen !== open) reset();
          expectedOpen = null;
          previousOpen = open;
        }
        // Snapshot our own layout change before ResizeObserver notifications.
        bounds = button.getBoundingClientRect();
      },
    };
    button.addEventListener('pointerenter', onEnter);
    button.addEventListener('pointerleave', onLeave);
    button.addEventListener('pointerdown', onDown);
    button.addEventListener('pointercancel', onCancel);
    button.addEventListener('lostpointercapture', onCancel);
    button.addEventListener('keydown', onKeyDown);
    button.addEventListener('blur', onCancel);
    window.addEventListener('blur', onBlur);
    window.addEventListener('resize', onResize);
    reducedMotion.addEventListener('change', onPreference);
    mouseHover.addEventListener('change', onPreference);
    const observer = new ResizeObserver(onResize);
    const dock = button.parentElement!;
    observer.observe(dock);
    const workspace = dock.closest('.app-shell');
    if (workspace) observer.observe(workspace);

    return () => {
      controller.current = null;
      cancelAnimation();
      clearInput();
      releaseHover();
      observer.disconnect();
      button.removeEventListener('pointerenter', onEnter);
      button.removeEventListener('pointerleave', onLeave);
      button.removeEventListener('pointerdown', onDown);
      button.removeEventListener('pointercancel', onCancel);
      button.removeEventListener('lostpointercapture', onCancel);
      button.removeEventListener('keydown', onKeyDown);
      button.removeEventListener('blur', onCancel);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('resize', onResize);
      reducedMotion.removeEventListener('change', onPreference);
      mouseHover.removeEventListener('change', onPreference);
    };
  }, [scope]);

  useLayoutEffect(() => {
    latest.current = { expanded, onToggle };
    controller.current?.sync(expanded);
  }, [expanded, onToggle, scope]);

  const label = t('layer.sidebar.toggle', expanded);
  return <Button
    ref={buttonRef}
    className={`layer-dock-toggle ${styles.toggle}`}
    variant="indicator"
    size="icon"
    type="button"
    aria-label={label}
    aria-expanded={expanded}
    aria-controls={expanded ? 'layer-sidebar' : undefined}
    title={label}
    onClick={(event) => controller.current?.activate(event.nativeEvent)}
  >
    <span ref={surfaceRef} className={styles.surface} data-slot="button-indicator" aria-hidden="true">
      <GripVertical />
    </span>
  </Button>;
}
