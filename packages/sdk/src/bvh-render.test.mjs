// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import { LAYER_TEXTURE_FORMAT, WebGPURenderer } from './webgpu-renderer.ts';
import { DEFAULT_WGSL_SOURCE } from './brush-material.js';
import { composeShaderSource, SHADER_API_VERSION } from './shader-abi.ts';
import { readTexture } from './test-support/render-harness.mjs';
import { StrokesGpuObject } from './strokes-gpu-object.ts';
import { SpatialGpuObject } from './spatial-gpu-object.ts';

const WIDTH = 64;
const HEIGHT = 64;
const INVALID_NODE = 0xFFFFFFFF;

function pointBytes(x, y, radius) {
  const bytes = new Uint8Array(12);
  const view = new DataView(bytes.buffer);
  view.setFloat32(0, x, true); view.setFloat32(4, y, true); view.setFloat32(8, radius, true);
  return bytes;
}

function nodeBytes(minX, minY, maxX, maxY, radius) {
  const bytes = new Uint8Array(48);
  const view = new DataView(bytes.buffer);
  view.setFloat32(0, minX, true); view.setFloat32(4, minY, true);
  view.setFloat32(8, maxX, true); view.setFloat32(12, maxY, true);
  view.setFloat32(16, radius, true);
  view.setUint32(20, INVALID_NODE, true); view.setUint32(24, INVALID_NODE, true);
  view.setUint32(28, 0, true); view.setUint32(32, 1, true);
  return bytes;
}

function spatialExports() {
  const heap = new Uint8Array(512);
  new Uint32Array(heap.buffer, 64, 2).set([0, 0]);
  heap.set(nodeBytes(0.3, -0.5, 0.7, -0.5, 0.1), 80);
  heap.set(nodeBytes(0.3, -0.5, 0.7, -0.5, 0.1), 128);
  new Uint32Array(heap.buffer, 176, 1)[0] = 0;
  new Uint32Array(heap.buffer, 180, 1)[0] = 0;
  return {
    HEAPU8: heap,
    sd_spatial_get_generation: () => 1,
    sd_spatial_is_available: () => 1,
    sd_spatial_get_segments: () => 64,
    sd_spatial_get_segment_count: () => 1,
    sd_sizeof_spatial_segment: () => 8,
    sd_spatial_get_stroke_bvh_nodes: () => 80,
    sd_spatial_get_stroke_bvh_node_count: () => 1,
    sd_spatial_get_segment_bvh_nodes: () => 128,
    sd_spatial_get_segment_bvh_node_count: () => 1,
    sd_sizeof_spatial_bvh_node: () => 48,
    sd_spatial_get_stroke_leaf_indices: () => 176,
    sd_spatial_get_stroke_leaf_index_count: () => 1,
    sd_spatial_get_stroke_segment_roots: () => 180,
    sd_spatial_get_stroke_segment_root_count: () => 1,
    sd_spatial_get_stroke_bvh_root: () => 0,
    sd_spatial_get_indexed_stroke_count: () => 1,
    sd_get_stroke_count: () => 1,
  };
}

async function pixels(renderer, raw, spatial, uniforms) {
  const texture = renderer.device.createTexture({
    size: { width: WIDTH, height: HEIGHT }, format: LAYER_TEXTURE_FORMAT,
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
  });
  renderer.beginFrame();
  renderer.beginRenderPass(texture, uniforms, true);
  renderer.drawStrokes(raw.getBindGroup(), spatial.getBindGroup());
  renderer.endRenderPass();
  renderer.endFrame();
  try {
    return await readTexture(renderer.device, texture, WIDTH, HEIGHT);
  } finally {
    texture.destroy();
  }
}

