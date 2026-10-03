// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type { ToolType } from 'n1paper';

import { InteractionMachine, type InputPaper, type PointerIntent } from './interaction-machine';
import { viewportSpeed, type InputPoint } from './gesture';

const POINTER_EVENTS = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const;

export class CanvasInput {
  private readonly _canvas: HTMLCanvasElement;
  private readonly _windowTarget: Window;
  private readonly _documentTarget: Document;
  private readonly _pointers: Map<number, InputPoint>;
  private readonly _machine: InteractionMachine;
  private readonly _getActiveTool: () => ToolType;
  private _drawingPointerId: number | null;
  private readonly _listeners: {
    pointerdown: (event: PointerEvent) => void;
    pointermove: (event: PointerEvent) => void;
    pointerup: (event: PointerEvent) => void;
    pointercancel: (event: PointerEvent) => void;
    wheel: (event: WheelEvent) => void;
    contextmenu: (event: MouseEvent) => void;
    keydown: (event: KeyboardEvent) => void;
    keyup: (event: KeyboardEvent) => void;
    blur: () => void;
  };

  constructor({
    canvas,
    paper,
    getActiveTool,
    getEraserWidth,
    windowTarget = window,
    documentTarget = document,
  }: {
    canvas: HTMLCanvasElement;
    paper: InputPaper;
    getActiveTool: () => ToolType;
    /** Final world-space eraser radius, sampled at gesture start. */
    getEraserWidth: () => number;
    windowTarget?: Window;
    documentTarget?: Document;
  }) {
    this._canvas = canvas;
    this._windowTarget = windowTarget;
    this._documentTarget = documentTarget;
    this._pointers = new Map();
    this._getActiveTool = getActiveTool;
    this._machine = new InteractionMachine({ paper, getEraserWidth, setCursor: (cursor) => { canvas.style.cursor = cursor; } });
    this._drawingPointerId = null;

    this._listeners = {
      pointerdown: (event) => this._onPointerDown(event),
      pointermove: (event) => this._onPointerMove(event),
      pointerup: (event) => this._onPointerEnd(event, 'up'),
      pointercancel: (event) => this._onPointerEnd(event, 'cancel'),
      wheel: (event) => this._onWheel(event),
      contextmenu: (event) => event.preventDefault(),
      keydown: (event) => this._onKeyDown(event),
      keyup: (event) => this._onKeyUp(event),
      blur: () => this._reset(),
    };
    for (const type of POINTER_EVENTS) {
      canvas.addEventListener(type, this._listeners[type]);
    }
    canvas.addEventListener('wheel', this._listeners.wheel, { passive: false });
    canvas.addEventListener('contextmenu', this._listeners.contextmenu);
    windowTarget.addEventListener('keydown', this._listeners.keydown);
    windowTarget.addEventListener('keyup', this._listeners.keyup);
    windowTarget.addEventListener('blur', this._listeners.blur);
  }

  _pointFromEvent(event: PointerEvent | WheelEvent, previous: InputPoint | null = null): InputPoint {
    const pointerEvent = event as PointerEvent;
    const rect = this._canvas.getBoundingClientRect();
    const offsetX = Number.isFinite(event.offsetX) ? event.offsetX : event.clientX - rect.left;
    const offsetY = Number.isFinite(event.offsetY) ? event.offsetY : event.clientY - rect.top;
    const point = {
      id: pointerEvent.pointerId,
      type: event.type,
      x: offsetX / rect.width,
      y: -offsetY / rect.width,
      pressure: pointerEvent.pointerType === 'mouse' || pointerEvent.pressure == null ? -1 : pointerEvent.pressure,
      timestampUs: Math.round((performance.timeOrigin + event.timeStamp) * 1000),
      viewportSpeed: 0,
    };
    return { ...point, viewportSpeed: viewportSpeed(previous, point) };
  }

  _getPoints(): InputPoint[] { return [...this._pointers.values()]; }

  _pointerIntent(event: PointerEvent): PointerIntent | null {
    if (event.pointerType !== 'mouse') return this._getActiveTool();
    if (event.button === 2) return 'erase';
    if (event.button === 1) return 'pan';
    if (event.button === 0) return this._machine.isSpacePressed() ? 'pan' : this._getActiveTool();
    return null;
  }

