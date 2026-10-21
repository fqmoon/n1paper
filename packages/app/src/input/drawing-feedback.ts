// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

export type DrawingBlockedReason = 'layer-disabled' | 'shader-does-not-accept-strokes';

/** Identity belongs to one gesture, so a late clear cannot dismiss a newer notice. */
export interface DrawingBlockedFeedback {
  readonly reason: DrawingBlockedReason;
}

export type DrawingBlockedListener = (feedback: DrawingBlockedFeedback | null) => void;