function createScene(paths, indexedCount = paths.length) {
  const points = paths.flatMap((path) => path.points);
  const pointData = new Uint8Array(points.length * 12);
  points.forEach((point, index) => pointData.set(pointBytes(point[0], point[1], point[2] ?? 0.04), index * 12));
  const strokes = new Uint8Array(paths.length * 32);
  const segments = [];
  let pointBegin = 0;
  const segmentRoots = new Uint32Array(paths.length).fill(INVALID_NODE);
  const segmentNodes = [];
  const leafIndices = [];
  const boundsForSegmentRange = (begin, count) => {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, radius = 0;
    for (let index = begin; index < begin + count; index++) {
      const segment = segments[index];
      for (const point of [points[segment.first], points[segment.first + 1]]) {
        minX = Math.min(minX, point[0]); minY = Math.min(minY, point[1]);
        maxX = Math.max(maxX, point[0]); maxY = Math.max(maxY, point[1]); radius = Math.max(radius, point[2] ?? 0.04);
      }
    }
    return { minX, minY, maxX, maxY, radius };
  };
  const buildSegmentNode = (begin, count) => {
    const index = segmentNodes.length; segmentNodes.push(null);
    if (count <= 4) segmentNodes[index] = { ...boundsForSegmentRange(begin, count), left: INVALID_NODE, right: INVALID_NODE, begin, count };
    else {
      const left = buildSegmentNode(begin, Math.floor(count / 2));
      const right = buildSegmentNode(begin + Math.floor(count / 2), count - Math.floor(count / 2));
      const a = segmentNodes[left], b = segmentNodes[right];
      segmentNodes[index] = { minX: Math.min(a.minX, b.minX), minY: Math.min(a.minY, b.minY), maxX: Math.max(a.maxX, b.maxX), maxY: Math.max(a.maxY, b.maxY), radius: Math.max(a.radius, b.radius), left, right, begin: 0, count: 0 };
    }
    return index;
  };
  paths.forEach((path, strokeIndex) => {
    const view = new DataView(strokes.buffer, strokeIndex * 32, 32);
    view.setUint32(0, pointBegin, true); view.setUint32(4, path.points.length, true);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    path.points.forEach((point) => { const r = point[2] ?? 0.04; minX = Math.min(minX, point[0] - r); minY = Math.min(minY, point[1] - r); maxX = Math.max(maxX, point[0] + r); maxY = Math.max(maxY, point[1] + r); });
    new Float32Array(strokes.buffer, strokeIndex * 32 + 8, 4).set([minX, minY, maxX, maxY]);
    view.setUint32(24, path.createdAt ?? 0, true); view.setUint32(28, path.erasedAt ?? INVALID_NODE, true);
    const begin = segments.length;
    if (strokeIndex < indexedCount) {
      for (let index = 0; index + 1 < path.points.length; index++) segments.push({ stroke: strokeIndex, first: pointBegin + index });
    }
    if (segments.length > begin) segmentRoots[strokeIndex] = buildSegmentNode(begin, segments.length - begin);
    pointBegin += path.points.length;
  });
  const topItems = paths.slice(0, indexedCount).map((path, strokeIndex) => {
    const root = segmentRoots[strokeIndex];
    if (root !== INVALID_NODE) return { strokeIndex, ...segmentNodes[root] };
    const point = path.points[0]; return { strokeIndex, minX: point[0], minY: point[1], maxX: point[0], maxY: point[1], radius: point[2] ?? 0.04 };
  });
  const strokeNodes = [];
  const buildStrokeNode = (items) => {
    const index = strokeNodes.length; strokeNodes.push(null);
    if (items.length <= 4) {
      const begin = leafIndices.length; items.forEach((item) => leafIndices.push(item.strokeIndex));
      const first = items[0]; const node = { ...first, left: INVALID_NODE, right: INVALID_NODE, begin, count: items.length };
      for (const item of items.slice(1)) { node.minX = Math.min(node.minX, item.minX); node.minY = Math.min(node.minY, item.minY); node.maxX = Math.max(node.maxX, item.maxX); node.maxY = Math.max(node.maxY, item.maxY); node.radius = Math.max(node.radius, item.radius); }
      strokeNodes[index] = node;
    } else {
      const spanX = Math.max(...items.map((item) => (item.minX + item.maxX) / 2)) - Math.min(...items.map((item) => (item.minX + item.maxX) / 2));
      const spanY = Math.max(...items.map((item) => (item.minY + item.maxY) / 2)) - Math.min(...items.map((item) => (item.minY + item.maxY) / 2));
      const sorted = [...items].sort((a, b) => ((spanX >= spanY ? a.minX + a.maxX : a.minY + a.maxY) - (spanX >= spanY ? b.minX + b.maxX : b.minY + b.maxY)));
      const middle = Math.floor(sorted.length / 2); const left = buildStrokeNode(sorted.slice(0, middle)); const right = buildStrokeNode(sorted.slice(middle));
      const a = strokeNodes[left], b = strokeNodes[right]; strokeNodes[index] = { minX: Math.min(a.minX, b.minX), minY: Math.min(a.minY, b.minY), maxX: Math.max(a.maxX, b.maxX), maxY: Math.max(a.maxY, b.maxY), radius: Math.max(a.radius, b.radius), left, right, begin: 0, count: 0 };
    }
    return index;
  };
  const topRoot = topItems.length > 0 ? buildStrokeNode(topItems) : INVALID_NODE;
  const heap = new Uint8Array(65536); let cursor = 64;
  const place = (data) => { const pointer = cursor; heap.set(data, pointer); cursor += (data.length + 3) & ~3; return pointer; };
  const nodeData = (nodes) => { const bytes = new Uint8Array(nodes.length * 48); nodes.forEach((node, index) => { const view = new DataView(bytes.buffer, index * 48, 48); view.setFloat32(0, node.minX, true); view.setFloat32(4, node.minY, true); view.setFloat32(8, node.maxX, true); view.setFloat32(12, node.maxY, true); view.setFloat32(16, node.radius, true); view.setUint32(20, node.left, true); view.setUint32(24, node.right, true); view.setUint32(28, node.begin, true); view.setUint32(32, node.count, true); }); return bytes; };
  const segmentBytes = new Uint8Array(segments.length * 8); segments.forEach((segment, index) => new Uint32Array(segmentBytes.buffer, index * 8, 2).set([segment.stroke, segment.first]));
  const exports = { HEAPU8: heap, sd_spatial_get_generation: () => 1, sd_spatial_is_available: () => 1, sd_spatial_get_segments: () => place(segmentBytes), sd_spatial_get_segment_count: () => segments.length, sd_sizeof_spatial_segment: () => 8, sd_spatial_get_stroke_bvh_nodes: () => place(nodeData(strokeNodes)), sd_spatial_get_stroke_bvh_node_count: () => strokeNodes.length, sd_spatial_get_segment_bvh_nodes: () => place(nodeData(segmentNodes)), sd_spatial_get_segment_bvh_node_count: () => segmentNodes.length, sd_sizeof_spatial_bvh_node: () => 48, sd_spatial_get_stroke_leaf_indices: () => place(new Uint8Array(new Uint32Array(leafIndices).buffer)), sd_spatial_get_stroke_leaf_index_count: () => leafIndices.length, sd_spatial_get_stroke_segment_roots: () => place(new Uint8Array(segmentRoots.buffer)), sd_spatial_get_stroke_segment_root_count: () => segmentRoots.length, sd_spatial_get_stroke_bvh_root: () => topRoot, sd_spatial_get_indexed_stroke_count: () => indexedCount, sd_get_stroke_count: () => paths.length };
  // Resolve pointers once; Emscripten APIs return stable pointers during one upload snapshot.
  Object.entries(exports).forEach(([key, value]) => { if (typeof value === 'function' && /^sd_spatial_get_(segments|stroke_bvh_nodes|segment_bvh_nodes|stroke_leaf_indices|stroke_segment_roots)$/.test(key)) { const pointer = value(); exports[key] = () => pointer; } });
  return { pointData, strokes, exports };
}

