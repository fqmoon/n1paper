// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/** Pointer devices; unknown browser device strings map to UNKNOWN. */
export const POINTER_DEVICE_UNKNOWN = 0;
export const POINTER_DEVICE_MOUSE = 1;
export const POINTER_DEVICE_PEN = 2;
export const POINTER_DEVICE_TOUCH = 3;

/**
 * What the host reports the snapshot's one pointer as doing right now.
 *
 * The SDK never derives this from device events: hover, contact and view
 * gestures are the host's interpretation. `NONE` covers both "no trackable
 * pointer" and "the host did not report", because a Shader cannot tell them
 * apart; `VIEW` says the pointer is panning or zooming instead of drawing.
 * Writing and erasing are not separate actions — they are `CONTACT` plus the
 * intended tool, because the action describes what the pointer is doing and the
 * tool describes what it would do it with.
 */
export const POINTER_ACTION_NONE = 0;
export const POINTER_ACTION_HOVER = 1;
export const POINTER_ACTION_CONTACT = 2;
export const POINTER_ACTION_VIEW = 3;

/**
 * The tool the pointer intends to use; `NONE` means there is no tool, not that
 * the host failed to report one.
 */
export const TOOL_NONE = 0;
export const TOOL_BRUSH = 1;
export const TOOL_ERASER = 2;

/** A transient pointer snapshot in canvas rendering pixels, independent of strokes. */
export interface N1PointerState {
  readonly x: number;
  readonly y: number;
  /** Device: POINTER_DEVICE_*. */
  readonly device: number;
  /** Host-reported action: POINTER_ACTION_*. */
  readonly action: number;
  /** Tool this pointer intends to use: TOOL_*. There is no tool without a pointer. */
  readonly toolType: number;
  /** World-space radius, locked for the duration of a gesture; 0 when toolType is TOOL_NONE. */
  readonly toolSize: number;
}

/** @internal Initial snapshot; clearing retains the last coordinates and device. */
export const DEFAULT_POINTER_STATE: Readonly<N1PointerState> = Object.freeze({
  x: 0, y: 0, device: POINTER_DEVICE_UNKNOWN, action: POINTER_ACTION_NONE,
  toolType: TOOL_NONE, toolSize: 0,
});

/** @internal Validate the complete input before returning an owned, GPU-representable copy. */
export function normalizePointerState(state: N1PointerState): Readonly<N1PointerState> {
  if (!state || typeof state !== 'object') throw new TypeError('Pointer state must be an object');
  const { x, y, device, action, toolType, toolSize } = state;
  if (typeof x !== 'number' || typeof y !== 'number'
    || !Number.isFinite(x) || !Number.isFinite(y)
    || !Number.isFinite(Math.fround(x)) || !Number.isFinite(Math.fround(y))) {
    throw new TypeError('Pointer coordinates must be finite f32 values');
  }
  for (const value of [device, action, toolType]) {
    if (!Number.isInteger(value) || value < 0 || value > 0xffff_ffff) {
      throw new TypeError('Pointer device, action and tool type must be u32 integers');
    }
  }
  if (typeof toolSize !== 'number' || !Number.isFinite(toolSize) || toolSize < 0
    || !Number.isFinite(Math.fround(toolSize))) {
    throw new TypeError('Tool size must be a finite non-negative f32 value');
  }
  // "No tool" has exactly one representation: a non-zero size is dropped instead
  // of kept next to TOOL_NONE.
  return Object.freeze({
    x: Math.fround(x), y: Math.fround(y), device, action, toolType,
    toolSize: toolType === TOOL_NONE ? 0 : Math.fround(toolSize),
  });
}
