// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type { ToolType } from 'n1paper';

import { gestureFromPoints, pointDelta, type Gesture, type InputPoint } from './gesture';
import { DEFAULT_SPEED_WINDOW_MS, isSpeedWindowMs, ViewportSpeedEstimator } from './viewport-speed-estimator';

const PINCH_EPSILON = 1e-6;
interface StrokePoint { x: number; y: number; radius: number }
interface StrokeBrush { baseWidth: number }
interface StartupSample { input: InputPoint; speed: number; output: StrokePoint }
interface StrokeStartup { windowUs: number; samples: StartupSample[] }

/** The default geometry's world-space radius, computed before passing a Point to the SDK. */
function strokeRadius(baseWidth: number, point: InputPoint, viewportSpeed: number): number {
  if (!Number.isFinite(point.pressure) || (point.pressure !== -1 && (point.pressure < 0 || point.pressure > 1))) {
    throw new TypeError('Stroke pressure must be -1 (missing) or a finite number in [0, 1]');
  }
  const pressureFactor = point.pressure === -1 ? 1 : 0.4 + 0.6 * point.pressure;
  const speed = Number.isNaN(viewportSpeed) || viewportSpeed < 0
    ? 0 : Math.min(viewportSpeed, 7);
  return baseWidth * pressureFactor * Math.max(0.3, 1 - speed * 0.1);
}

export interface InputPaper {
  readonly layers: { readonly active: { readonly enabled: boolean } };
  readonly viewLinked: boolean;
  activeBrush: StrokeBrush | null;
  addStrokePoint(point: StrokePoint): void;
  replaceActiveStroke(points: readonly StrokePoint[]): void;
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

export class InteractionMachine {
  private readonly _paper: InputPaper;
  private readonly _setCursor: (cursor: string) => void;
  private readonly _getEraserWidth: () => number;
  private readonly _speedEstimator = new ViewportSpeedEstimator();
  private readonly _getSpeedWindowMs: () => number;
  private _startup: StrokeStartup | null = null;
  private _strokeBaseWidth: number | null;
  private _erasing: boolean;
  private _state: InteractionState;
  private _spacePressed: boolean;
  private _previousPoint: InputPoint | null;
  private _previousGesture: Gesture | null;

  constructor({ paper, setCursor, getEraserWidth, getSpeedWindowMs = () => DEFAULT_SPEED_WINDOW_MS }: {
    paper: InputPaper;
    setCursor: (cursor: string) => void;
    /** Final world-space eraser radius, sampled at gesture start. */
    getEraserWidth: () => number;
    /** Sampled once at the start of each draw stroke. */
    getSpeedWindowMs?: () => number;
  }) {
    this._paper = paper;
    this._setCursor = setCursor;
    this._getEraserWidth = getEraserWidth;
    this._getSpeedWindowMs = getSpeedWindowMs;
    this._strokeBaseWidth = null;
    this._erasing = false;
    this._state = 'none';
    this._spacePressed = false;
    this._previousPoint = null;
    this._previousGesture = null;
    this._updateCursor();
  }

  private _canDraw() { return this._paper.layers.active.enabled; }
  private _canChangeView() { return this._paper.viewLinked || this._paper.layers.active.enabled; }

