// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/** A transient pointer snapshot in canvas rendering pixels, independent of strokes. */
export interface N1PointerState {
  readonly x: number;
  readonly y: number;
  /** 0: unknown, 1: mouse, 2: pen, 3: touch. */
  readonly pointerType: number;
  /** Unmodified PointerEvent.buttons bitfield. */
  readonly buttons: number;
  /** Bit 0: tracked, non-contact hover; pen side buttons may coexist with hover. */
  readonly flags: number;
}

/** @internal Initial snapshot; clearing retains the last coordinates and device type. */
export const DEFAULT_POINTER_STATE: Readonly<N1PointerState> = Object.freeze({
  x: 0, y: 0, pointerType: 0, buttons: 0, flags: 0,
});

/** @internal Validate the complete input before returning an owned, GPU-representable copy. */
export function normalizePointerState(state: N1PointerState): Readonly<N1PointerState> {
  if (!state || typeof state !== 'object') throw new TypeError('Pointer state must be an object');
  const { x, y, pointerType, buttons, flags } = state;
  if (typeof x !== 'number' || typeof y !== 'number'
    || !Number.isFinite(x) || !Number.isFinite(y)
    || !Number.isFinite(Math.fround(x)) || !Number.isFinite(Math.fround(y))) {
    throw new TypeError('Pointer coordinates must be finite f32 values');
  }
  for (const value of [pointerType, buttons, flags]) {
    if (!Number.isInteger(value) || value < 0 || value > 0xffff_ffff) {
      throw new TypeError('Pointer type, buttons and flags must be u32 integers');
    }
  }
  return Object.freeze({ x: Math.fround(x), y: Math.fround(y), pointerType, buttons, flags });
}