async function mountScene(paths, indexedCount = paths.length, viewer = [0, 0, 1, 0]) {
  const canvas = document.createElement('canvas'); canvas.width = WIDTH; canvas.height = HEIGHT;
  const renderer = new WebGPURenderer(canvas); await renderer.init(); renderer.resize(WIDTH, HEIGHT);
  const scene = createScene(paths, indexedCount);
  const raw = new StrokesGpuObject(renderer.device, scene.pointData.byteLength, scene.strokes.byteLength);
  const aabb = [Infinity, Infinity, -Infinity, -Infinity];
  paths.forEach((_path, index) => {
    const strokeBounds = new Float32Array(scene.strokes.buffer, scene.strokes.byteOffset + index * 32 + 8, 4);
    aabb[0] = Math.min(aabb[0], strokeBounds[0]); aabb[1] = Math.min(aabb[1], strokeBounds[1]);
    aabb[2] = Math.max(aabb[2], strokeBounds[2]); aabb[3] = Math.max(aabb[3], strokeBounds[3]);
  });
  raw.writePointRange(scene.pointData, 0);
  raw.writeAllStrokes(scene.strokes, paths.length);
  raw.writeAabb(new Float32Array(aabb));
  const view = renderer.device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }); renderer.device.queue.writeBuffer(view, 0, new Float32Array(viewer));
  const parameterBuffer = renderer.device.createBuffer({ size: 4096, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }); renderer.device.queue.writeBuffer(parameterBuffer, 0, new Uint32Array([0x4080bfff]));
  const uniforms = renderer.createLayerUniformBindGroup(view, parameterBuffer); const spatial = new SpatialGpuObject(renderer.device, renderer.getSpatialLayout());
  spatial.sync(scene.exports, 1); spatial.setQueryStrokeCount(scene.exports, 1);
  return {
    renderer, raw, spatial, uniforms,
    dispose() { spatial.destroy(); raw.destroy(); view.destroy(); parameterBuffer.destroy(); renderer.destroy(); },
  };
}

async function compareScene(paths, benchmark = false, indexedCount = paths.length, viewer = [0, 0, 1, 0]) {
  const { renderer, raw, spatial, uniforms, dispose } = await mountScene(paths, indexedCount, viewer);
  try {
    const bvh = await pixels(renderer, raw, spatial, uniforms);
    const bvhStart = performance.now();
    if (benchmark) for (let index = 0; index < 8; index++) await pixels(renderer, raw, spatial, uniforms);
    const bvhMs = performance.now() - bvhStart;
    spatial.setUseBvhForDebug(false); const brute = await pixels(renderer, raw, spatial, uniforms);
    const bruteStart = performance.now();
    if (benchmark) for (let index = 0; index < 8; index++) await pixels(renderer, raw, spatial, uniforms);
    const bruteMs = performance.now() - bruteStart;
    if (benchmark) console.info(`[bvh benchmark] long/self-crossing/multi-stroke: BVH ${bvhMs.toFixed(2)}ms, brute-force ${bruteMs.toFixed(2)}ms (8 GPU readback frames)`);
    return { bvh, brute };
  } finally {
    dispose();
  }
}

function alphaAtPixel(pixels, x, y) {
  return pixels[(y * WIDTH + x) * 4 + 3];
}

function visiblePixelCount(pixels) {
  let count = 0;
  for (let offset = 3; offset < pixels.length; offset += 4) {
    if (pixels[offset] > 0) count += 1;
  }
  return count;
}

