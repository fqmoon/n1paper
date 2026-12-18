// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { POINTER_ACTION_CONTACT, POINTER_ACTION_HOVER, POINTER_ACTION_NONE, POINTER_ACTION_VIEW, TOOL_BRUSH, TOOL_ERASER, TOOL_NONE } from 'n1paper';
import type { N1PointerState, ToolType } from 'n1paper';

import {
  POINTER_EVENT_CANCEL,
  POINTER_EVENT_CAPTURE,
  POINTER_EVENT_DOWN,
  POINTER_EVENT_ENTER,
  POINTER_EVENT_LEAVE,
  POINTER_EVENT_LOST_CAPTURE,
  POINTER_EVENT_MOVE,
  POINTER_EVENT_UP,
  type CanvasDiagnosticsSink,
} from '../diagnostics/recorder';
import { describeElement } from '../diagnostics/describe-element';
import { InteractionMachine, type InputPaper, type PointerIntent } from './interaction-machine';
import type { InputPoint } from './gesture';
import { PointerTracker, pointerDevice, type PointerSample, type PointerSelection } from './pointer-tracker';
import type { DrawingBlockedListener } from './drawing-feedback';

const POINTER_EVENTS = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'pointerenter', 'pointerleave', 'gotpointercapture', 'lostpointercapture'] as const;
const PRIMARY_PAN_CODES = {
  ctrl: ['ControlLeft', 'ControlRight'],
  meta: ['MetaLeft', 'MetaRight'],
} as const;

export type PrimaryPanModifier = 'ctrl' | 'meta';

/**
 * How far the pen may drift while still counting as "not moving", in CSS pixels.
 * A screen-space value keeps the gesture equally easy at every zoom level.
 */
export const HOLD_TO_ERASE_TOLERANCE_PX = 6;

/**
 * The slice of the browser's Navigator that primary-pan detection reads.
 * Declared as a structural subset rather than `Navigator` so the rule can be
 * exercised against platform combinations a real browser never produces
 * (e.g. Win32 reporting macOS) without faking the whole interface. `navigator`
 * itself still satisfies it.
 */
export interface PrimaryPanPlatformInfo {
  readonly platform: string;
  /** UA Client Hints platform: Chromium only, so its absence falls back to `platform`. */
  readonly userAgentData?: { readonly platform?: string };
}

/** Command on Apple platforms, Ctrl elsewhere. A reported platform is authoritative; `navigator.platform` is only the fallback. */
export function detectPrimaryPanModifier(nav: PrimaryPanPlatformInfo = navigator): PrimaryPanModifier {
  const reported = nav.userAgentData?.platform;
  if (reported) return reported === 'macOS' || reported === 'iOS' ? 'meta' : 'ctrl';
  return nav.platform.startsWith('Mac') || nav.platform === 'iPhone' || nav.platform === 'iPad' ? 'meta' : 'ctrl';
}

function boundaryNumber(value: number | undefined, digits: number): string {
  return typeof value === 'number' && Number.isFinite(value) ? value.toFixed(digits) : '?';
}


/**
 * The subset of the Paper runtime CanvasInput needs to publish the Shader
 * Pointer snapshot. Kept separate from InteractionMachine's InputPaper so the
 * Drawing capability set does not grow a rendering concern.
 */
export interface PointerPaper {
  readonly destroyed?: boolean;
  setPointerState(state: N1PointerState): void;
  clearPointerState(): void;
}

interface InputEvents {
  addEventListener(type: 'contentchange' | 'viewchange', listener: () => void): void;
  removeEventListener(type: 'contentchange' | 'viewchange', listener: () => void): void;
}

