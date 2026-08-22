// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { InteractionMachine } from './interaction-machine.js';

export class CanvasInput {
  constructor({ canvas, paper, windowTarget = window, documentTarget = document }) {
    this._canvas = canvas;
    this._windowTarget = windowTarget;
    this._documentTarget = documentTarget;
    this._pointers = new Map();
    this._machine = new InteractionMachine({ paper, setCursor: (cursor) => { canvas.style.cursor = cursor; } });

    this._listeners = {
      pointerdown: (event) => this._onPointerDown(event),
      pointermove: (event) => this._onPointerMove(event),
      pointerup: (event) => this._onPointerEnd(event, 'up'),
      pointercancel: (event) => this._onPointerEnd(event, 'cancel'),
      wheel: (event) => this._onWheel(event),
      keydown: (event) => this._onKeyDown(event),
      keyup: (event) => this._onKeyUp(event),
      blur: () => this._reset(),
    };
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
      canvas.addEventListener(type, this._listeners[type]);
    }
    canvas.addEventListener('wheel', this._listeners.wheel, { passive: false });
    windowTarget.addEventListener('keydown', this._listeners.keydown);
    windowTarget.addEventListener('keyup', this._listeners.keyup);
    windowTarget.addEventListener('blur', this._listeners.blur);
  }

  _pointFromEvent(event) {
    const rect = this._canvas.getBoundingClientRect();
    const offsetX = Number.isFinite(event.offsetX) ? event.offsetX : event.clientX - rect.left;
    const offsetY = Number.isFinite(event.offsetY) ? event.offsetY : event.clientY - rect.top;
    return {
      id: event.pointerId,
      type: event.type,
      x: offsetX / rect.width,
      y: -offsetY / rect.width,
      pressure: event.pointerType === 'mouse' || event.pressure == null ? -1 : event.pressure,
      tilt: event.altitudeAngle ?? -1,
      ori: event.azimuthAngle ?? -1,
      time: event.timeStamp,
    };
  }

  _getPoints() { return [...this._pointers.values()]; }

  _onPointerDown(event) {
    if (this._pointers.size >= 2) return;
    const point = this._pointFromEvent(event);
    this._pointers.set(point.id, point);
    this._canvas.setPointerCapture?.(point.id);

    this._machine.pointerDown(this._getPoints());
  }

  _onPointerMove(event) {
    if (!this._pointers.has(event.pointerId)) return;
    const point = this._pointFromEvent(event);
    this._pointers.set(point.id, point);
    this._machine.pointerMove(this._getPoints(), point);
  }

  _onPointerEnd(event, reason) {
    if (!this._pointers.has(event.pointerId)) return;
    this._pointers.delete(event.pointerId);
    if (this._canvas.hasPointerCapture?.(event.pointerId)) this._canvas.releasePointerCapture(event.pointerId);

    this._machine.pointerEnd(this._getPoints(), reason);
  }

  _onWheel(event) {
    event.preventDefault();
    const point = this._pointFromEvent(event);
    this._machine.wheel(point, event.deltaY);
  }

  _isEditableTarget() {
    const active = this._documentTarget.activeElement;
    return active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable);
  }

  _onKeyDown(event) {
    if (event.code !== 'Space' || this._isEditableTarget()) return;
    event.preventDefault();
    this._machine.setSpacePressed(true);
  }

  _onKeyUp(event) {
    if (event.code === 'Space') this._machine.setSpacePressed(false);
  }

  _reset() {
    for (const id of this._pointers.keys()) {
      if (this._canvas.hasPointerCapture?.(id)) this._canvas.releasePointerCapture(id);
    }
    this._pointers.clear();
    this._machine.reset();
  }

  destroy() {
    this._reset();
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
      this._canvas.removeEventListener(type, this._listeners[type]);
    }
    this._canvas.removeEventListener('wheel', this._listeners.wheel);
    this._windowTarget.removeEventListener('keydown', this._listeners.keydown);
    this._windowTarget.removeEventListener('keyup', this._listeners.keyup);
    this._windowTarget.removeEventListener('blur', this._listeners.blur);
  }
}
