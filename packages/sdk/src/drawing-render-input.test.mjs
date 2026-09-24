// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import { buildTransientStrokeGpuInput } from './drawing-render-input.ts';
import { DRAWING_RENDER_MODE } from './render-policy.ts';

const SIZEOF_POINT = 12;
const SIZEOF_STROKE = 32;

function makeStroke(pointIndex, pointCount, aabb, createdAt, erasedAt = 0xFFFFFFFF) {
  const bytes = new Uint8Array(SIZEOF_STROKE);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, pointIndex, true);
  view.setUint32(4, pointCount, true);
  new Float32Array(bytes.buffer, 8, 4).set(aabb);
  view.setUint32(24, createdAt, true);
  view.setUint32(28, erasedAt, true);
  return bytes;
}

function concat(...arrays) {
  const result = new Uint8Array(arrays.reduce((length, array) => length + array.length, 0));
  let offset = 0;
  for (const array of arrays) {
    result.set(array, offset);
    offset += array.length;
  }
  return result;
}

function makeExports() {
  const heap = new Uint8Array(new ArrayBuffer(4096));
  const contexts = new Map();
  let nextPointer = 32;

  function copyIntoHeap(data) {
    if (data.length === 0) return 0;
    const pointer = nextPointer;
    nextPointer += data.byteLength;
    heap.set(data, pointer);
    return pointer;
  }

  function addContext({ pointsData, strokesData, aabb, timelineVisiblePosition }) {
    const id = contexts.size + 1;
    const aabbPointer = nextPointer;
    nextPointer += 16;
    new Float32Array(heap.buffer, aabbPointer, 4).set(aabb);
    contexts.set(id, {
      pointsPointer: copyIntoHeap(pointsData),
      strokesPointer: copyIntoHeap(strokesData),
      pointCount: pointsData.byteLength / SIZEOF_POINT,
      strokeCount: strokesData.byteLength / SIZEOF_STROKE,
      aabbPointer,
      timelineVisiblePosition,
    });
    return id;
  }

  function snapshotContext(id) {
    const context = contexts.get(id);
    return {
      points: heap.slice(context.pointsPointer, context.pointsPointer + context.pointCount * SIZEOF_POINT),
      strokes: heap.slice(context.strokesPointer, context.strokesPointer + context.strokeCount * SIZEOF_STROKE),
      aabb: heap.slice(context.aabbPointer, context.aabbPointer + 16),
    };
  }

  return {
    exports: {
      HEAPU8: heap,
      sd_get_point_count: (context) => contexts.get(context).pointCount,
      sd_get_points: (context) => contexts.get(context).pointsPointer,
      sd_get_stroke_count: (context) => contexts.get(context).strokeCount,
      sd_get_strokes: (context) => contexts.get(context).strokesPointer,
      sd_get_aabb: (context) => contexts.get(context).aabbPointer,
      sd_timeline_get_visible_pos: (context) => contexts.get(context).timelineVisiblePosition,
    },
    addContext,
    snapshotContext,
  };
}

test('默认 drawing render mode 是 incremental，且 policy 不需要接入公开入口', () => {
  expect(DRAWING_RENDER_MODE).toBe('incremental');
});