export class CanvasInput {
  private readonly _canvas: HTMLCanvasElement;
  private readonly _windowTarget: Window;
  private readonly _documentTarget: Document;
  private readonly _pointers: Map<number, InputPoint>;
  private readonly _pointerTracker: PointerTracker;
  /** Optional always-on recorder; null keeps the publish path free of diagnostics work. */
  private readonly _diagnostics: CanvasDiagnosticsSink | null;
  /** Reused scratch for candidate ids, so publication allocates nothing. */
  private readonly _candidateIds = [-1, -1, -1];
  private readonly _pointerPaper: PointerPaper;
  private readonly _machine: InteractionMachine;
  private readonly _getActiveTool: () => ToolType;
  private readonly _getEraserWidth: () => number;
  /**
   * Intent captured at press, so a refused press still reports a tool. Keyed by
   * the pointer that pressed: another pointer's release must not keep a stale
   * intent alive while that pointer is still down.
   */
  private _pressedIntent: { readonly id: number; readonly tool: ToolType } | null = null;
  private readonly _isHoldToEraseEnabled: () => boolean;
  private readonly _isFingerDrawingEnabled: () => boolean;
  private readonly _paper: InputPaper & PointerPaper & InputEvents;
  private readonly _primaryCodes: ReadonlySet<string>;
  private readonly _heldPrimaryCodes = new Set<string>();
  private readonly _onPaperChange = () => { this._machine.refreshDrawingPolicy(); this.republishPointer(); };
  private readonly _listeners: {
    pointerdown: (event: PointerEvent) => void;
    pointermove: (event: PointerEvent) => void;
    pointerup: (event: PointerEvent) => void;
    pointercancel: (event: PointerEvent) => void;
    pointerenter: (event: PointerEvent) => void;
    pointerleave: (event: PointerEvent) => void;
    gotpointercapture: (event: PointerEvent) => void;
    lostpointercapture: (event: PointerEvent) => void;
    wheel: (event: WheelEvent) => void;
    contextmenu: (event: MouseEvent) => void;
    touchstart: (event: TouchEvent) => void;
    keydown: (event: KeyboardEvent) => void;
    keyup: (event: KeyboardEvent) => void;
    blur: () => void;
  };

  constructor({
    canvas,
    paper,
    getActiveTool,
    getEraserWidth,
    getSpeedWindowMs,
    getPositionWindowMs,
    holdToEraseEnabled = () => false,
    /** Whether a finger draws; when off a single finger pans instead. Sampled per press. */
    fingerDrawingEnabled = () => true,
    onDrawingBlocked,
    windowTarget = window,
    documentTarget = document,
    primaryModifier = detectPrimaryPanModifier(),
    diagnostics = null,
  }: {
    canvas: HTMLCanvasElement;
    paper: InputPaper & PointerPaper & InputEvents;
    getActiveTool: () => ToolType;
    /** Final world-space eraser radius, sampled at gesture start. */
    getEraserWidth: () => number;
    /** Speed-estimation window, sampled at draw stroke start. */
    getSpeedWindowMs?: () => number;
    /** Independent position window, sampled at draw stroke start. */
    getPositionWindowMs?: () => number;
    /** Whether a held pen tip may turn the current Draw stroke into Erase. */
    holdToEraseEnabled?: () => boolean;
    /** Whether a finger draws; when off a single finger pans instead. */
    fingerDrawingEnabled?: () => boolean;
    onDrawingBlocked?: DrawingBlockedListener;
    windowTarget?: Window;
    documentTarget?: Document;
    /** Which key arms temporary pan. Tests inject this; the default follows the platform. */
    primaryModifier?: PrimaryPanModifier;
    /** Diagnostics sink; omitted in tests and callers that do not record. */
    diagnostics?: CanvasDiagnosticsSink | null;
  }) {
    this._canvas = canvas;
    this._windowTarget = windowTarget;
    this._documentTarget = documentTarget;
    this._primaryCodes = new Set(PRIMARY_PAN_CODES[primaryModifier]);
    this._pointers = new Map();
    this._pointerTracker = new PointerTracker();
    this._diagnostics = diagnostics;
    this._pointerPaper = paper;
    this._paper = paper;
    this._getActiveTool = getActiveTool;
    this._getEraserWidth = getEraserWidth;
    this._isHoldToEraseEnabled = holdToEraseEnabled;
    this._isFingerDrawingEnabled = fingerDrawingEnabled;
    this._machine = new InteractionMachine({
      paper, getEraserWidth, getSpeedWindowMs, getPositionWindowMs, onDrawingBlocked,
      getHoldToEraseTolerance: () => {
        if (!this._isHoldToEraseEnabled()) return null;
        const width = canvas.getBoundingClientRect().width;
        return width > 0 ? HOLD_TO_ERASE_TOLERANCE_PX / width : null;
      },
      setCursor: (cursor) => { canvas.style.cursor = cursor; },
      // Only the hold-to-erase conversion changes the gesture outside a DOM
      // event; the snapshot has to follow it immediately.
      onGestureChanged: () => this._publishPointer(),
    });
    paper.addEventListener('contentchange', this._onPaperChange);
    paper.addEventListener('viewchange', this._onPaperChange);

    this._listeners = {
      pointerdown: (event) => this._onPointerDown(event),
      pointermove: (event) => this._onPointerMove(event),
      pointerup: (event) => this._onPointerEnd(event, 'up'),
      pointercancel: (event) => this._onPointerEnd(event, 'cancel'),
      pointerenter: (event) => this._onPointerEnter(event),
      pointerleave: (event) => this._onPointerLeave(event),
      gotpointercapture: (event) => this._onGotPointerCapture(event),
      lostpointercapture: (event) => this._onLostPointerCapture(event),
      wheel: (event) => this._onWheel(event),
      contextmenu: (event) => event.preventDefault(),
      touchstart: (event) => event.preventDefault(),
      keydown: (event) => this._onKeyDown(event),
      keyup: (event) => this._onKeyUp(event),
      blur: () => this._reset(),
    };
    for (const type of POINTER_EVENTS) {
      canvas.addEventListener(type, this._listeners[type]);
    }
    canvas.addEventListener('wheel', this._listeners.wheel, { passive: false });
    canvas.addEventListener('contextmenu', this._listeners.contextmenu);
    // iOS tap-and-hold can show the selection loupe despite user-select: none.
    // Cancel native touch gestures here; drawing and transforms use Pointer Events.
    canvas.addEventListener('touchstart', this._listeners.touchstart, { passive: false });
    windowTarget.addEventListener('keydown', this._listeners.keydown);
    windowTarget.addEventListener('keyup', this._listeners.keyup);
    windowTarget.addEventListener('blur', this._listeners.blur);
  }