  _onPointerDown(event: PointerEvent) {
    if (this._pointers.size >= 2) return;
    const intent = this._pointerIntent(event);
    if (!intent) return;
    if (event.pointerType === 'mouse' && (event.button === 1 || event.button === 2)) event.preventDefault();
    const point = this._pointFromEvent(event);
    this._pointers.set(point.id, point);
    try {
      this._canvas.setPointerCapture?.(point.id);
      if (this._pointers.size === 1 && intent !== 'pan') this._drawingPointerId = point.id;
      else this._drawingPointerId = null;
      this._machine.pointerDown(this._getPoints(), intent);
    } catch (error) {
      this._reset();
      throw error;
    }
  }

  _onPointerMove(event: PointerEvent) {
    if (!this._pointers.has(event.pointerId)) return;
    try {
      const samples = this._pointers.size === 1 ? this._getMoveSamples(event) : [event];
      for (const sample of samples) {
        const point = this._pointFromEvent(sample, this._pointers.get(event.pointerId) ?? null);
        this._pointers.set(point.id, point);
        this._machine.pointerMove(this._getPoints(), point);
      }
    } catch (error) {
      this._reset();
      throw error;
    }
  }

  _getMoveSamples(event: PointerEvent): PointerEvent[] {
    const samples = event.getCoalescedEvents?.();
    return samples?.length ? samples : [event];
  }

  _onPointerEnd(event: PointerEvent, reason: 'up' | 'cancel') {
    if (!this._pointers.has(event.pointerId)) return;
    try {
      if (reason === 'up' && this._drawingPointerId === event.pointerId) {
        const point = this._pointFromEvent(event, this._pointers.get(event.pointerId) ?? null);
        this._pointers.set(point.id, point);
        this._machine.pointerMove(this._getPoints(), point);
      }
      this._pointers.delete(event.pointerId);
      if (this._drawingPointerId === event.pointerId) this._drawingPointerId = null;
      if (this._canvas.hasPointerCapture?.(event.pointerId)) this._canvas.releasePointerCapture(event.pointerId);
      this._machine.pointerEnd(this._getPoints(), reason);
    } catch (error) {
      this._reset();
      throw error;
    }
  }

  _onWheel(event: WheelEvent) {
    event.preventDefault();
    const point = this._pointFromEvent(event);
    this._machine.wheel(point, event.deltaY);
  }

  _isEditableTarget() {
    const active = this._documentTarget.activeElement;
    return active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA'
      || (active instanceof HTMLElement && active.isContentEditable));
  }

  _onKeyDown(event: KeyboardEvent) {
    if (event.code !== 'Space' || this._isEditableTarget()) return;
    event.preventDefault();
    this._machine.setSpacePressed(true);
  }

  _onKeyUp(event: KeyboardEvent) {
    if (event.code === 'Space') this._machine.setSpacePressed(false);
  }

  endActiveStroke() {
    try {
      this._machine.endActiveStroke();
    } finally {
      this._drawingPointerId = null;
      for (const id of this._pointers.keys()) {
        if (this._canvas.hasPointerCapture?.(id)) this._canvas.releasePointerCapture(id);
      }
      this._pointers.clear();
    }
  }

  _reset() {
    for (const id of this._pointers.keys()) {
      if (this._canvas.hasPointerCapture?.(id)) this._canvas.releasePointerCapture(id);
    }
    this._pointers.clear();
    this._drawingPointerId = null;
    this._machine.reset();
  }

  destroy() {
    this._reset();
    for (const type of POINTER_EVENTS) {
      this._canvas.removeEventListener(type, this._listeners[type]);
    }
    this._canvas.removeEventListener('wheel', this._listeners.wheel);
    this._canvas.removeEventListener('contextmenu', this._listeners.contextmenu);
    this._windowTarget.removeEventListener('keydown', this._listeners.keydown);
    this._windowTarget.removeEventListener('keyup', this._listeners.keyup);
    this._windowTarget.removeEventListener('blur', this._listeners.blur);
  }
}
