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
    createBindGroup: vi.fn((descriptor) => ({ ...descriptor })),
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


test('Spatial buffer 复用覆盖增长、缩短、清空与失效后恢复，替换资源时才更新 bind group', () => {
  const { device, queue, buffers } = createGpu();
  const source = createExports();
  let generation = 0;
  let count = 0;
  let available = true;
  const exports = {
    ...source.exports,
    sd_spatial_get_generation: () => generation,
    sd_spatial_is_available: () => available,
    sd_spatial_get_segment_count: () => count,
    sd_spatial_get_stroke_bvh_node_count: () => count,
    sd_spatial_get_segment_bvh_node_count: () => count,
    sd_spatial_get_stroke_leaf_index_count: () => count,
    sd_spatial_get_stroke_segment_root_count: () => count,
    sd_spatial_get_indexed_stroke_count: () => count,
    sd_spatial_get_stroke_bvh_root: () => count ? 0 : 0xFFFFFFFF,
  };
  const spatial = new SpatialGpuObject(device, {});
  const sync = (nextCount, nextAvailable = true) => {
    count = nextCount;
    available = nextAvailable;
    generation++;
    spatial.sync(exports, 1);
    spatial.setQueryStrokeCount(exports, 1);
  };
  const storage = () => spatial.getBindGroup().entries.slice(0, 5).map(({ resource }) => resource.buffer);
  const initial = storage();
  const initialWrites = queue.writeBuffer.mock.calls.length;
  sync(0);
  expect(queue.writeBuffer.mock.calls.length).toBe(initialWrites + 1); // metadata only
  expect(device.createBuffer).toHaveBeenCalledTimes(6);
  expect(device.createBindGroup).toHaveBeenCalledTimes(1);
  sync(1);
  expect(storage()).toEqual(initial);
  expect(device.createBuffer).toHaveBeenCalledTimes(6);
  const writes = queue.writeBuffer.mock.calls.slice(-6, -1);
  expect(writes.map(([buffer]) => buffer)).toEqual(initial);
  expect([...writes[0][2]]).toEqual(Array(8).fill(7));

  sync(4);
  const grown = storage();
  expect(grown.map(({ size }) => size)).toEqual([32, 192, 192, 16, 16]);
  expect(device.createBuffer).toHaveBeenCalledTimes(11);
  expect(device.createBindGroup).toHaveBeenCalledTimes(2);
  initial.forEach((buffer) => expect(buffer.destroy).toHaveBeenCalledOnce());
  const grownBindGroup = spatial.getBindGroup();
  source.exports.HEAPU8.fill(9, 16, 24);
  sync(1);
  expect(spatial.getBindGroup()).toBe(grownBindGroup);
  expect([...queue.writeBuffer.mock.calls.at(-6)[2]]).toEqual(Array(8).fill(9));
  expect(queue.writeBuffer.mock.calls.at(-6)[0]).toBe(grown[0]);
  sync(0);
  sync(0, false);
  expect([...queue.writeBuffer.mock.calls.at(-1)[2]]).toEqual([0xFFFFFFFF, 0, 0, generation]);
  sync(2);
  expect([...queue.writeBuffer.mock.calls.at(-1)[2]]).toEqual([0, 2, 1, generation]);
  expect(spatial.getBindGroup()).toBe(grownBindGroup);
  expect(device.createBuffer).toHaveBeenCalledTimes(11);
  expect(device.createBindGroup).toHaveBeenCalledTimes(2);

  // One array can outgrow its capacity independently of the other four.
  exports.sd_spatial_get_segment_count = () => 5;
  sync(2);
  const finalStorage = storage();
  expect(finalStorage[0]).not.toBe(grown[0]);
  expect(finalStorage.slice(1)).toEqual(grown.slice(1));
  expect(device.createBuffer).toHaveBeenCalledTimes(12);
  expect(device.createBindGroup).toHaveBeenCalledTimes(3);
  expect(grown[0].destroy).toHaveBeenCalledOnce();
  grown.slice(1).forEach((buffer) => expect(buffer.destroy).not.toHaveBeenCalled());
  spatial.destroy();
  buffers.forEach((buffer) => expect(buffer.destroy).toHaveBeenCalledOnce());
});
