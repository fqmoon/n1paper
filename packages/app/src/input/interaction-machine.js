// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { gestureFromPoints, pointDelta } from './gesture.js';

const PINCH_EPSILON = 1e-6;

export class InteractionMachine {
  constructor({ paper, setCursor }) {
    this._paper = paper;
    this._setCursor = setCursor;
    this._state = 'none';
    this._spacePressed = false;
    this._previousPoint = null;
    this._previousGesture = null;
    this._updateCursor();
  }

  pointerDown(points) {
    if (this._state === 'none') {
      if (this._spacePressed) this._enterOnePointerDrag(points[0]);
      else { this._state = 'drawing'; this._paper.beginStroke(points[0]); }
    } else if (this._state === 'drawing') {
      this._paper.cancelStroke();
      this._enterTwoPointerDrag(points);
    } else if (this._state === 'dragging-one') {
      this._enterTwoPointerDrag(points);
    }
    this._updateCursor();
  }

  pointerMove(points, point) {
    if (this._state === 'drawing') {
      this._paper.addStrokePoint(point);
    } else if (this._state === 'dragging-one') {
      if (this._previousPoint) this._paper.pan(...pointDelta(this._previousPoint, point));
      this._previousPoint = point;
    } else if (this._state === 'dragging-two' && points.length === 2) {
      this._updateTwoPointerDrag(points);
    }
  }

  pointerEnd(points, reason) {
    if (this._state === 'drawing') {
      if (reason === 'up') this._paper.endStroke();
      else this._paper.cancelStroke();
      this._enterNone();
    } else if (this._state === 'dragging-two') {
      if (points.length === 1) this._enterOnePointerDrag(points[0]);
      else if (points.length === 0) this._enterNone();
    } else if (this._state === 'dragging-one' && points.length === 0) {
      this._enterNone();
    }
    this._updateCursor();
  }

  _updateTwoPointerDrag(points) {
    const next = gestureFromPoints(points);
    const previous = this._previousGesture;
    if (previous && next.span >= PINCH_EPSILON && previous.span >= PINCH_EPSILON) {
      const zoom = this._paper.getView().zoom * next.span / previous.span;
      this._paper.transformView({
        zoom,
        anchorX: previous.center[0],
        anchorY: previous.center[1],
        targetX: next.center[0],
        targetY: next.center[1],
      });
    }
    this._previousGesture = next;
  }

  wheel(point, deltaY) {
    if (this._state === 'drawing') return;
    this._paper.zoomAt(this._paper.getView().zoom * Math.pow(0.999, deltaY), point.x, point.y);
  }

  setSpacePressed(pressed) {
    if (this._spacePressed === pressed) return;
    this._spacePressed = pressed;
    this._updateCursor();
  }

  _enterNone() {
    this._state = 'none';
    this._previousPoint = null;
    this._previousGesture = null;
  }

  _enterOnePointerDrag(point) {
    this._state = 'dragging-one';
    this._previousPoint = point;
    this._previousGesture = null;
  }

  _enterTwoPointerDrag(points) {
    this._state = 'dragging-two';
    this._previousPoint = null;
    this._previousGesture = gestureFromPoints(points);
  }

  _updateCursor() {
    if (this._state === 'dragging-one' || this._state === 'dragging-two') this._setCursor('grabbing');
    else if (this._state === 'none' && this._spacePressed) this._setCursor('grab');
    else this._setCursor('default');
  }

  reset() {
    if (this._state === 'drawing') this._paper.cancelStroke();
    this._spacePressed = false;
    this._enterNone();
    this._updateCursor();
  }
}
