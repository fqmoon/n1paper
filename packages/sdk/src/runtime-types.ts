// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/** Runtime shape exposed by the Emscripten-generated WASM module. */
export interface WasmExports {
    HEAPU8: Uint8Array;
    malloc(size: number): number;
    free(pointer: number): void;
    sd_get_version(): number;
    sd_new_strokecontext(): number;
    sd_delete_strokecontext(context: number): void;
    sd_clear_strokecontext(context: number): void;
    sd_concat_strokecontext(target: number, source: number): void;
    sd_create_stroke(context: number): number;
    sd_set_stroke_always_visible(context: number, strokeId: number): void;
    sd_add_point(context: number, x: number, y: number, z: number, width: number, color: number, pressure: number, tilt: number, ori: number, time: number): void;
    sd_sizeof_stroke(): number;
    sd_sizeof_point(): number;
    sd_get_aabb(context: number): number;
    sd_get_point_count(context: number): number;
    sd_get_points(context: number): number;
    sd_get_stroke_count(context: number): number;
    sd_get_strokes(context: number): number;
    sd_get_stroke_at(context: number, strokeId: number): number;
    sd_get_point_at(context: number, pointIndex: number): number;
    sd_stroke_get_point_idx(stroke: number): number;
    sd_stroke_get_point_count(stroke: number): number;
    sd_timeline_get_visible_pos(context: number): number;
    sd_timeline_get_pos(context: number): number;
    sd_timeline_get_end(context: number): number;
    sd_timeline_can_undo(context: number): boolean;
    sd_timeline_can_redo(context: number): boolean;
    sd_timeline_undo(context: number): void;
    sd_timeline_redo(context: number): void;
    sd_erase_mark(context: number, x1: number, y1: number, x2: number, y2: number, radius: number): boolean;
    sd_erase_flush(context: number): boolean;
    sd_stroke_measure_points(context: number, outputLength: number): number;
    sd_stroke_measure_strokes(context: number, outputLength: number): number;
    sd_stroke_encode(context: number, points: number, pointsLength: number, strokes: number, strokesLength: number): number;
    sd_stroke_decode(context: number, timelinePos: number, timelineEnd: number, points: number, pointsLength: number, pointCount: number, pointStride: number, strokes: number, strokesLength: number, strokeCount: number, strokeStride: number): number;
}

export interface WasmModule {
    instance: {
        exports: WasmExports;
    };
}
