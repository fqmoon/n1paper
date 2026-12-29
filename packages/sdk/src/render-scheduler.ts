// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

export interface RenderSchedulerOptions {
  requestAnimationFrame?: (callback: (timestamp: number) => void) => number;
  cancelAnimationFrame?: (handle: number) => void;
}

/** @internal Bitmask describing why a scheduled render callback is executing. */
export const RenderFrameReason = {
  Ordinary: 1 << 0,
  Continuous: 1 << 1,
  // Convenience alias for Ordinary | Continuous, not an independent reason.
  Mixed: (1 << 0) | (1 << 1),
} as const;

/** @internal A non-empty combination of known render reasons. */
export type RenderFrameReason = (typeof RenderFrameReason)[keyof typeof RenderFrameReason];

/** Configuration for a continuous render source. */
export interface ContinuousRenderSourceOptions {
  /** 0 means display-rate; positive values are the maximum continuous FPS. */
  frameRate?: number;
}

/** An independently owned source that keeps the scheduler's RAF chain alive. */
export interface ContinuousRenderSource {
  readonly active: boolean;
  readonly frameRate: number;
  setFrameRate(frameRate: number): void;
  release(): void;
}

type SourceState = {
  active: boolean;
  frameRate: number;
};

type ContinuousSchedule = {
  frameRate: number;
  nextDueAt: number;
};

// Absorbs timestamp jitter between callbacks; it only lets a callback landing
// just before the planned moment render that frame, and is capped at an eighth
// of the period so it never widens the grid.
const SCHEDULE_TOLERANCE_MAX_MS = 2;

function normalizeFrameRate(frameRate: number | undefined): number {
  const value = frameRate ?? 0;
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError('continuous render frameRate must be a finite non-negative number');
  }
  return value;
}

/** Schedules ordinary requests and independently owned continuous render sources. */
export class RenderScheduler {
  private readonly _render: (timestamp: number, reason: RenderFrameReason) => void;
  private readonly _requestAnimationFrame: (callback: (timestamp: number) => void) => number;
  private readonly _cancelAnimationFrame: (handle: number) => void;
  private readonly _continuousSources = new Set<SourceState>();
  private _rafHandle: number | null = null;
  private _ordinaryRequestPending = false;
  private _schedule: ContinuousSchedule | null = null;
  private _generation = 0;
  private _stopped = false;

  constructor(render: (timestamp: number, reason: RenderFrameReason) => void, options: RenderSchedulerOptions = {}) {
    this._render = render;
    this._requestAnimationFrame = options.requestAnimationFrame
      ?? ((callback) => globalThis.requestAnimationFrame(callback));
    this._cancelAnimationFrame = options.cancelAnimationFrame
      ?? ((handle) => globalThis.cancelAnimationFrame(handle));
  }

  get hasPendingFrame(): boolean {
    return this._rafHandle !== null;
  }

  get stopped(): boolean {
    return this._stopped;
  }

  requestFrame(): void {
    if (this._stopped) return;
    this._ordinaryRequestPending = true;
    this._scheduleFrame();
  }

  createContinuousSource(options: ContinuousRenderSourceOptions = {}): ContinuousRenderSource {
    const state: SourceState = {
      active: false,
      frameRate: normalizeFrameRate(options.frameRate),
    };

    if (!this._stopped) {
      state.active = true;
      this._continuousSources.add(state);
      this._scheduleFrame();
    }

    return {
      get active() { return state.active; },
      get frameRate() { return state.frameRate; },
      setFrameRate: (frameRate: number) => {
        if (!state.active || this._stopped) return;
        state.frameRate = normalizeFrameRate(frameRate);
      },
      release: () => {
        if (!state.active) return;
        state.active = false;
        this._continuousSources.delete(state);
        if (!this._hasContinuousSource()) this._schedule = null;
        this._cancelIdleFrame();
      },
    };
  }

  stop(): void {
    if (this._stopped) return;
    this._stopped = true;
    this._generation += 1;
    this._ordinaryRequestPending = false;
    for (const source of this._continuousSources) source.active = false;
    this._continuousSources.clear();
    this._schedule = null;
    this._cancelPendingFrame();
  }