  pointerDown(points: InputPoint[], intent: PointerIntent) {
    if (this._state === 'none') {
      if (intent === 'pan') this._enterOnePointerDrag(points[0]);
      else if (!this._canDraw()) this._state = 'blocked-draw';
      else {
        const erasing = intent === 'erase';
        let baseWidth = erasing ? this._getEraserWidth() : 0;
        if (!erasing) {
          const brush = this._paper.activeBrush;
          if (!brush) throw new Error('Set a Brush before drawing');
          baseWidth = brush.baseWidth;
        }
        const requestedWindowMs = erasing ? DEFAULT_SPEED_WINDOW_MS : this._getSpeedWindowMs();
        const windowMs = isSpeedWindowMs(requestedWindowMs) ? requestedWindowMs : DEFAULT_SPEED_WINDOW_MS;
        this._speedEstimator.reset(windowMs);
        this._startup = !erasing && windowMs > 0 && Number.isFinite(points[0].timestampUs)
          ? { windowUs: windowMs * 1000, samples: [] } : null;
        const start = this._strokePoint(points[0], baseWidth, erasing);
        this._paper.beginStroke(start, intent);
        this._strokeBaseWidth = baseWidth;
        this._erasing = erasing;
        this._state = 'drawing';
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
        this._state = 'blocked-draw';
        this._speedEstimator.reset();
        this._strokeBaseWidth = null;
        this._startup = null;
        this._erasing = false;
        this._updateCursor();
      } else {
        this._paper.addStrokePoint(this._strokePoint(point, this._strokeBaseWidth, this._erasing));
        this._backfillStartup();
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

  isSpacePressed() { return this._spacePressed; }

  endActiveStroke() {
    if (this._state !== 'drawing') return;
    try {
      this._paper.endStroke();
    } finally {
      this._enterNone();
      this._updateCursor();
    }
  }

  private _strokePoint(point: InputPoint, baseWidth: number | null, erasing: boolean): StrokePoint {
    const speed = erasing ? 0 : this._speedEstimator.push(point);
    const output = {
      x: point.x,
      y: point.y,
      radius: erasing ? baseWidth! : strokeRadius(baseWidth!, point, speed),
    };
    if (this._startup) {
      const samples = this._startup.samples;
      const previous = samples[samples.length - 1]?.input;
      if (!Number.isFinite(point.timestampUs) || (previous && point.timestampUs <= previous.timestampUs)) {
        // Do not estimate the original start across an estimator timestamp rebase.
        this._startup = null;
      } else this._startup.samples.push({ input: { ...point }, speed, output });
    }
    return output;
  }

  private _backfillStartup(): void {
    const startup = this._startup;
    if (!startup || startup.samples.length < 2) return;
    const samples = startup.samples;
    const first = samples[0].input;
    const elapsedUs = samples[samples.length - 1].input.timestampUs - first.timestampUs;
    if (elapsedUs < startup.windowUs) return;
    // The first mature window is the only opportunity to replace this stroke.
    this._startup = null;
    let distance = 0;
    for (let i = 1; i < samples.length; i++) {
      distance += Math.hypot(samples[i].input.x - samples[i - 1].input.x,
        samples[i].input.y - samples[i - 1].input.y);
    }
    const initialSpeed = distance / elapsedUs * 1_000_000;
    if (!(elapsedUs > 0) || !Number.isFinite(initialSpeed)) return;
    const points = samples.map(({ input, speed, output }) => {
      const t = Math.min(1, Math.max(0, (input.timestampUs - first.timestampUs) / startup.windowUs));
      return t === 1 ? output : {
        ...output,
        radius: strokeRadius(this._strokeBaseWidth!, input, initialSpeed * (1 - t) + speed * t),
      };
    });
    this._paper.replaceActiveStroke(points);
  }

  _enterNone() {
    this._speedEstimator.reset();
    this._startup = null;
    this._strokeBaseWidth = null;
    this._erasing = false;
    this._state = 'none';
    this._previousPoint = null;
    this._previousGesture = null;
  }

  _enterOnePointerDrag(point: InputPoint) {
    this._speedEstimator.reset();
    this._startup = null;
    this._strokeBaseWidth = null;
    this._erasing = false;
    this._state = 'dragging-one';
    this._previousPoint = point;
    this._previousGesture = null;
  }

  _enterTwoPointerDrag(points: InputPoint[]) {
    this._speedEstimator.reset();
    this._startup = null;
    this._strokeBaseWidth = null;
    this._erasing = false;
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
    try {
      if (this._state === 'drawing') this._paper.cancelStroke();
    } finally {
      this._spacePressed = false;
      this._enterNone();
      this._updateCursor();
    }
  }
}