  _pointFromEvent(event: PointerEvent | WheelEvent): InputPoint {
    const pointerEvent = event as PointerEvent;
    const rect = this._canvas.getBoundingClientRect();
    const offsetX = Number.isFinite(event.offsetX) ? event.offsetX : event.clientX - rect.left;
    const offsetY = Number.isFinite(event.offsetY) ? event.offsetY : event.clientY - rect.top;
    return {
      id: pointerEvent.pointerId,
      type: event.type,
      x: offsetX / rect.width,
      y: -offsetY / rect.width,
      // Only a pen raises the stroke width. A mouse reports a constant, and a touch
      // reports a platform-specific value that is not comparable with a pen's, so
      // both count as missing pressure (baseline width).
      pressure: pointerEvent.pointerType === 'pen' && pointerEvent.pressure != null
        ? pointerEvent.pressure : -1,
      timestampUs: Math.round((performance.timeOrigin + event.timeStamp) * 1000),
    };
  }

  _getPoints(): InputPoint[] { return [...this._pointers.values()]; }

  _pointerIntent(event: PointerEvent): PointerIntent | null {
    // A finger keeps the plain pointer path; turning off finger drawing only
    // moves touch onto the existing single-pointer pan, never the pen or mouse.
    if (event.pointerType === 'touch' && !this._isFingerDrawingEnabled()) return 'pan';
    if (event.pointerType !== 'mouse') return this._getActiveTool();
    if (event.button === 2) return 'erase';
    if (event.button === 1) return 'pan';
    if (event.button === 0) {
      return this._machine.isSpacePressed() || this._machine.isPrimaryModifierPressed() ? 'pan' : this._getActiveTool();
    }
    return null;
  }

  _pointerSample(event: PointerEvent): PointerSample {
    return {
      id: event.pointerId,
      pointerType: event.pointerType,
      clientX: event.clientX,
      clientY: event.clientY,
      buttons: event.buttons,
    };
  }

  _isInside(clientX: number, clientY: number): boolean {
    const rect = this._canvas.getBoundingClientRect();
    return clientX >= rect.left && clientX < rect.left + rect.width
      && clientY >= rect.top && clientY < rect.top + rect.height;
  }

  _syncPointerCapture(id: number): void {
    this._pointerTracker.setCaptured(id, this._pointers.has(id) && this._canvas.hasPointerCapture?.(id) === true);
  }

