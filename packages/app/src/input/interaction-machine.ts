// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type { ToolType } from 'n1paper';

import { gestureFromPoints, pointDelta, type Gesture, type InputPoint } from './gesture';
import { StrokeProcessingState, type StrokePoint } from './stroke-processing-state';
import { DEFAULT_POSITION_WINDOW_MS } from './position-hindsight-filter';
import type { DrawingBlockedFeedback, DrawingBlockedListener, DrawingBlockedReason } from './drawing-feedback';

const PINCH_EPSILON = 1e-6;
export const BLOCKED_DRAW_DELAY_MS = 200;
/** How long a pen must stay at its start point before the stroke becomes an Erase gesture. */
export const HOLD_TO_ERASE_DELAY_MS = 500;
interface StrokeBrush { baseWidth: number }
interface InputMaterial { getShaderMetadata(): { readonly acceptStrokes: boolean } }
interface InputLayer { readonly enabled: boolean; getBrushMaterial(): InputMaterial }

export interface InputPaper {
  readonly layers: { readonly active: InputLayer };
  readonly viewLinked: boolean;
  activeBrush: StrokeBrush | null;
  addStrokePoint(point: StrokePoint): void;
  updateActiveStrokeRange(start: number, points: readonly StrokePoint[]): void;
  beginStroke(point: StrokePoint, tool: ToolType): void;
  cancelStroke(): void;
  endStroke(): void;
  getView(): { zoom: number };
  pan(x: number, y: number): void;
  transformView(transform: {
    zoom: number;
    anchorX: number;
    anchorY: number;
    targetX: number;
    targetY: number;
  }): void;
  zoomAt(zoom: number, x: number, y: number): void;
}

type InteractionState = 'none' | 'drawing' | 'blocked-draw' | 'dragging-one' | 'dragging-two';
export type PointerIntent = ToolType | 'pan';

/**
 * The pending hold deadline that may still convert the current stroke into
 * Erase. Being non-null is the whole eligibility condition: a spent deadline
 * and a forfeited one both leave `null`, so "still eligible" and "timer
 * pending" cannot disagree.
 */
interface HoldToEraseDeadline {
  readonly origin: InputPoint;
  readonly tolerance: number;
  readonly timer: ReturnType<typeof setTimeout>;
}

export class InteractionMachine {
  private readonly _paper: InputPaper;
  private readonly _setCursor: (cursor: string) => void;
  private readonly _getEraserWidth: () => number;
  private readonly _strokeProcessing = new StrokeProcessingState();
  private readonly _getPositionWindowMs: () => number;
  private readonly _getSpeedWindowMs: (() => number) | undefined;
  private readonly _getHoldToEraseTolerance: (() => number | null) | undefined;
  private _strokeBaseWidth: number | null;
  private _erasing: boolean;
  private _state: InteractionState;
  private _spacePressed: boolean;
  private _primaryModifierPressed: boolean;
  private _previousPoint: InputPoint | null;
  private _previousGesture: Gesture | null;
  private _hold: HoldToEraseDeadline | null;
  private _lastDrawPoint: InputPoint | null;
  private readonly _onDrawingBlocked: DrawingBlockedListener;
  private readonly _onGestureChanged: (() => void) | undefined;
  private _blockedTimer: ReturnType<typeof setTimeout> | undefined;
  private _blocked: {
    layer: InputLayer;
    material: InputMaterial;
    metadata: ReturnType<InputMaterial['getShaderMetadata']>;
    enabled: boolean;
    feedback: DrawingBlockedFeedback;
    shown: boolean;
  } | null = null;

