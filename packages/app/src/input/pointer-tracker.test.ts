// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';

import {
  PointerTracker,
  pointerDevice,
  isHovering,
  POINTER_DEVICE_MOUSE,
  POINTER_DEVICE_PEN,
  POINTER_DEVICE_TOUCH,
  POINTER_DEVICE_UNKNOWN,
} from './pointer-tracker';

const inside = () => true;
const outside = () => false;

function sample(id: number, pointerType: string, buttons: number) {
  return { id, pointerType, clientX: id, clientY: id * 2, buttons };
}

test('maps browser device strings to the public Shader kinds', () => {
  expect(pointerDevice('mouse')).toBe(POINTER_DEVICE_MOUSE);
  expect(pointerDevice('pen')).toBe(POINTER_DEVICE_PEN);
  expect(pointerDevice('touch')).toBe(POINTER_DEVICE_TOUCH);
  expect(pointerDevice('')).toBe(POINTER_DEVICE_UNKNOWN);
  expect(pointerDevice('unknown-device')).toBe(POINTER_DEVICE_UNKNOWN);
});

test('reports hover only for a non-contacting mouse / pen on the canvas', () => {
  expect(isHovering(POINTER_DEVICE_MOUSE, 0, true)).toBe(true);
  expect(isHovering(POINTER_DEVICE_MOUSE, 4, true)).toBe(false);
  expect(isHovering(POINTER_DEVICE_PEN, 0, true)).toBe(true);
  expect(isHovering(POINTER_DEVICE_PEN, 2, true)).toBe(true);
  expect(isHovering(POINTER_DEVICE_PEN, 1, true)).toBe(false);
  expect(isHovering(POINTER_DEVICE_PEN, 32, true)).toBe(false);
  expect(isHovering(POINTER_DEVICE_PEN, 34, true)).toBe(false);
  expect(isHovering(POINTER_DEVICE_TOUCH, 0, true)).toBe(false);
  expect(isHovering(POINTER_DEVICE_UNKNOWN, 0, true)).toBe(false);
  expect(isHovering(POINTER_DEVICE_PEN, 0, false)).toBe(false);
});

test('keeps high button bits out of hover without masking them', () => {
  const tracker = new PointerTracker();
  tracker.down(sample(1, 'mouse', 0x8000_0000), true);
  expect(tracker.select(inside)).toMatchObject({ device: POINTER_DEVICE_MOUSE, hovering: false });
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
  expect(tracker.select(inside)).toMatchObject({ hovering: true });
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

test('a released pen side button keeps hover while a tip or eraser does not', () => {
  const tracker = new PointerTracker();
  tracker.down(sample(1, 'pen', 1), true);
  expect(tracker.select(inside)).toMatchObject({ device: POINTER_DEVICE_PEN, hovering: false });

  // A normal release reports buttons 0.
  tracker.up(sample(1, 'pen', 0), true);
  expect(tracker.select(inside)).toMatchObject({ device: POINTER_DEVICE_PEN, hovering: true });

  // A pen that lifts its tip while a side button stays held must not be rewritten.
  tracker.down(sample(1, 'pen', 1), true);
  tracker.up(sample(1, 'pen', 2), true);
  expect(tracker.select(inside)).toMatchObject({ device: POINTER_DEVICE_PEN, hovering: true });

  // Still-held contact bits keep the candidate out of hover.
  tracker.down(sample(1, 'pen', 1), true);
  tracker.up(sample(1, 'pen', 1), true);
  expect(tracker.select(inside)).toMatchObject({ device: POINTER_DEVICE_PEN, hovering: false });
});
