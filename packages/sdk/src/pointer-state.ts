// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/** Pointer device kinds; unknown browser device strings map to UNKNOWN. */
export const POINTER_KIND_UNKNOWN = 0;
export const POINTER_KIND_MOUSE = 1;
export const POINTER_KIND_PEN = 2;
export const POINTER_KIND_TOUCH = 3;

/**
 * What the snapshot's one pointer is doing, as reported by the host.
 *
 * The SDK never derives these from device events: hover, contact, gestures and
 * tool intent are the host's interpretation. `NONE` covers both "no trackable
 * pointer" and "the host did not report", because a Shader cannot tell them
 * apart; `VIEW` is the host saying the pointer is panning or zooming instead of
 * producing a stroke.
 */
export const POINTER_STATE_NONE = 0;
export const POINTER_STATE_DRAW = 1;
export const POINTER_STATE_ERASE = 2;
export const POINTER_STATE_VIEW = 3;
export const POINTER_STATE_HOVER = 4;

/** A transient pointer snapshot in canvas rendering pixels, independent of strokes. */
export interface N1PointerState {
  readonly x: number;
  readonly y: number;
  /** Device kind: POINTER_KIND_*. */
  readonly kind: number;
  /** Host-reported state: POINTER_STATE_*. */
  readonly state: number;
}

/** @internal Initial snapshot; clearing retains the last coordinates and device kind. */
export const DEFAULT_POINTER_STATE: Readonly<N1PointerState> = Object.freeze({
  x: 0, y: 0, kind: POINTER_KIND_UNKNOWN, state: POINTER_STATE_NONE,
});

/** @internal Validate the complete input before returning an owned, GPU-representable copy. */
export function normalizePointerState(state: N1PointerState): Readonly<N1PointerState> {
  if (!state || typeof state !== 'object') throw new TypeError('Pointer state must be an object');
  const { x, y, kind, state: pointerState } = state;
  if (typeof x !== 'number' || typeof y !== 'number'
    || !Number.isFinite(x) || !Number.isFinite(y)
    || !Number.isFinite(Math.fround(x)) || !Number.isFinite(Math.fround(y))) {
    throw new TypeError('Pointer coordinates must be finite f32 values');
  }
  for (const value of [kind, pointerState]) {
    if (!Number.isInteger(value) || value < 0 || value > 0xffff_ffff) {
      throw new TypeError('Pointer kind and state must be u32 integers');
    }
  }
  return Object.freeze({ x: Math.fround(x), y: Math.fround(y), kind, state: pointerState });
}