test('合并 history 和 active drawing，修正 point index 但保留 raw timeline 字段', () => {
  const { exports, addContext, snapshotContext } = makeExports();
  const historyPoints = Uint8Array.from({ length: 2 * SIZEOF_POINT }, (_, index) => index + 1);
  const activePoints = Uint8Array.from({ length: SIZEOF_POINT }, (_, index) => index + 101);
  const historyStrokes = concat(
    makeStroke(0, 1, [1, 2, 3, 4], 1),
    makeStroke(1, 1, [4, 5, 8, 9], 2),
  );
  const activeStrokes = makeStroke(0, 1, [5, 6, 12, 22], 0);
  const history = addContext({
    pointsData: historyPoints,
    strokesData: historyStrokes,
    aabb: [1, 2, 8, 9],
    timelineVisiblePosition: 7,
  });
  const active = addContext({
    pointsData: activePoints,
    strokesData: activeStrokes,
    aabb: [5, 6, 12, 22],
    timelineVisiblePosition: 99,
  });
  const historySnapshot = snapshotContext(history);
  const activeSnapshot = snapshotContext(active);

  const input = buildTransientStrokeGpuInput({
    exports,
    historyContext: history,
    activeDrawingContext: active,
    sizeofPoint: SIZEOF_POINT,
    sizeofStroke: SIZEOF_STROKE,
  });

  expect([...input.pointsData]).toEqual([...historyPoints, ...activePoints]);
  expect(input.pointBufferOffset).toBe(0);
  expect(input.strokeBufferOffset).toBe(0);
  expect(input.strokeCount).toBe(3);
  expect(input.strokeAabbData).toEqual(new Float32Array([1, 2, 12, 22]));
  expect(input.timelineVisiblePosition).toBe(7);

  const activeOutputOffset = 2 * SIZEOF_STROKE;
  const outputStrokes = new DataView(input.strokesData.buffer, input.strokesData.byteOffset);
  expect(outputStrokes.getUint32(activeOutputOffset, true)).toBe(2);
  expect(outputStrokes.getUint32(activeOutputOffset + 24, true)).toBe(0);
  expect(outputStrokes.getUint32(activeOutputOffset + 28, true)).toBe(0xFFFFFFFF);

  expect(snapshotContext(history)).toEqual(historySnapshot);
  expect(snapshotContext(active)).toEqual(activeSnapshot);
});

test('history 有 raw hidden Stroke 但 AABB invalid 时，合并结果使用 active AABB', () => {
  const { exports, addContext } = makeExports();
  const history = addContext({
    pointsData: Uint8Array.from({ length: SIZEOF_POINT }, (_, index) => index + 1),
    strokesData: makeStroke(0, 1, [1, 2, 3, 4], 2),
    aabb: [Number.MAX_VALUE, Number.MAX_VALUE, -Number.MAX_VALUE, -Number.MAX_VALUE],
    timelineVisiblePosition: 1,
  });
  const active = addContext({
    pointsData: Uint8Array.from({ length: SIZEOF_POINT }, (_, index) => index + 101),
    strokesData: makeStroke(0, 1, [5, 6, 12, 22], 0),
    aabb: [5, 6, 12, 22],
    timelineVisiblePosition: 99,
  });

  const input = buildTransientStrokeGpuInput({
    exports,
    historyContext: history,
    activeDrawingContext: active,
    sizeofPoint: SIZEOF_POINT,
    sizeofStroke: SIZEOF_STROKE,
  });

  expect(input.strokeCount).toBe(2);
  expect(input.strokeAabbData).toEqual(new Float32Array([5, 6, 12, 22]));
  expect(input.timelineVisiblePosition).toBe(1);
});

test('没有 active drawing 时只使用 history，不构造伪 Stroke 或合并 timeline', () => {
  const { exports, addContext } = makeExports();
  const historyPoints = Uint8Array.from({ length: SIZEOF_POINT }, (_, index) => index + 1);
  const historyStrokes = makeStroke(0, 1, [10, 20, 30, 40], 3);
  const history = addContext({
    pointsData: historyPoints,
    strokesData: historyStrokes,
    aabb: [10, 20, 30, 40],
    timelineVisiblePosition: 4,
  });
  const emptyDrawing = addContext({
    pointsData: new Uint8Array(),
    strokesData: new Uint8Array(),
    aabb: [0, 0, 0, 0],
    timelineVisiblePosition: 100,
  });

  const withoutActive = buildTransientStrokeGpuInput({
    exports,
    historyContext: history,
    activeDrawingContext: null,
    sizeofPoint: SIZEOF_POINT,
    sizeofStroke: SIZEOF_STROKE,
  });
  const withEmptyContext = buildTransientStrokeGpuInput({
    exports,
    historyContext: history,
    activeDrawingContext: emptyDrawing,
    sizeofPoint: SIZEOF_POINT,
    sizeofStroke: SIZEOF_STROKE,
  });

  for (const input of [withoutActive, withEmptyContext]) {
    expect([...input.pointsData]).toEqual([...historyPoints]);
    expect([...input.strokesData]).toEqual([...historyStrokes]);
    expect(input.strokeCount).toBe(1);
    expect(input.strokeAabbData).toEqual(new Float32Array([10, 20, 30, 40]));
    expect(input.timelineVisiblePosition).toBe(4);
  }
});