  constructor({ paper, setCursor, getEraserWidth, getSpeedWindowMs, getPositionWindowMs = () => DEFAULT_POSITION_WINDOW_MS, getHoldToEraseTolerance, onDrawingBlocked = () => {}, onGestureChanged }: {
    paper: InputPaper;
    setCursor: (cursor: string) => void;
    /** Final world-space eraser radius, sampled at gesture start. */
    getEraserWidth: () => number;
    /** Sampled once at the start of each draw stroke. */
    getSpeedWindowMs?: () => number;
    /** Independent position window, sampled once at draw stroke start. */
    getPositionWindowMs?: () => number;
    /**
     * Hold-to-erase tolerance in the same normalized space as input points, sampled
     * once at draw stroke start; null means the gesture is unavailable right now.
     */
    getHoldToEraseTolerance?: () => number | null;
    onDrawingBlocked?: DrawingBlockedListener;
    /**
     * Runs when the gesture becomes a different kind outside a DOM event, which
     * today means only the hold-to-erase conversion. The input layer republishes
     * the pointer snapshot from it.
     */
    onGestureChanged?: () => void;
  }) {
    this._paper = paper;
    this._onDrawingBlocked = onDrawingBlocked;
    this._onGestureChanged = onGestureChanged;
    this._setCursor = setCursor;
    this._getEraserWidth = getEraserWidth;
    this._getSpeedWindowMs = getSpeedWindowMs;
    this._getPositionWindowMs = getPositionWindowMs;
    this._getHoldToEraseTolerance = getHoldToEraseTolerance;
    this._hold = null;
    this._lastDrawPoint = null;
    this._strokeBaseWidth = null;
    this._erasing = false;
    this._state = 'none';
    this._spacePressed = false;
    this._primaryModifierPressed = false;
    this._previousPoint = null;
    this._previousGesture = null;
    this._updateCursor();
  }

  private _blockedReason(): DrawingBlockedReason | null {
    const layer = this._paper.layers.active;
    if (!layer.enabled) return 'layer-disabled';
    return layer.getBrushMaterial().getShaderMetadata().acceptStrokes ? null : 'shader-does-not-accept-strokes';
  }

  private _canDraw() { return this._blockedReason() === null; }
  private _canChangeView() { return this._paper.viewLinked || this._paper.layers.active.enabled; }

  private _clearBlockedFeedback() {
    clearTimeout(this._blockedTimer);
    this._blockedTimer = undefined;
    if (this._blocked?.shown) this._onDrawingBlocked(null);
    this._blocked = null;
  }

  /** Also called after Paper events: the same runtime can adopt a new document. */
  refreshDrawingPolicy() {
    const blocked = this._blocked;
    if (!blocked) return;
    let current = false;
    try {
      const layer = this._paper.layers.active;
      current = layer === blocked.layer && layer.enabled === blocked.enabled
        && layer.getBrushMaterial() === blocked.material
        && blocked.material.getShaderMetadata() === blocked.metadata
        && this._blockedReason() === blocked.feedback.reason;
    } catch { /* A removed Layer or destroyed Paper invalidates this feedback. */ }
    if (!current) this._clearBlockedFeedback();
  }

  private _showBlockedFeedback() {
    this.refreshDrawingPolicy();
    if (this._blocked && !this._blocked.shown) {
      this._blocked.shown = true;
      this._onDrawingBlocked(this._blocked.feedback);
    }
  }

  private _clearHold() {
    if (!this._hold) return;
    clearTimeout(this._hold.timer);
    this._hold = null;
  }

  /** Arms only for a Draw gesture the input layer says may convert; nothing re-arms within one stroke. */
  private _armHold(point: InputPoint) {
    this._clearHold();
    const tolerance = this._getHoldToEraseTolerance?.() ?? null;
    if (tolerance === null) return;
    let hold: HoldToEraseDeadline | null = null;
    const timer = setTimeout(() => {
      // A deadline that was already replaced belongs to an earlier stroke.
      if (!hold || this._hold !== hold) return;
      this._hold = null;
      this._switchToErase(hold.origin);
    }, HOLD_TO_ERASE_DELAY_MS);
    hold = { origin: point, tolerance, timer };
    this._hold = hold;
  }

  /** Leaving the start point forfeits the conversion for the rest of this stroke. */
  private _trackHold(point: InputPoint) {
    const hold = this._hold;
    if (!hold) return;
    const dx = point.x - hold.origin.x;
    const dy = point.y - hold.origin.y;
    if (dx * dx + dy * dy > hold.tolerance * hold.tolerance) this._clearHold();
  }

