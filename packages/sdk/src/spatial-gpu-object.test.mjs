// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test, vi } from 'vitest';
import { SpatialGpuObject } from './spatial-gpu-object.ts';

function createGpu() {
  const buffers = [];
  const queue = { writeBuffer: vi.fn() };
  const device = {
    queue,
    createBuffer: vi.fn(({ size }) => {
      const buffer = { size, destroy: vi.fn() };
      buffers.push(buffer);
      return buffer;
    }),
    createBindGroup: vi.fn(() => ({})),
  };
  return { device, queue, buffers };
}

function createExports() {
  const heap = new Uint8Array(512);
  heap.fill(7, 16, 24);
  let generation = 1;
  let available = 1;
  let indexedCount = 2;
  return {
    exports: {
      HEAPU8: heap,
      sd_spatial_get_generation: () => generation,
      sd_spatial_is_available: () => available,
      sd_spatial_get_segments: () => 16,
      sd_spatial_get_segment_count: () => 1,
      sd_sizeof_spatial_segment: () => 8,
      sd_spatial_get_stroke_bvh_nodes: () => 32,
      sd_spatial_get_stroke_bvh_node_count: () => 1,
      sd_spatial_get_segment_bvh_nodes: () => 80,
      sd_spatial_get_segment_bvh_node_count: () => 1,
      sd_sizeof_spatial_bvh_node: () => 48,
      sd_spatial_get_stroke_leaf_indices: () => 128,
      sd_spatial_get_stroke_leaf_index_count: () => 1,
      sd_spatial_get_stroke_segment_roots: () => 144,
      sd_spatial_get_stroke_segment_root_count: () => 2,
      sd_get_stroke_count: () => 4,
      sd_spatial_get_indexed_stroke_count: () => indexedCount,
      sd_spatial_get_stroke_bvh_root: () => 0,
    },
    setIndexedCount(count) { indexedCount = count; },
    fail() { available = 0; indexedCount = 0; generation++; },
  };
}

test('仅 generation 变化时上传 Spatial storage，metadata 支持 history/active range 与 fallback', () => {
  const { device, queue } = createGpu();
  const source = createExports();
  const spatial = new SpatialGpuObject(device, {});
  const initialWrites = queue.writeBuffer.mock.calls.length;

  spatial.sync(source.exports, 1);
  expect(queue.writeBuffer.mock.calls.length).toBe(initialWrites + 5);
  spatial.setQueryStrokeCount(source.exports, 1);
  expect(queue.writeBuffer.mock.calls.length).toBe(initialWrites + 6);

  spatial.sync(source.exports, 1);
  spatial.setQueryStrokeCount(source.exports, 1);
  expect(queue.writeBuffer.mock.calls.length).toBe(initialWrites + 6);
  expect([...queue.writeBuffer.mock.calls.at(-1)[2]]).toEqual([0, 2, 1, 1]);

  // Animation and timeline renders only reapply this unchanged query range.
  for (let frame = 0; frame < 60; frame++) spatial.setQueryStrokeCount(source.exports, 1);
  expect(queue.writeBuffer.mock.calls.length).toBe(initialWrites + 6);
  source.setIndexedCount(3);
  spatial.setQueryStrokeCount(source.exports, 1);
  expect([...queue.writeBuffer.mock.calls.at(-1)[2]]).toEqual([0, 3, 1, 1]);
  source.setIndexedCount(2);
  spatial.setQueryStrokeCount(source.exports, 1);

  source.fail();
  spatial.sync(source.exports, 1);
  spatial.setQueryStrokeCount(source.exports, 1);
  expect(queue.writeBuffer.mock.calls.length).toBe(initialWrites + 14);
  const metadata = queue.writeBuffer.mock.calls.at(-1)[2];
  expect([...metadata]).toEqual([0xFFFFFFFF, 0, 0, 2]);
  spatial.destroy();
});