test('writePointRange 扩容后保留已有 GPU prefix 并写入指定 offset', async () => {
  const canvas = document.createElement('canvas');
  const renderer = new WebGPURenderer(canvas);
  await renderer.init();
  const strokes = new StrokesGpuObject(renderer.device, 24, 32);
  const prefix = new Uint8Array(Array.from({ length: 24 }, (_, index) => index + 1));
  const tail = new Uint8Array(Array.from({ length: 24 }, (_, index) => 200 - index));
  try {
    strokes.writePointRange(prefix, 0);
    strokes.writePointRange(tail, 24); // exceeds initial 24-byte point capacity
    const readback = renderer.device.createBuffer({ size: 48, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    const encoder = renderer.device.createCommandEncoder();
    encoder.copyBufferToBuffer(strokes._pointsBuffer, 0, readback, 0, 48);
    renderer.device.queue.submit([encoder.finish()]);
    await readback.mapAsync(GPUMapMode.READ);
    const actual = new Uint8Array(readback.getMappedRange().slice(0));
    expect(actual).toEqual(new Uint8Array([...prefix, ...tail]));
    readback.unmap();
    readback.destroy();
  } finally {
    strokes.destroy();
    renderer.destroy();
  }
});

test('默认 Shader 的线性 AA 将笔画边缘合成到透明累计图像', async () => {
  // At x = 38.5 / 64 the circle edge falls within the AA ramp, not at its center.
  const { bvh, brute } = await compareScene([{ points: [[0.5, -0.5, 0.096875]] }]);
  const redAt = (pixels, x, y) => pixels[(y * WIDTH + x) * 4];
  const alphaAt = (pixels, x, y) => pixels[(y * WIDTH + x) * 4 + 3];
  expect(bvh).toEqual(brute);
  expect(alphaAt(bvh, 32, 32)).toBe(255);
  expect(redAt(bvh, 32, 32)).toBeLessThan(80);
  expect(alphaAt(bvh, 38, 31)).toBeGreaterThan(0);
  expect(alphaAt(bvh, 38, 31)).toBeLessThan(255);
  expect(redAt(bvh, 38, 31)).toBeCloseTo(alphaAt(bvh, 38, 31) * 0.25, 0);
  expect(alphaAt(bvh, 39, 31)).toBe(0);
  expect(redAt(bvh, 39, 31)).toBe(0);
});

test('默认 Shader 的 BVH 与 brute-force 路径输出一致', async () => {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH; canvas.height = HEIGHT;
  const renderer = new WebGPURenderer(canvas);
  await renderer.init(); renderer.resize(WIDTH, HEIGHT);
  const raw = new StrokesGpuObject(renderer.device, 24, 32);
  const points = new Uint8Array(24);
  points.set(pointBytes(0.3, -0.5, 0.1));
  points.set(pointBytes(0.7, -0.5, 0.1), 12);
  const strokes = new Uint8Array(32);
  const strokeView = new DataView(strokes.buffer);
  strokeView.setUint32(0, 0, true); strokeView.setUint32(4, 2, true);
  new Float32Array(strokes.buffer, 8, 4).set([0.2, -0.6, 0.8, -0.4]);
  strokeView.setUint32(24, 0, true); strokeView.setUint32(28, INVALID_NODE, true);
  raw.writePointRange(points, 0);
  raw.writeAllStrokes(strokes, 1);
  raw.writeAabb(new Float32Array([0.2, -0.6, 0.8, -0.4]));
  const view = renderer.device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  renderer.device.queue.writeBuffer(view, 0, new Float32Array([0, 0, 1, 0]));
  const parameterBuffer = renderer.device.createBuffer({ size: 4096, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  renderer.device.queue.writeBuffer(parameterBuffer, 0, new Uint32Array([0x4080bfff]));
  const uniforms = renderer.createLayerUniformBindGroup(view, parameterBuffer);
  const spatial = new SpatialGpuObject(renderer.device, renderer.getSpatialLayout());
  const exports = spatialExports();
  spatial.sync(exports, 1); spatial.setQueryStrokeCount(exports, 1);
  const bvh = await pixels(renderer, raw, spatial, uniforms);
  const centerPixelOffset = (32 * WIDTH + 32) * 4;
  const expectedColorPixel = [64, 128, 191, 255];
  expect([...bvh.slice(centerPixelOffset, centerPixelOffset + 4)]).toEqual(expectedColorPixel);
  const bvhStart = performance.now();
  for (let index = 0; index < 8; index++) await pixels(renderer, raw, spatial, uniforms);
  const bvhMs = performance.now() - bvhStart;
  spatial.setUseBvhForDebug(false);
  const brute = await pixels(renderer, raw, spatial, uniforms);
  const bruteStart = performance.now();
  for (let index = 0; index < 8; index++) await pixels(renderer, raw, spatial, uniforms);
  const bruteMs = performance.now() - bruteStart;
  console.info(`[bvh benchmark] normal single-segment: BVH ${bvhMs.toFixed(2)}ms, brute-force ${bruteMs.toFixed(2)}ms (8 GPU readback frames)`);
  expect(bvh).toEqual(brute);
  spatial.destroy(); raw.destroy(); view.destroy(); parameterBuffer.destroy(); renderer.destroy();
});

test('长笔画、回折自交、多 Stroke 与 timeline hidden 的 BVH 输出等同 brute-force', async () => {
  const long = Array.from({ length: 257 }, (_, index) => [
    0.1 + (index % 128) * 0.00625,
    -0.75 + ((Math.floor(index / 128) + index) % 2) * 0.1,
    0.025,
  ]);
  const selfCrossing = [[0.25, -0.25, 0.05], [0.75, -0.75, 0.05], [0.25, -0.75, 0.05], [0.75, -0.25, 0.05], [0.25, -0.25, 0.05]];
  const hidden = [[0.2, -0.5, 0.08], [0.8, -0.5, 0.08]];
  const { bvh, brute } = await compareScene([
    { points: long },
    { points: selfCrossing },
    { points: hidden, createdAt: 9 },
  ], true);
  expect(bvh).toEqual(brute);
});

test('旧 BVH prefix、committed suffix 与 active stroke 的像素等同全量线性查询', async () => {
  const { bvh, brute } = await compareScene([
    { points: [[0.12, -0.2, 0.045], [0.88, -0.2, 0.045]] },
    { points: [[0.2, -0.5, 0.015], [0.8, -0.5, 0.16]] },
    { points: [[0.5, -0.8, 0.08]] },
    { points: [[0.1, -0.9, 0.02], [0.2, -0.9, 0.02]] },
  ], false, 1);
  expect(bvh).toEqual(brute);
});

test('linear stroke AABB pruning 保留内部已有负距离时的更优命中', async () => {
  const { bvh, brute } = await compareScene([
    { points: [[0.5, -0.5, 0.035]] },
    { points: [[0.25, -0.5, 0.12], [0.75, -0.5, 0.12]] },
  ], false, 0);
  expect(bvh).toEqual(brute);
});

test('near-first 遍历多层 stroke/segment BVH 后仍保持重叠区域像素一致', async () => {
  const crossing = Array.from({ length: 17 }, (_, index) => [
    0.1 + index * 0.04, index % 2 ? -0.3 : -0.7, 0.025,
  ]);
  const overlap = [0.5078125, -0.5078125, 0.08];
  const { bvh, brute } = await compareScene([
    { points: crossing },
    { points: [[0.15, -0.15, 0.06]] },
    { points: [overlap] },
    { points: [[0.85, -0.15, 0.06]] },
    { points: [[0.85, -0.85, 0.06]] },
    { points: [overlap] },
  ]);
  expect(bvh).toEqual(brute);
});

// --- Bounded distance query probe ------------------------------------------
//
// stroke_distance() is shared source, not a binding, so the contract is checked
// by reading its return value back as f32. One query per fragment: the entry
// index is floor(x) + floor(y) * columns, and each fragment overwrites one slot
// of a storage buffer. The prelude already owns group 3 bindings 0..2 (previous
// image, sampler, stage), so the probe uses 3 and 4.

const PROBE_COLUMNS = 16;

// The neutral near bound: unreachable, so the clamp becomes a no-op and the
// query keeps returning exact interior distances.
const NO_NEAR_BOUND = -1e30;

function probeSource(columns) {
  return `${DEFAULT_WGSL_SOURCE}
@group(3) @binding(3) var<storage, read> n1_probe_queries: array<vec4f>;
@group(3) @binding(4) var<storage, read_write> n1_probe_results: array<f32>;

@fragment
fn n1_probe_distance(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let index = u32(position.x) + u32(position.y) * ${columns}u;
  let query = n1_probe_queries[index];
  n1_probe_results[index] = stroke_distance(query.xy, 0.0, query.z, query.w);
  return vec4f(0.0);
}
`;
}

// `useBvh` false scans every stroke without a stack. That is the reference: a
// huge band on the BVH path would instead maximise the sixteen-slot stack and
// silently drop subtrees, so the reference itself could come back too large.
async function probeDistances(mounted, queries, useBvh) {
  const device = mounted.renderer.device;
  const rows = Math.ceil(queries.length / PROBE_COLUMNS);
  const total = rows * PROBE_COLUMNS;
  const queryData = new Float32Array(total * 4);
  queries.forEach((query, index) => queryData.set([query[0], query[1], query[2], query[3]], index * 4));
  for (let index = queries.length; index < total; index++) queryData.set([queries[0][0], queries[0][1], queries[0][2], queries[0][3]], index * 4);
  const queryBuffer = device.createBuffer({ size: queryData.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(queryBuffer, 0, queryData);
  const resultBytes = total * 4;
  const resultBuffer = device.createBuffer({ size: resultBytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
  const readback = device.createBuffer({ size: resultBytes, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
  const target = device.createTexture({ size: { width: PROBE_COLUMNS, height: rows }, format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT });
  const emptyLayout = device.createBindGroupLayout({ entries: [] });
  const ioLayout = device.createBindGroupLayout({ entries: [
    { binding: 3, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } },
    { binding: 4, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'storage' } },
  ] });
  const module = device.createShaderModule({ code: composeShaderSource(probeSource(PROBE_COLUMNS), SHADER_API_VERSION) });
  const errors = (await module.getCompilationInfo()).messages.filter((message) => message.type === 'error');
  expect(errors.map((message) => `${message.lineNum}:${message.linePos} ${message.message}`)).toEqual([]);
  const pipeline = device.createRenderPipeline({
    layout: device.createPipelineLayout({ bindGroupLayouts: [mounted.renderer.getStrokeLayout(), emptyLayout, mounted.renderer.getSpatialLayout(), ioLayout] }),
    vertex: { module, entryPoint: 'n1_internal_fullscreen_vertex_main' },
    fragment: { module, entryPoint: 'n1_probe_distance', targets: [{ format: 'rgba8unorm' }] },
    primitive: { topology: 'triangle-strip' },
  });
  mounted.spatial.setUseBvhForDebug(useBvh);
  const encoder = device.createCommandEncoder();
  const pass = encoder.beginRenderPass({
    colorAttachments: [{ view: target.createView(), clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: 'clear', storeOp: 'discard' }],
  });
  pass.setPipeline(pipeline);
  pass.setBindGroup(0, mounted.raw.getBindGroup());
  pass.setBindGroup(1, device.createBindGroup({ layout: emptyLayout, entries: [] }));
  pass.setBindGroup(2, mounted.spatial.getBindGroup());
  pass.setBindGroup(3, device.createBindGroup({ layout: ioLayout, entries: [
    { binding: 3, resource: { buffer: queryBuffer } },
    { binding: 4, resource: { buffer: resultBuffer } },
  ] }));
  pass.draw(4);
  pass.end();
  encoder.copyBufferToBuffer(resultBuffer, 0, readback, 0, resultBytes);
  device.queue.submit([encoder.finish()]);
  await readback.mapAsync(GPUMapMode.READ);
  const values = new Float32Array(readback.getMappedRange().slice(0, resultBytes));
  readback.unmap();
  readback.destroy(); resultBuffer.destroy(); queryBuffer.destroy(); target.destroy();
  const near = new Float32Array(queries.map((query) => query[2]));
  const far = new Float32Array(queries.map((query) => query[3]));
  return { values, near, far };
}

test('带界距离查询在带内返回真实距离、带外返回 far 哨兵', async () => {
  // Two short strokes in opposite corners plus one point stroke, so the
  // draw-bounds rectangle covers the empty middle: that middle is exactly where
  // an unbounded query descends the tree to produce a distance nobody uses.
  const paths = [
    { points: [[0.2, -0.8, 0.02], [0.3, -0.8, 0.02]] },
    { points: [[0.8, -0.2, 0.02], [0.9, -0.2, 0.02]] },
    { points: [[0.55, -0.55, 0.05]] },
  ];
  const far = 0.05;
  const queries = [
    [0.25, -0.76],  // in range, outside the ink
    [0.52, -0.7],   // inside the draw-bounds rectangle, far from every stroke
    [0.25, -0.72],  // just past the far bound
    [0.55, -0.05],  // outside the draw bounds entirely
    [0.55, -0.55],  // centre of the point stroke
    [0.25, -0.785], // shallow interior of a two-point stroke
  ].map(([x, y]) => [x, y, NO_NEAR_BOUND, far]);
  const mounted = await mountScene(paths);
  try {
    const banded = await probeDistances(mounted, queries, true);
    const reference = await probeDistances(mounted, queries.map(([x, y]) => [x, y, NO_NEAR_BOUND, 1e9]), false);
    const exact = reference.values;
    const actual = banded.values;
    const limit = banded.far;
    for (const index of queries.keys()) {
      if (exact[index] >= 0) {
        // Outside the ink the two paths agree bit for bit inside the interval,
        // and the result beyond it is the bound itself, never an unseen distance.
        expect(actual[index], `query ${index}`).toBe(Math.min(exact[index], limit[index]));
      } else {
        // Inside the ink the bucket is the same value the unbounded query gives.
        expect(actual[index], `query ${index}`).toBe(exact[index]);
      }
    }
    // The empty middle of the rectangle: the exact answer is several times the
    // bound, and it is the whole reason the bounded query exists.
    expect(exact[1]).toBeGreaterThan(limit[1] * 2);
    expect(actual[1]).toBe(limit[1]);
    expect(actual[2]).toBe(limit[2]);
    expect(actual[3]).toBe(limit[3]);
    expect(actual[4]).toBeLessThan(0);
    expect(actual[5]).toBeLessThan(0);
  } finally {
    mounted.dispose();
  }
});

test('近界在墨迹内部饱和，且不影响边缘片元的数值', async () => {
  // One thick disc so the interior is deep enough to saturate, and probes that
  // straddle the boundary, inside it, and in the middle.
  const paths = [{ points: [[0.5, -0.5, 0.2]] }];
  const far = 0.5;
  const near = -0.05;
  const positions = [
    [0.5, -0.29],  // just outside the edge
    [0.5, -0.31],  // just inside the edge
    [0.5, -0.33],  // shallower than the near bound
    [0.5, -0.4],   // deeper than the near bound
    [0.5, -0.5],   // centre, deepest
  ];
  const mounted = await mountScene(paths);
  try {
    const bounded = await probeDistances(mounted, positions.map(([x, y]) => [x, y, near, far]), true);
    const unbounded = await probeDistances(mounted, positions.map(([x, y]) => [x, y, NO_NEAR_BOUND, far]), true);
    const exact = unbounded.values;
    const actual = bounded.values;
    const limit = bounded.near;
    // The reference really is deeper than the bound, otherwise the clamp would
    // be untested.
    expect(exact[4]).toBeLessThan(near);
    expect(exact[3]).toBeLessThan(near);
    // Saturated interior returns the bound itself, not an unseen distance.
    expect(actual[3]).toBe(limit[3]);
    expect(actual[4]).toBe(limit[4]);
    // Shallow interior and the fringe keep the exact value: the bound never
    // leaks into a fragment whose 2x2 quad touches the visible edge.
    for (const index of [0, 1, 2]) {
      expect(actual[index], `query ${index}`).toBe(exact[index]);
    }
    expect(exact[0]).toBeGreaterThan(0);
    expect(exact[1]).toBeLessThan(0);
    expect(exact[2]).toBeGreaterThan(near);
  } finally {
    mounted.dispose();
  }
});

// Dyadic geometry makes the containment comparisons exact in f32. Probes lie
// more than one pixel inside the sweep, ruling out vacuous all-transparent equality.
const UNEVEN_CAPSULE_CASES = [
  {
    name: '等半径线段',
    paths: [{ points: [[0.25, -0.5, 0.0625], [0.75, -0.5, 0.0625]] }],
    probes: [[40, 32]],
  },
  {
    name: '半径沿线段递增',
    paths: [{ points: [[0.25, -0.5, 0.03125], [0.75, -0.5, 0.125]] }],
    probes: [[40, 32]],
  },
  {
    name: '半径沿线段递减',
    paths: [{ points: [[0.25, -0.5, 0.125], [0.75, -0.5, 0.03125]] }],
    probes: [[24, 32]],
  },
  {
    // h = 0.25，|Δr| = 0.25：两者在 f32 中严格相等，退化分支被精确命中；
    // 探针位于粗端圆内部、细端圆外部（旧的 k-mix 近似会判成外部）。
    name: 'abs(radius delta) == h 的包含（dyadic 精确值）',
    paths: [{ points: [[0.375, -0.5, 0.375], [0.625, -0.5, 0.125]] }],
    probes: [[38, 16]],
  },
  {
    // h = 0.125，|Δr| = 0.25 > h：细端圆被粗端圆完全包含，粗端在前。
    name: '>h 的包含（粗端在前）',
    paths: [{ points: [[0.4375, -0.5, 0.375], [0.5625, -0.5, 0.125]] }],
    probes: [[41, 18]],
  },
  {
    // h = 0.125，|Δr| = 0.25 > h：同样的包含关系，但粗端在后（端点顺序互换）。
    name: '>h 的包含（粗端在后）',
    paths: [{ points: [[0.4375, -0.5, 0.125], [0.5625, -0.5, 0.375]] }],
    probes: [[21, 21]],
  },
  {
    // 首尾点重合：方向向量为零，SDF 必须退化为半径相同的圆而不是 NaN。
    name: '首尾点重合的退化线段',
    paths: [{ points: [[0.4375, -0.5, 0.0625], [0.4375, -0.5, 0.0625]] }],
    probes: [[27, 31]],
  },
  {
    // h = 2^-22 < 1e-6; positions remain distinct in f32.
    name: '极短变半径线段',
    paths: [{ points: [[0.5, -0.5, 0.0625], [0.5000002384185791, -0.5, 0.015625]] }],
    probes: [[32, 32]],
  },
  {
    name: '极短等半径线段',
    paths: [{ points: [[0.5, -0.5, 0.0625], [0.5000002384185791, -0.5, 0.0625]] }],
    probes: [[32, 32]],
  },
];

test.each(UNEVEN_CAPSULE_CASES)('精确 Uneven Capsule SDF 下 $name 的 BVH 与 brute-force 像素一致', async ({ paths, probes }) => {
  const { bvh, brute } = await compareScene(paths);
  expect(bvh).toEqual(brute);
  expect(visiblePixelCount(bvh)).toBeGreaterThan(0);
  expect(visiblePixelCount(brute)).toBeGreaterThan(0);
  for (const [x, y] of probes) {
    expect(alphaAtPixel(bvh, x, y)).toBe(255);
  }
});

// One indexed stroke packs a thick horizontal segment and a thin vertical
// segment into the same leaf. The vertical segment is the nearer ink at some
// fragments, so the thick segment's lower bound can sit on or outside the
// current min_distance; equality must still sample. A second indexed stroke
// lies inside the thick envelope, where min_distance + R <= 0. Reference is
// the linear path, not a second SDF.
test.each([
  { label: '全量索引', indexedCount: 2 },
  { label: '只索引前一笔', indexedCount: 1 },
])('叶子内下界贴住与穿过包络时仍与线性查询一致（$label）', async ({ indexedCount }) => {
  const { bvh, brute } = await compareScene([
    { points: [[0.25, -0.5, 0.03125], [0.75, -0.5, 0.125], [0.75, -0.25, 0.03125]] },
    { points: [[0.5, -0.5, 0.03125]] },
  ], false, indexedCount);
  expect(bvh).toEqual(brute);
  expect(visiblePixelCount(bvh)).toBeGreaterThan(0);
  expect(alphaAtPixel(bvh, 32, 32)).toBe(255);
  expect(alphaAtPixel(bvh, 48, 32)).toBe(255);
});

function layeredZigzag(xBegin, yFirst, ySecond, count) {
  const radii = [0.02, 0.06, 0.03, 0.09, 0.025, 0.07, 0.05];
  return Array.from({ length: count }, (_, index) => [
    xBegin + index * 0.06,
    index % 2 ? ySecond : yFirst,
    radii[index % radii.length],
  ]);
}

// Seven strokes force an internal stroke BVH root; paths with 12, 10 and 5
// segments also exercise internal segment nodes, varying radii and overlap.
const LAYERED_VARIABLE_RADIUS_SCENE = [
  { points: layeredZigzag(0.15, -0.35, -0.6, 13) },
  { points: layeredZigzag(0.18, -0.6, -0.35, 11) },
  { points: [[0.5, -0.5, 0.11]] },
  { points: [[0.35, -0.5, 0.02], [0.65, -0.5, 0.09]] },
  { points: [[0.25, -0.55, 0.07], [0.35, -0.45, 0.03], [0.45, -0.55, 0.06], [0.55, -0.45, 0.025], [0.65, -0.55, 0.08], [0.75, -0.45, 0.04]] },
  { points: [[0.78, -0.3, 0.045]] },
  { points: [[0.2, -0.5, 0.05], [0.8, -0.5, 0.015]] },
];

test.each([
  { label: '全量索引', indexedCount: LAYERED_VARIABLE_RADIUS_SCENE.length },
  { label: '前缀索引 + 线性后缀', indexedCount: 5 },
])('多层重叠变半径多段场景（$label）的 BVH 与 brute-force 像素一致', async ({ indexedCount }) => {
  const { bvh, brute } = await compareScene(LAYERED_VARIABLE_RADIUS_SCENE, false, indexedCount);
  expect(bvh).toEqual(brute);
  expect(visiblePixelCount(bvh)).toBeGreaterThan(0);
  expect(visiblePixelCount(brute)).toBeGreaterThan(0);
});

test('空 SpatialIndex 的占位 buffer 满足 group 2 静态绑定最小尺寸', async () => {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH; canvas.height = HEIGHT;
  const renderer = new WebGPURenderer(canvas);
  await renderer.init();
  renderer.resize(WIDTH, HEIGHT);
  const device = renderer.device;
  const raw = new StrokesGpuObject(device, 24, 32);
  const view = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(view, 0, new Float32Array([0, 0, 1, 0]));
  const parameterBuffer = device.createBuffer({ size: 4096, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(parameterBuffer, 0, new Uint32Array([0x000000ff]));
  const uniforms = renderer.createLayerUniformBindGroup(view, parameterBuffer);
  const spatial = new SpatialGpuObject(device, renderer.getSpatialLayout());
  // 空文档、clear 后、只有单点笔画、索引回退时，group 2 的所有数组都为空：
  // 占位 buffer 必须至少满足各自 WGSL runtime 数组元素的 stride（8/48/48/4/4），
  // 否则 draw 阶段的静态绑定校验会报 buffer binding is too small。
  const exports = {
    HEAPU8: new Uint8Array(64),
    sd_spatial_get_generation: () => 1,
    sd_spatial_is_available: () => 1,
    sd_spatial_get_segments: () => 0,
    sd_spatial_get_segment_count: () => 0,
    sd_sizeof_spatial_segment: () => 8,
    sd_spatial_get_stroke_bvh_nodes: () => 0,
    sd_spatial_get_stroke_bvh_node_count: () => 0,
    sd_spatial_get_segment_bvh_nodes: () => 0,
    sd_spatial_get_segment_bvh_node_count: () => 0,
    sd_sizeof_spatial_bvh_node: () => 48,
    sd_spatial_get_stroke_leaf_indices: () => 0,
    sd_spatial_get_stroke_leaf_index_count: () => 0,
    sd_spatial_get_stroke_segment_roots: () => 0,
    sd_spatial_get_stroke_segment_root_count: () => 0,
    sd_spatial_get_stroke_bvh_root: () => INVALID_NODE,
    sd_spatial_get_indexed_stroke_count: () => 0,
    sd_get_stroke_count: () => 1,
  };
  spatial.sync(exports, 1);
  spatial.setQueryStrokeCount(exports, 1);
  const texture = device.createTexture({
    size: { width: WIDTH, height: HEIGHT },
    format: LAYER_TEXTURE_FORMAT,
    usage: GPUTextureUsage.RENDER_ATTACHMENT,
  });
  device.pushErrorScope('validation');
  renderer.beginFrame();
  renderer.beginRenderPass(texture, uniforms, true);
  renderer.drawStrokes(raw.getBindGroup(), spatial.getBindGroup());
  renderer.endRenderPass();
  renderer.endFrame();
  const error = await device.popErrorScope();
  texture.destroy();
  expect(error ? error.message : null).toBeNull();
  spatial.destroy(); raw.destroy(); view.destroy(); parameterBuffer.destroy(); renderer.destroy();
});


test('同一 SpatialGpuObject 增长、缩短、清空及 fallback 恢复后与线性渲染一致', async () => {
  const canvas = document.createElement('canvas'); canvas.width = WIDTH; canvas.height = HEIGHT;
  const renderer = new WebGPURenderer(canvas);
  await renderer.init(); renderer.resize(WIDTH, HEIGHT);
  const device = renderer.device;
  const raw = new StrokesGpuObject(device, 24, 32);
  const spatial = new SpatialGpuObject(device, renderer.getSpatialLayout());
  const view = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const parameterBuffer = device.createBuffer({ size: 4096, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(view, 0, new Float32Array([0, 0, 1, 0]));
  device.queue.writeBuffer(parameterBuffer, 0, new Uint32Array([0x4080bfff]));
  const uniforms = renderer.createLayerUniformBindGroup(view, parameterBuffer);
  const small = [{ points: [[0.2, -0.3, 0.03], [0.8, -0.3, 0.03]] }];
  const large = Array.from({ length: 9 }, (_, index) => ({
    points: Array.from({ length: 8 }, (_, point) => [0.15 + point * 0.1, -0.1 - index * 0.1, 0.025]),
  }));
  const steps = [
    { paths: small }, { paths: large }, { paths: small }, { paths: [] },
    { paths: small, unavailable: true }, { paths: small },
    { paths: large, indexedCount: 4 },
  ];
  try {
    for (const [index, step] of steps.entries()) {
      const scene = createScene(step.paths, step.indexedCount ?? step.paths.length);
      scene.exports.sd_spatial_get_generation = () => index + 1;
      if (step.unavailable) scene.exports.sd_spatial_is_available = () => 0;
      raw.writePointRange(scene.pointData, 0);
      raw.writeAllStrokes(scene.strokes, step.paths.length);
      raw.writeAabb(new Float32Array([0, -1, 1, 0]));
      spatial.setUseBvhForDebug(true);
      spatial.sync(scene.exports, 1);
      spatial.setQueryStrokeCount(scene.exports, 1);
      const bvh = await pixels(renderer, raw, spatial, uniforms);
      spatial.setUseBvhForDebug(false);
      const brute = await pixels(renderer, raw, spatial, uniforms);
      expect(bvh, `sync step ${index}`).toEqual(brute);
      if (step.paths.length) expect(visiblePixelCount(bvh)).toBeGreaterThan(0);
      else expect(visiblePixelCount(bvh)).toBe(0);
    }
  } finally {
    spatial.destroy(); raw.destroy(); view.destroy(); parameterBuffer.destroy(); renderer.destroy();
  }
});

// Sum a column well away from the end caps: a 1px horizontal strip covers
// one pixel of area regardless of its phase relative to pixel centers.
function columnCoverage(image, x) {
  let sum = 0;
  for (let y = 0; y < HEIGHT; y++) sum += alphaAtPixel(image, x, y) / 255;
  return sum;
}

test('亚像素水平笔画在平移相位与连续 zoom 下保持约 1px 的列覆盖', async () => {
  const paths = [{ points: [[0.1, -0.5, 0.001], [0.9, -0.5, 0.001]] }];
  for (let step = 0; step <= 16; step++) {
    const zoom = 0.75 + step / 32;
    const viewer = [0.5 - 0.5 / zoom, -0.5 + (32 + step / 16) / (WIDTH * zoom), zoom, 0];
    const { bvh, brute } = await compareScene(paths, false, 1, viewer);
    expect(bvh, `zoom ${zoom}`).toEqual(brute);
    for (const x of [24, 32, 40]) {
      expect(Math.abs(columnCoverage(bvh, x) - 1), `zoom ${zoom}, column ${x}`).toBeLessThan(0.015);
    }
  }
});

test.each([0, 5, 8])('亚像素、变半径和 hidden 笔画与显式加宽参考像素一致（indexed=%i）', async (indexedCount) => {
  const paths = [
    { points: Array.from({ length: 12 }, (_, i) => [0.15 + i * 0.06, i % 2 ? -0.35 : -0.65, 0.001]) },
    { points: [[0.15, -0.45, 0.001], [0.85, -0.45, 0.03]] },
    { points: [[0.503, -0.503, 0.0001]] },
    { points: [[0.15, -0.55, 0.002], [0.85, -0.55, 0.001]] },
    { points: [[0.15, -0.15, 0.001]] },
    { points: [[0.8, -0.15, 0.002]] },
    { points: [[0.2, -0.8, 0.001], [0.8, -0.2, 0.001]], createdAt: 9 },
    { points: [[0.2, -0.2, 0.001], [0.8, -0.8, 0.001]], erasedAt: 0 },
  ];
  const reference = paths.map((path) => ({
    ...path, points: path.points.map(([x, y, radius]) => [x, y, Math.max(radius, 0.5 / WIDTH)]),
  }));
  const { bvh, brute } = await compareScene(paths, false, indexedCount);
  const expected = await compareScene(reference, false, 0);
  expect(bvh).toEqual(brute);
  expect(bvh).toEqual(expected.brute);
  expect(visiblePixelCount(bvh)).toBeGreaterThan(0);
});

test.each([
  { label: '单点', points: [[0.506, -0.507, 0.00001]] },
  { label: '斜线', points: [[0.15, -0.153, 0.00001], [0.85, -0.847, 0.00001]] },
])('极细$label的紧 draw bounds 保留加宽几何与 AA fringe', async ({ points }) => {
  const reference = points.map(([x, y]) => [x, y, 0.5 / WIDTH]);
  const actual = await compareScene([{ points }]);
  const expected = await compareScene([{ points: reference }]);
  expect(actual.bvh).toEqual(actual.brute);
  expect(actual.bvh).toEqual(expected.bvh);
  expect(visiblePixelCount(actual.bvh)).toBeGreaterThan(0);
});