  /**
   * Discards the provisional Draw preview and starts an Erase gesture at the pen
   * tip. Undo/Redo is untouched: the discarded stroke was never committed.
   */
  private _switchToErase(origin: InputPoint) {
    if (this._state !== 'drawing' || this._erasing) return;
    // A setting turned off, or a Layer that stopped accepting strokes, must not
    // be acted on by a timer armed earlier.
    if ((this._getHoldToEraseTolerance?.() ?? null) === null) return;
    if (!this._canDraw()) return;
    const at = this._lastDrawPoint ?? origin;
    const radius = this._getEraserWidth();
    try {
      this._paper.cancelStroke();
      this._strokeProcessing.reset(0, 0);
      this._paper.beginStroke({ x: at.x, y: at.y, radius }, 'erase');
    } catch (error) {
      this._enterNone();
      throw error;
    }
    this._strokeBaseWidth = radius;
    this._erasing = true;
    this._onGestureChanged?.();
  }

  private _enterBlockedDraw() {
    this._clearBlockedFeedback();
    this._clearHold();
    this._state = 'blocked-draw';
    const layer = this._paper.layers.active;
    const material = layer.getBrushMaterial();
    const reason = this._blockedReason();
    if (!reason) return;
    this._blocked = { layer, material, metadata: material.getShaderMetadata(), enabled: layer.enabled, feedback: { reason }, shown: false };
    this._blockedTimer = setTimeout(() => {
      this._blockedTimer = undefined;
      if (this._state === 'blocked-draw') this._showBlockedFeedback();
    }, BLOCKED_DRAW_DELAY_MS);
  }

  pointerDown(points: InputPoint[], intent: PointerIntent) {
    if (this._state === 'none') {
      this._clearBlockedFeedback();
      this._clearHold();
      if (intent === 'pan') this._enterOnePointerDrag(points[0]);
      else if (!this._canDraw()) this._enterBlockedDraw();
      else {
        const erasing = intent === 'erase';
        let baseWidth = erasing ? this._getEraserWidth() : 0;
        if (!erasing) {
          const brush = this._paper.activeBrush;
          if (!brush) throw new Error('Set a Brush before drawing');
          baseWidth = brush.baseWidth;
        }
        this._strokeProcessing.reset(erasing ? 0 : this._getSpeedWindowMs?.(), erasing ? 0 : this._getPositionWindowMs());
        const start = erasing
          ? { x: points[0].x, y: points[0].y, radius: baseWidth }
          : this._strokeProcessing.push(points[0], baseWidth);
        this._paper.beginStroke(start, intent);
        this._strokeBaseWidth = baseWidth;
        this._erasing = erasing;
        this._state = 'drawing';
        this._lastDrawPoint = points[0];
        if (!erasing) this._armHold(points[0]);
      }
    } else if (this._state === 'drawing') {
      this._paper.cancelStroke();
      this._enterTwoPointerDrag(points);
    } else if (this._state === 'blocked-draw' || this._state === 'dragging-one') {
      this._enterTwoPointerDrag(points);
    }
    this._updateCursor();
  }

  pointerMove(points: InputPoint[], point: InputPoint) {
    if (this._state === 'drawing') {
      if (!this._canDraw()) {
        this._paper.cancelStroke();
        this._enterBlockedDraw();
        this._strokeProcessing.reset(0, 0);
        this._strokeBaseWidth = null;
        this._erasing = false;
        this._updateCursor();
      } else {
        this._trackHold(point);
        const output = this._erasing
          ? { x: point.x, y: point.y, radius: this._strokeBaseWidth! }
          : this._strokeProcessing.push(point, this._strokeBaseWidth!);
        this._paper.addStrokePoint(output);
        if (!this._erasing) {
          this._lastDrawPoint = point;
          const revision = this._strokeProcessing.backfill(this._strokeBaseWidth!);
          if (revision) this._paper.updateActiveStrokeRange(revision.start, revision.points);
        }
      }
    } else if (this._state === 'dragging-one') {
      if (this._previousPoint && this._canChangeView()) this._paper.pan(...pointDelta(this._previousPoint, point));
      this._previousPoint = point;
    } else if (this._state === 'dragging-two' && points.length === 2) {
      this._updateTwoPointerDrag(points);
    }
  }

