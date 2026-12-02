// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';

import {
  PointerTracker,
  pointerDeviceType,
  pointerHoverFlags,
  POINTER_HOVER,
  POINTER_TYPE_MOUSE,
  POINTER_TYPE_PEN,
  POINTER_TYPE_TOUCH,
  POINTER_TYPE_UNKNOWN,
} from './pointer-tracker';

const inside = () => true;
const outside = () => false;

function sample(id: number, pointerType: string, buttons: number) {
  return { id, pointerType, clientX: id, clientY: id * 2, buttons };
}

test('maps browser device strings to the public Shader constants', () => {
  expect(pointerDeviceType('mouse')).toBe(POINTER_TYPE_MOUSE);
  expect(pointerDeviceType('pen')).toBe(POINTER_TYPE_PEN);
  expect(pointerDeviceType('touch')).toBe(POINTER_TYPE_TOUCH);
  expect(pointerDeviceType('')).toBe(POINTER_TYPE_UNKNOWN);
  expect(pointerDeviceType('unknown-device')).toBe(POINTER_TYPE_UNKNOWN);
});

test('derives HOVER only for a non-contacting mouse / pen on the canvas', () => {
  expect(pointerHoverFlags(POINTER_TYPE_MOUSE, 0, true)).toBe(POINTER_HOVER);
  expect(pointerHoverFlags(POINTER_TYPE_MOUSE, 4, true)).toBe(0);
  expect(pointerHoverFlags(POINTER_TYPE_PEN, 0, true)).toBe(POINTER_HOVER);
  expect(pointerHoverFlags(POINTER_TYPE_PEN, 2, true)).toBe(POINTER_HOVER);
  expect(pointerHoverFlags(POINTER_TYPE_PEN, 1, true)).toBe(0);
  expect(pointerHoverFlags(POINTER_TYPE_PEN, 32, true)).toBe(0);
  expect(pointerHoverFlags(POINTER_TYPE_PEN, 34, true)).toBe(0);
  expect(pointerHoverFlags(POINTER_TYPE_TOUCH, 0, true)).toBe(0);
  expect(pointerHoverFlags(POINTER_TYPE_UNKNOWN, 0, true)).toBe(0);
  expect(pointerHoverFlags(POINTER_TYPE_PEN, 0, false)).toBe(0);
});

test('passes high button bits through while keeping HOVER off', () => {
  const tracker = new PointerTracker();
  tracker.down(sample(1, 'mouse', 0x8000_0000), true);
  expect(tracker.select(inside)).toMatchObject({ device: POINTER_TYPE_MOUSE, buttons: 0x8000_0000, flags: 0 });
});

test('prefers a capture, then hover, then contact regardless of entry order', () => {
  const tracker = new PointerTracker();
  tracker.move(sample(1, 'mouse', 0), true);
  tracker.down(sample(2, 'touch', 1), true);
  tracker.down(sample(3, 'pen', 1), true);
  tracker.setCaptured(3, true);

  expect(tracker.select(inside)?.id).toBe(3);

  tracker.setCaptured(3, false);
  expect(tracker.select(inside)?.id).toBe(1);

  tracker.cancel(1);
  expect(tracker.select(inside)?.id).toBe(2);
});

test('keeps the current id when ranks tie', () => {
  const tracker = new PointerTracker();
  tracker.move(sample(1, 'mouse', 0), true);
  tracker.move(sample(2, 'mouse', 0), true);

  expect(tracker.select(inside)?.id).toBe(1);
  expect(tracker.select(inside)?.id).toBe(1);
});

test('never selects a non-captured candidate without current tracking evidence', () => {
  const tracker = new PointerTracker();
  tracker.enter(sample(1, 'mouse', 0), true);
  expect(tracker.select(inside)).toBeNull();
  expect(tracker.select(outside)).toBeNull();

  const touchTracker = new PointerTracker();
  touchTracker.enter(sample(1, 'touch', 0), true);
  expect(touchTracker.select(inside)).toBeNull();
  touchTracker.down(sample(1, 'touch', 1), true);
  expect(touchTracker.select(inside)?.id).toBe(1);
});

