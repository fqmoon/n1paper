// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

export interface PaperAnimationOperations {
  setFrameRate(frameRate: number): void;
  pause(): void;
  resume(): void;
  setTime(timeUs: number): void;
  getTime(): number;
}

/** Controls a Paper's shader clock and continuous animation rendering. */
export class PaperAnimation {
  private readonly _operations: PaperAnimationOperations;

  constructor(operations: PaperAnimationOperations) { this._operations = operations; }

  /** Set continuous FPS: 0 disables continuous frames; Infinity follows the display. */
  setFrameRate(frameRate: number): void { this._operations.setFrameRate(frameRate); }
  /** Freeze at the last successful output, without requesting an extra frame. */
  pause(): void { this._operations.pause(); }
  /** Continue from the current time; zero FPS selects display-rate rendering. */
  resume(): void { this._operations.resume(); }
  /** Set non-negative safe integer microseconds, preserving paused/playing state. */
  setTime(timeUs: number): void { this._operations.setTime(timeUs); }
  /** Read the shader clock; frame.timeUs identifies actual successful output. */
  getTime(): number { return this._operations.getTime(); }
}