  private _hasContinuousSource(): boolean {
    return this._continuousSources.size > 0;
  }

  private _continuousFrameRate(): number {
    let frameRate = 0;
    for (const source of this._continuousSources) {
      // A zero-FPS source explicitly requests display-rate scheduling.
      if (source.frameRate === 0) return 0;
      frameRate = Math.max(frameRate, source.frameRate);
    }
    return frameRate;
  }

  private _currentSchedule(frameRate: number, timestamp: number): ContinuousSchedule {
    const schedule = this._schedule;
    if (schedule && schedule.frameRate === frameRate) return schedule;
    // Entering continuous mode, changing the rate or returning from display rate
    // starts a fresh schedule; the anchoring callback renders immediately.
    const anchored: ContinuousSchedule = { frameRate, nextDueAt: timestamp };
    this._schedule = anchored;
    return anchored;
  }

  private _scheduleFrame(): void {
    if (this._stopped || this._rafHandle !== null) return;

    const generation = this._generation;
    try {
      this._rafHandle = this._requestAnimationFrame((timestamp) => {
        if (this._stopped || this._generation !== generation) return;
        this._rafHandle = null;

        // A source can have been released between scheduling and callback
        // delivery. Avoid rendering a stale continuous-only frame.
        const hasOrdinaryRequest = this._ordinaryRequestPending;
        const hasContinuousSource = this._hasContinuousSource();
        let schedule: ContinuousSchedule | null = null;
        let tolerance = 0;
        let hasDueContinuousFrame = false;
        if (hasContinuousSource) {
          const frameRate = this._continuousFrameRate();
          if (frameRate === 0) {
            this._schedule = null;
            hasDueContinuousFrame = true;
          } else {
            schedule = this._currentSchedule(frameRate, timestamp);
            tolerance = Math.min(SCHEDULE_TOLERANCE_MAX_MS, 1000 / frameRate / 8);
            hasDueContinuousFrame = timestamp >= schedule.nextDueAt - tolerance;
          }
        } else {
          this._schedule = null;
        }
        if (!hasOrdinaryRequest && !hasDueContinuousFrame) {
          if (!this._stopped && hasContinuousSource) this._scheduleFrame();
          return;
        }

        const reason = (
          (hasOrdinaryRequest ? RenderFrameReason.Ordinary : 0)
          | (hasDueContinuousFrame ? RenderFrameReason.Continuous : 0)
        ) as RenderFrameReason;
        this._ordinaryRequestPending = false;
        try {
          this._render(timestamp, reason);
          if (hasDueContinuousFrame && schedule) {
            const period = 1000 / schedule.frameRate;
            const target = timestamp + tolerance;
            // Slots at or inside this callback window were consumed by this
            // frame; missed beats are dropped rather than rendered in a burst,
            // and advancing by whole periods keeps the original phase.
            const behind = target - schedule.nextDueAt;
            const beats = behind > 0 ? Math.floor(behind / period) + 1 : 1;
            const nextDueAt = schedule.nextDueAt + beats * period;
            // A period too small to move the clock cannot hold a grid; fall
            // back to rendering on every callback.
            if (nextDueAt > schedule.nextDueAt) schedule.nextDueAt = nextDueAt;
            else this._schedule = null;
          }
        } finally {
          // requestFrame() called from render already owns the next RAF.
          if (!this._stopped && (this._hasContinuousSource() || this._ordinaryRequestPending)) {
            this._scheduleFrame();
          }
        }
      });
    } catch (error) {
      this._rafHandle = null;
      throw error;
    }
  }

  private _cancelIdleFrame(): void {
    if (this._ordinaryRequestPending || this._hasContinuousSource()) return;
    this._cancelPendingFrame();
  }

  private _cancelPendingFrame(): void {
    if (this._rafHandle === null) return;
    this._cancelAnimationFrame(this._rafHandle);
    this._rafHandle = null;
  }
}
