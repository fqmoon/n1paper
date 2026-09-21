// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type { N1PaperRuntimeExports } from './runtime-types.js';

/** The complete transient stroke input for one future render pass. */
export interface TransientStrokeGpuInput {
  readonly pointsData: Uint8Array;
  readonly pointBufferOffset: 0;
  readonly strokesData: Uint8Array;
  readonly strokeBufferOffset: 0;
  readonly strokeCount: number;
  readonly strokeAabbData: Float32Array;
  readonly timelineVisiblePosition: number;
}

interface StrokeContextRawData {
  pointsData: Uint8Array;
  pointCount: number;
  strokesData: Uint8Array;
  strokeCount: number;
  strokeAabbData: Float32Array;
}

export interface BuildTransientStrokeGpuInputOptions {
  readonly exports: N1PaperRuntimeExports;
  readonly historyContext: number;
  /** Null means that there is no active drawing stroke. */
  readonly activeDrawingContext?: number | null;
  readonly sizeofPoint: number;
  readonly sizeofStroke: number;
}

/**
 * Build one logical Layer input from the history and optional active-drawing
 * contexts. The returned arrays are independent copies of WASM memory.
 *
 * The active context is deliberately not concatenated through WASM: its raw
 * `created_at = 0` marker remains intact, so the active stroke stays visible
 * without changing history's timeline.
 */
export function buildTransientStrokeGpuInput({
  exports,
  historyContext,
  activeDrawingContext = null,
  sizeofPoint,
  sizeofStroke,
}: BuildTransientStrokeGpuInputOptions): TransientStrokeGpuInput {
  const history = readStrokeContext(exports, historyContext, sizeofPoint, sizeofStroke);
  const active = activeDrawingContext === null || activeDrawingContext === undefined
    ? null
    : readStrokeContext(exports, activeDrawingContext, sizeofPoint, sizeofStroke);
  const activeHasStrokes = active !== null && active.strokeCount > 0;

  const strokesData = concatBytes(
    history.strokesData,
    activeHasStrokes ? active.strokesData : null,
  );
  if (activeHasStrokes) {
    adjustActivePointIndices(strokesData, history.pointCount, history.strokeCount, sizeofStroke);
  }

  const strokeAabbData = activeHasStrokes
    ? mergeAabbs(history, active!)
    : history.strokeAabbData.slice();
  const strokeCount = history.strokeCount + (activeHasStrokes ? active!.strokeCount : 0);

  return {
    pointsData: ensureGpuStorageBytes(concatBytes(
      history.pointsData,
      activeHasStrokes ? active!.pointsData : null,
    )),
    pointBufferOffset: 0,
    strokesData: ensureGpuStorageBytes(strokesData),
    strokeBufferOffset: 0,
    strokeCount,
    strokeAabbData,
    timelineVisiblePosition: exports.sd_timeline_get_visible_pos(historyContext),
  };
}

function readStrokeContext(
  exports: N1PaperRuntimeExports,
  context: number,
  sizeofPoint: number,
  sizeofStroke: number,
): StrokeContextRawData {
  const pointCount = exports.sd_get_point_count(context);
  const strokeCount = exports.sd_get_stroke_count(context);
  const pointsData = pointCount > 0
    ? copyWasmBytes(exports.HEAPU8, exports.sd_get_points(context), pointCount * sizeofPoint)
    : new Uint8Array();
  const strokesData = strokeCount > 0
    ? copyWasmBytes(exports.HEAPU8, exports.sd_get_strokes(context), strokeCount * sizeofStroke)
    : new Uint8Array();
  const aabbPointer = exports.sd_get_aabb(context);
  const strokeAabbData = new Float32Array(
    exports.HEAPU8.buffer,
    exports.HEAPU8.byteOffset + aabbPointer,
    4,
  ).slice();

  return { pointsData, pointCount, strokesData, strokeCount, strokeAabbData };
}

function copyWasmBytes(heap: Uint8Array, pointer: number, byteLength: number): Uint8Array {
  return new Uint8Array(
    heap.buffer,
    heap.byteOffset + pointer,
    byteLength,
  ).slice();
}

function concatBytes(left: Uint8Array, right: Uint8Array | null): Uint8Array {
  if (!right || right.byteLength === 0) return left.slice();
  const result = new Uint8Array(left.byteLength + right.byteLength);
  result.set(left);
  result.set(right, left.byteLength);
  return result;
}

function adjustActivePointIndices(
  strokesData: Uint8Array,
  historyPointCount: number,
  historyStrokeCount: number,
  sizeofStroke: number,
): void {
  const view = new DataView(strokesData.buffer, strokesData.byteOffset, strokesData.byteLength);
  for (let strokeIndex = historyStrokeCount; strokeIndex * sizeofStroke < strokesData.byteLength; strokeIndex++) {
    const byteOffset = strokeIndex * sizeofStroke;
    const pointIndex = view.getUint32(byteOffset, true);
    view.setUint32(byteOffset, pointIndex + historyPointCount, true);
  }
}

function mergeAabbs(history: StrokeContextRawData, active: StrokeContextRawData): Float32Array {
  const historyIsValid = isValidAabb(history.strokeAabbData);
  const activeIsValid = isValidAabb(active.strokeAabbData);
  if (!historyIsValid) return activeIsValid ? active.strokeAabbData.slice() : history.strokeAabbData.slice();
  if (!activeIsValid) return history.strokeAabbData.slice();
  return new Float32Array([
    Math.min(history.strokeAabbData[0], active.strokeAabbData[0]),
    Math.min(history.strokeAabbData[1], active.strokeAabbData[1]),
    Math.max(history.strokeAabbData[2], active.strokeAabbData[2]),
    Math.max(history.strokeAabbData[3], active.strokeAabbData[3]),
  ]);
}

function isValidAabb(aabb: Float32Array): boolean {
  return aabb[0] <= aabb[2] && aabb[1] <= aabb[3];
}

function ensureGpuStorageBytes(data: Uint8Array): Uint8Array {
  // WebGPU storage buffers cannot be created with a zero byte size. This is
  // padding only; strokeCount remains the source of truth and no Stroke is
  // synthesized for an empty context.
  return data.byteLength > 0 ? data : new Uint8Array(4);
}
