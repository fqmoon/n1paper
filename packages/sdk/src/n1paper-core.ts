// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/** n1paper C ABI exports as exposed by the Emscripten glue module. */
export interface N1PaperCoreExports {
  _sd_get_version(): number;
  _sd_new_strokecontext(): number;
  _sd_delete_strokecontext(context: number): void;
  _sd_clear_strokecontext(context: number): void;
  _sd_concat_strokecontext(target: number, source: number): void;
  _sd_create_stroke(context: number): number;
  _sd_set_stroke_always_visible(context: number, strokeId: number): void;
  _sd_add_point(context: number, x: number, y: number, radius: number): void;
  _sd_set_point_range(context: number, startIndex: number, points: number, count: number): number;
  _sd_sizeof_stroke(): number;
  _sd_sizeof_point(): number;
  _sd_spatial_get_segments(context: number): number;
  _sd_spatial_get_segment_count(context: number): number;
  _sd_spatial_get_segment_bvh_nodes(context: number): number;
  _sd_spatial_get_segment_bvh_node_count(context: number): number;
  _sd_spatial_get_stroke_bvh_nodes(context: number): number;
  _sd_spatial_get_stroke_bvh_node_count(context: number): number;
  _sd_spatial_get_stroke_leaf_indices(context: number): number;
  _sd_spatial_get_stroke_leaf_index_count(context: number): number;
  _sd_spatial_get_stroke_segment_roots(context: number): number;
  _sd_spatial_get_stroke_segment_root_count(context: number): number;
  _sd_spatial_get_stroke_bvh_root(context: number): number;
  _sd_spatial_get_indexed_stroke_count(context: number): number;
  _sd_spatial_rebuild(context: number): number;
  _sd_spatial_get_generation(context: number): number;
  _sd_spatial_is_available(context: number): number;
  _sd_sizeof_spatial_segment(): number;
  _sd_sizeof_spatial_bvh_node(): number;
  _sd_get_stroke_aabb(context: number, strokeId: number): number;
  _sd_get_aabb(context: number): number;
  _sd_get_point_count(context: number): number;
  _sd_get_points(context: number): number;
  _sd_get_stroke_count(context: number): number;
  _sd_get_strokes(context: number): number;
  _sd_get_stroke_at(context: number, strokeId: number): number;
  _sd_get_point_at(context: number, pointIndex: number): number;
  _sd_stroke_get_point_idx(stroke: number): number;
  _sd_stroke_get_point_count(stroke: number): number;
  _sd_timeline_get_visible_pos(context: number): number;
  _sd_timeline_get_pos(context: number): number;
  _sd_timeline_get_end(context: number): number;
  _sd_timeline_can_undo(context: number): number;
  _sd_timeline_can_redo(context: number): number;
  _sd_timeline_undo(context: number): void;
  _sd_timeline_redo(context: number): void;
  _sd_erase_mark(context: number, x1: number, y1: number, x2: number, y2: number, radius: number): number;
  _sd_erase_flush(context: number): number;
  _sd_erase_cancel(context: number): number;
  _sd_get_erase_flags(context: number): number;
  _sd_stroke_measure_points(context: number, outputLength: number): number;
  _sd_stroke_measure_strokes(context: number, outputLength: number): number;
  _sd_stroke_encode(context: number, points: number, pointsLength: number, strokes: number, strokesLength: number): number;
  _sd_stroke_decode(context: number, timelinePos: number, timelineEnd: number, points: number, pointsLength: number, pointCount: number, pointStride: number, strokes: number, strokesLength: number, strokeCount: number, strokeStride: number): number;
}

/** Emscripten module members consumed by the SDK. */
export interface N1PaperCoreModule extends N1PaperCoreExports {
  HEAPU8: Uint8Array;
  _malloc(size: number): number;
  _free(pointer: number): void;
  UTF8ToString(pointer: number): string;
}

/** Factory options supported by the SDK's Emscripten glue usage. */
export interface N1PaperCoreModuleOptions {
  locateFile?: (path: string, prefix: string) => string;
  wasmBinary?: ArrayBuffer | ArrayBufferView;
}