test('never publishes a candidate that only ever saw boundary events', () => {
  const tracker = new PointerTracker();
  // Chromium synthesises this enter for a hovering pen: type mouse, id 1, no
  // tilt, and no move or leave afterwards.
  tracker.enter(sample(1, 'mouse', 0), true);
  tracker.enter(sample(2, 'pen', 0), true);
  tracker.move(sample(2, 'pen', 0), true);

  expect(tracker.select(inside)?.id).toBe(2);

  // The pen leaves; the boundary-only mouse must not take over as the only left.
  tracker.leave(2);
  expect(tracker.select(inside)).toBeNull();
});

test('publishes a hover that stopped moving once it has position evidence', () => {
  const tracker = new PointerTracker();
  tracker.move(sample(1, 'pen', 0), true);

  expect(tracker.select(inside)?.id).toBe(1);
  expect(tracker.select(inside)?.id).toBe(1);
  expect(tracker.select(inside)).toMatchObject({ flags: POINTER_HOVER });
});

test('never revives hover from a contact candidate on an unexpected capture loss', () => {
  const tracker = new PointerTracker();
  tracker.enter(sample(1, 'pen', 0), true);
  tracker.move(sample(1, 'pen', 0), true);
  tracker.loseCapture(1);
  expect(tracker.select(inside)?.id).toBe(1);

  tracker.clear();
  tracker.down(sample(2, 'pen', 1), true);
  tracker.loseCapture(2);
  expect(tracker.select(inside)).toBeNull();
});

test('force-ending interactions keeps only previously-confirmed hover', () => {
  const tracker = new PointerTracker();
  tracker.enter(sample(1, 'mouse', 0), true);
  tracker.move(sample(1, 'mouse', 0), true);
  tracker.down(sample(2, 'mouse', 1), true);
  tracker.down(sample(3, 'touch', 1), true);

  tracker.endInteractions();
  expect(tracker.select(inside)?.id).toBe(1);

  tracker.cancel(1);
  expect(tracker.select(inside)).toBeNull();
});

test('prunes candidates that no longer have tracking evidence', () => {
  const tracker = new PointerTracker();
  tracker.enter(sample(1, 'mouse', 0), false);
  tracker.down(sample(2, 'pen', 1), false);
  tracker.setCaptured(2, true);

  tracker.prune(outside);
  // The captured interaction is kept; the stale hover is gone.
  expect(tracker.select(inside)?.id).toBe(2);
  tracker.setCaptured(2, false);
  tracker.cancel(2);
  expect(tracker.select(inside)).toBeNull();
});

test('passes released buttons through: a pen side button keeps hover, a tip does not', () => {
  const tracker = new PointerTracker();
  tracker.down(sample(1, 'pen', 1), true);
  expect(tracker.select(inside)).toMatchObject({ device: POINTER_TYPE_PEN, flags: 0, buttons: 1 });

  // A normal release reports buttons 0.
  tracker.up(sample(1, 'pen', 0), true);
  expect(tracker.select(inside)).toMatchObject({ device: POINTER_TYPE_PEN, flags: POINTER_HOVER, buttons: 0 });

  // A pen that lifts its tip while a side button stays held must not be rewritten.
  tracker.down(sample(1, 'pen', 1), true);
  tracker.up(sample(1, 'pen', 2), true);
  expect(tracker.select(inside)).toMatchObject({ device: POINTER_TYPE_PEN, flags: POINTER_HOVER, buttons: 2 });

  // Still-held contact bits keep the candidate out of hover without masking them.
  tracker.down(sample(1, 'pen', 1), true);
  tracker.up(sample(1, 'pen', 1), true);
  expect(tracker.select(inside)).toMatchObject({ device: POINTER_TYPE_PEN, flags: 0, buttons: 1 });
});