  pointerEnd(points: InputPoint[], reason: 'up' | 'cancel') {
    if (this._state === 'drawing') {
      try {
        if (reason === 'up' && this._canDraw()) this._paper.endStroke();
        else this._paper.cancelStroke();
      } finally {
        this._enterNone();
      }
    } else if (this._state === 'blocked-draw' && points.length === 0) {
      clearTimeout(this._blockedTimer);
      this._blockedTimer = undefined;
      if (reason === 'up') this._showBlockedFeedback();
      else this._clearBlockedFeedback();
      this._enterNone();
    } else if (this._state === 'dragging-two') {
      if (points.length === 1) this._enterOnePointerDrag(points[0]);
      else if (points.length === 0) this._enterNone();
    } else if (this._state === 'dragging-one' && points.length === 0) {
      this._enterNone();
    }
    this._updateCursor();
  }

  _updateTwoPointerDrag(points: InputPoint[]) {
    const next = gestureFromPoints(points);
    const previous = this._previousGesture;
    if (previous && this._canChangeView() && next.span >= PINCH_EPSILON && previous.span >= PINCH_EPSILON) {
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

  wheel(point: InputPoint, deltaY: number) {
    if (this._state === 'drawing' || !this._canChangeView()) return;
    this._paper.zoomAt(this._paper.getView().zoom * Math.pow(0.999, deltaY), point.x, point.y);
  }

  setSpacePressed(pressed: boolean) {
    if (this._spacePressed === pressed) return;
    this._spacePressed = pressed;
    this._updateCursor();
  }

  /**
   * What the current gesture is doing, in terms the Pointer snapshot can carry.
   * `blocked` means the press was refused (disabled Layer, or a Layer that does
   * not accept strokes), so no stroke exists even though a pointer is down.
   */
  gesture(): 'none' | 'draw' | 'erase' | 'view' | 'blocked' {
    if (this._state === 'drawing') return this._erasing ? 'erase' : 'draw';
    if (this._state === 'blocked-draw') return 'blocked';
    if (this._state === 'dragging-one' || this._state === 'dragging-two') return 'view';
    return 'none';
  }

  /**
   * The tool this gesture actually uses, with the width locked when it started.
   * Null whenever no stroke exists, so the host falls back to its own selection.
   */
  activeGestureTool(): { readonly tool: ToolType; readonly radius: number } | null {
    if (this._state !== 'drawing' || this._strokeBaseWidth === null) return null;
    return { tool: this._erasing ? 'erase' : 'draw', radius: this._strokeBaseWidth };
  }

  isSpacePressed() { return this._spacePressed; }

  setPrimaryModifierPressed(pressed: boolean) {
    if (this._primaryModifierPressed === pressed) return;
    this._primaryModifierPressed = pressed;
    this._updateCursor();
  }

  isPrimaryModifierPressed() { return this._primaryModifierPressed; }

  endActiveStroke() {
    this._clearBlockedFeedback();
    try {
      if (this._state === 'drawing') this._paper.endStroke();
    } finally {
      this._enterNone();
      this._updateCursor();
    }
  }

  _enterNone() {
    this._clearHold();
    this._strokeProcessing.reset(0, 0);
    this._strokeBaseWidth = null;
    this._lastDrawPoint = null;
    this._erasing = false;
    this._state = 'none';
    this._previousPoint = null;
    this._previousGesture = null;
  }

  _enterOnePointerDrag(point: InputPoint) {
    this._clearHold();
    this._strokeProcessing.reset(0, 0);
    this._strokeBaseWidth = null;
    this._erasing = false;
    this._state = 'dragging-one';
    this._previousPoint = point;
    this._previousGesture = null;
  }

  _enterTwoPointerDrag(points: InputPoint[]) {
    this._clearBlockedFeedback();
    this._clearHold();
    this._strokeProcessing.reset(0, 0);
    this._strokeBaseWidth = null;
    this._erasing = false;
    this._state = 'dragging-two';
    this._previousPoint = null;
    this._previousGesture = gestureFromPoints(points);
  }

  _updateCursor() {
    if (this._state === 'dragging-one' || this._state === 'dragging-two') this._setCursor('grabbing');
    else if (this._state === 'none' && (this._spacePressed || this._primaryModifierPressed)) this._setCursor('grab');
    else this._setCursor('crosshair');
  }

  reset() {
    this._clearBlockedFeedback();
    this._clearHold();
    try {
      if (this._state === 'drawing') this._paper.cancelStroke();
    } finally {
      this._spacePressed = false;
      this._primaryModifierPressed = false;
      this._enterNone();
      this._updateCursor();
    }
  }
}
