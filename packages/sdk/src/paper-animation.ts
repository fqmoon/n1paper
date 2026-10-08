// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

export interface PaperAnimationOperations {
  setFrameRate(frameRate: number): void;
  pause(): void;
  resume(): void;
  setTime(timeUs: number): void;
  getTime(): number;
}

/** Controls a Paper's zero-based animation clock; real shader time is independent. */
export class PaperAnimation {
  private readonly _operations: PaperAnimationOperations;

  constructor(operations: PaperAnimationOperations) { this._operations = operations; }

  /** Set continuous FPS: 0 freezes playback; Infinity follows the display. */
  setFrameRate(frameRate: number): void { this._operations.setFrameRate(frameRate); }
  /** Freeze the animation clock and request one frame with static shader playback state. */
  pause(): void { this._operations.pause(); }
  /** Allow playback when FPS, visible animated Layers and page visibility permit it. */
  resume(): void { this._operations.resume(); }
  /** Set non-negative safe integer microseconds, preserving paused/playing state. */
  setTime(timeUs: number): void { this._operations.setTime(timeUs); }
  /** Read animation position; frame.animationTimeUs identifies successful output. */
  getTime(): number { return this._operations.getTime(); }
}