  /**
   * Publishes the selected candidate in canvas rendering pixels. No candidate,
   * a zero-sized target, or non-finite coordinates clear the active state rather
   * than inventing a position or hover.
   */
  _publishPointer(): void {
    if (this._pointerPaper.destroyed === true) return;
    const selected = this._pointerTracker.select((x, y) => this._isInside(x, y));
    const candidateCount = this._diagnostics ? this._pointerTracker.collectCandidateIds(this._candidateIds) : 0;
    if (!selected) {
      this._recordPointerPublish(null, -1, -1, candidateCount);
      this._pointerPaper.clearPointerState();
      return;
    }
    const rect = this._canvas.getBoundingClientRect();
    const width = rect.width;
    const height = rect.height;
    const backingWidth = this._canvas.width;
    const backingHeight = this._canvas.height;
    if (!(width > 0) || !(height > 0) || !(backingWidth > 0) || !(backingHeight > 0)) {
      this._recordPointerPublish(selected, -1, -1, candidateCount);
      this._pointerPaper.clearPointerState();
      return;
    }
    const x = (selected.clientX - rect.left) * backingWidth / width;
    const y = (selected.clientY - rect.top) * backingHeight / height;
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      this._recordPointerPublish(selected, -1, -1, candidateCount);
      this._pointerPaper.clearPointerState();
      return;
    }
    this._recordPointerPublish(selected, x, y, candidateCount);
    this._pointerPaper.setPointerState({
      x,
      y,
      device: selected.device,
      action: this._pointerActionFor(selected),
      ...this._toolSnapshot(),
    });
  }

  /**
   * Republishes the snapshot the host already holds after a tool or width change.
   * Tool intent has no channel of its own: the pointer event is what carries it,
   * so a tool switch re-sends the same pointer with the new tool fields.
   */
  republishPointer(): void { this._publishPointer(); }

  /**
   * The tool the pointer intends to use and the width it would use now. A live
   * stroke outranks the press intent, which outranks the toolbar selection; the
   * width comes from the gesture when it exists, and from the tool otherwise.
   */
  private _toolSnapshot(): { readonly toolType: number; readonly toolSize: number } {
    const gesture = this._machine.activeGestureTool();
    const pressed = this._pressedIntent;
    const tool = gesture?.tool
      ?? (pressed && this._pointers.has(pressed.id) ? pressed.tool : null)
      ?? this._getActiveTool();
    const size = gesture
      ? gesture.radius
      : tool === 'erase' ? this._getEraserWidth() : this._paper.activeBrush?.baseWidth ?? 0;
    return { toolType: tool === 'erase' ? TOOL_ERASER : TOOL_BRUSH, toolSize: size };
  }

  /**
   * The host's reading of what this pointer is doing. Writing and erasing are
   * the same action (contact); the intended tool tells them apart. A stroke that
   * actually exists outranks hover, so a refused press and a view gesture both
   * publish NONE/VIEW instead of pretending the pointer is drawing.
   */
  private _pointerActionFor(selected: PointerSelection): number {
    switch (this._machine.gesture()) {
      case 'draw':
      case 'erase': return POINTER_ACTION_CONTACT;
      case 'view': return POINTER_ACTION_VIEW;
      default: break;
    }
    return selected.hovering ? POINTER_ACTION_HOVER : POINTER_ACTION_NONE;
  }

  /** Diagnostics only: the sample mirrors what this publication actually decided. */
  private _recordPointerPublish(selected: PointerSelection | null, renderX: number, renderY: number, candidateCount: number): void {
    if (!this._diagnostics) return;
    const tool = this._toolSnapshot();
    if (!selected) {
      // This publication clears the snapshot, so the row reports the cleared
      // values rather than the tool the host would have published.
      this._diagnostics.recordPointerPublish(-1, 0, 0, -1, -1, renderX, renderY, candidateCount, this._candidateIds, TOOL_NONE, 0);
      return;
    }
    this._diagnostics.recordPointerPublish(
      selected.id, selected.device, this._pointerActionFor(selected),
      selected.clientX, selected.clientY, renderX, renderY, candidateCount, this._candidateIds, tool.toolType, tool.toolSize,
    );
  }

  private _recordPointerEvent(kind: number, sample: PointerSample, inside: boolean): void {
    if (!this._diagnostics) return;
    this._diagnostics.recordPointerEvent(
      kind, sample.id, pointerDevice(sample.pointerType), sample.buttons, sample.clientX, sample.clientY, inside,
    );
  }

  /**
   * Boundary events are the only place the DOM identity of a synthesized pointer
   * is visible, so they carry what the numeric sample cannot: target, the element
   * actually under the coordinates, and the pointer's raw physical fields.
   * Diagnostics only; the tracker never reads any of it.
   */
  private _recordPointerBoundary(kind: string, event: PointerEvent, inside: boolean): void {
    const record = this._diagnostics?.recordPointerBoundary;
    if (!record) return;
    let hit = 'unavailable';
    try {
      hit = describeElement(this._canvas.ownerDocument?.elementFromPoint(event.clientX, event.clientY) ?? null);
    } catch {
      hit = 'unavailable';
    }
    record.call(this._diagnostics, kind, [
      `${event.pointerType || 'unknown'} id=${event.pointerId}`,
      `btn=${boundaryNumber(event.buttons, 0)}`,
      `@${boundaryNumber(event.clientX, 1)},${boundaryNumber(event.clientY, 1)}`,
      `inside=${inside ? 'yes' : 'no'}`,
      `primary=${String(event.isPrimary)}`,
      `pressure=${boundaryNumber(event.pressure, 3)}`,
      `tilt=${boundaryNumber(event.tiltX, 0)},${boundaryNumber(event.tiltY, 0)}`,
      `trusted=${String(event.isTrusted)}`,
      `target=${describeElement(event.target)}`,
      `related=${describeElement(event.relatedTarget as EventTarget | null)}`,
      `hit=${hit}`,
    ].join(' '));
  }

  /** Recomputes the snapshot from stored candidate positions after a resize. */
  refreshPointer(): void {
    const rect = this._canvas.getBoundingClientRect();
    // A zero-sized layout cannot confirm tracking; keep candidates until a real
    // size is known, then drop anything that no longer has evidence.
    if (rect.width > 0 && rect.height > 0) this._pointerTracker.prune((x, y) => this._isInside(x, y));
    this._publishPointer();
  }

  _onPointerEnter(event: PointerEvent) {
    const sample = this._pointerSample(event);
    const inside = this._isInside(sample.clientX, sample.clientY);
    this._recordPointerEvent(POINTER_EVENT_ENTER, sample, inside);
    this._recordPointerBoundary('enter', event, inside);
    this._pointerTracker.enter(sample, inside);
    this._publishPointer();
  }

  _onPointerLeave(event: PointerEvent) {
    const sample = this._pointerSample(event);
    const inside = this._isInside(sample.clientX, sample.clientY);
    this._recordPointerEvent(POINTER_EVENT_LEAVE, sample, inside);
    this._recordPointerBoundary('leave', event, inside);
    this._pointerTracker.leave(event.pointerId);
    this._publishPointer();
  }

  _onGotPointerCapture(event: PointerEvent) {
    const sample = this._pointerSample(event);
    this._recordPointerEvent(POINTER_EVENT_CAPTURE, sample, this._isInside(sample.clientX, sample.clientY));
    this._syncPointerCapture(event.pointerId);
    this._publishPointer();
  }

  _onLostPointerCapture(event: PointerEvent) {
    const id = event.pointerId;
    const sample = this._pointerSample(event);
    this._recordPointerEvent(POINTER_EVENT_LOST_CAPTURE, sample, this._isInside(sample.clientX, sample.clientY));
    if (this._pointers.has(id)) {
      // An unexpected loss while still drawing also ends the Drawing interaction.
      try {
        this._pointers.delete(id);
        if (this._pressedIntent?.id === id) this._pressedIntent = null;
        this._machine.pointerEnd(this._getPoints(), 'cancel');
      } catch (error) {
        this._reset();
        throw error;
      }
      this._pointerTracker.cancel(id);
    } else {
      this._pointerTracker.loseCapture(id);
    }
    this._publishPointer();
  }

  _onPointerDown(event: PointerEvent) {
    const sample = this._pointerSample(event);
    const inside = this._isInside(sample.clientX, sample.clientY);
    this._recordPointerEvent(POINTER_EVENT_DOWN, sample, inside);
    this._pointerTracker.down(sample, inside);
    try {
      if (this._pointers.size >= 2) return;
      const intent = this._pointerIntent(event);
      if (!intent) return;
      // Remembered even when the press is refused: the tool is what the pointer
      // intends, not what the Layer was willing to start.
      if (event.pointerType === 'mouse' && (event.button === 1 || event.button === 2)) event.preventDefault();
      const point = this._pointFromEvent(event);
      this._pressedIntent = intent === 'pan' ? null : { id: point.id, tool: intent };
      this._pointers.set(point.id, point);
      try {
        this._canvas.setPointerCapture?.(point.id);
        this._machine.pointerDown(this._getPoints(), intent);
      } catch (error) {
        this._reset();
        throw error;
      }
    } finally {
      this._syncPointerCapture(event.pointerId);
      this._publishPointer();
    }
  }

  _onPointerMove(event: PointerEvent) {
    const sample = this._pointerSample(event);
    const inside = this._isInside(sample.clientX, sample.clientY);
    this._recordPointerEvent(POINTER_EVENT_MOVE, sample, inside);
    this._pointerTracker.move(sample, inside);
    try {
      if (!this._pointers.has(event.pointerId)) return;
      const samples = this._pointers.size === 1 ? this._getMoveSamples(event) : [event];
      for (const sample of samples) {
        const point = this._pointFromEvent(sample);
        this._pointers.set(point.id, point);
        this._machine.pointerMove(this._getPoints(), point);
      }
    } catch (error) {
      this._reset();
      throw error;
    } finally {
      this._publishPointer();
    }
  }

  _getMoveSamples(event: PointerEvent): PointerEvent[] {
    const samples = event.getCoalescedEvents?.();
    return samples?.length ? samples : [event];
  }

  _onPointerEnd(event: PointerEvent, reason: 'up' | 'cancel') {
    const sample = this._pointerSample(event);
    const inside = this._isInside(sample.clientX, sample.clientY);
    this._recordPointerEvent(reason === 'up' ? POINTER_EVENT_UP : POINTER_EVENT_CANCEL, sample, inside);
    if (reason === 'up') this._pointerTracker.up(sample, inside);
    else this._pointerTracker.cancel(event.pointerId);
    try {
      if (!this._pointers.has(event.pointerId)) return;
      this._pointers.delete(event.pointerId);
      if (this._pressedIntent?.id === event.pointerId) this._pressedIntent = null;
      if (this._canvas.hasPointerCapture?.(event.pointerId)) this._canvas.releasePointerCapture(event.pointerId);
      this._machine.pointerEnd(this._getPoints(), reason);
    } catch (error) {
      this._reset();
      throw error;
    } finally {
      this._publishPointer();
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
    if (this._primaryCodes.has(event.code)) {
      this._heldPrimaryCodes.add(event.code);
      this._machine.setPrimaryModifierPressed(true);
      return;
    }
    if (event.code !== 'Space' || this._isEditableTarget()) return;
    event.preventDefault();
    this._machine.setSpacePressed(true);
  }

  _onKeyUp(event: KeyboardEvent) {
    if (this._primaryCodes.has(event.code)) {
      this._heldPrimaryCodes.delete(event.code);
      this._machine.setPrimaryModifierPressed(this._heldPrimaryCodes.size > 0);
      return;
    }
    if (event.code === 'Space') this._machine.setSpacePressed(false);
  }

  endActiveStroke() {
    try {
      this._machine.endActiveStroke();
    } finally {
      for (const id of this._pointers.keys()) {
        if (this._canvas.hasPointerCapture?.(id)) this._canvas.releasePointerCapture(id);
      }
      this._pointers.clear();
      this._pointerTracker.endInteractions();
      this._pressedIntent = null;
      this._publishPointer();
    }
  }

  _reset() {
    for (const id of this._pointers.keys()) {
      if (this._canvas.hasPointerCapture?.(id)) this._canvas.releasePointerCapture(id);
    }
    this._pointers.clear();
    this._pointerTracker.clear();
    this._heldPrimaryCodes.clear();
    this._pressedIntent = null;
    this._machine.reset();
    this._publishPointer();
  }

  destroy() {
    this._paper.removeEventListener('contentchange', this._onPaperChange);
    this._paper.removeEventListener('viewchange', this._onPaperChange);
    this._reset();
    for (const type of POINTER_EVENTS) {
      this._canvas.removeEventListener(type, this._listeners[type]);
    }
    this._canvas.removeEventListener('wheel', this._listeners.wheel);
    this._canvas.removeEventListener('contextmenu', this._listeners.contextmenu);
    this._canvas.removeEventListener('touchstart', this._listeners.touchstart);
    this._windowTarget.removeEventListener('keydown', this._listeners.keydown);
    this._windowTarget.removeEventListener('keyup', this._listeners.keyup);
    this._windowTarget.removeEventListener('blur', this._listeners.blur);
  }
}
