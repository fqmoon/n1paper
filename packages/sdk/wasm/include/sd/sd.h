// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

#pragma once
#include "cglm/types.h"
#include <stdint.h>
#include <stdbool.h>

#ifndef SD_API

#if defined(_WIN32) && !defined(SD_STATIC)
#ifdef SD_BUILDING_LIB
#define SD_API __declspec(dllexport)
#else
#define SD_API __declspec(dllimport)
#endif

#else

#if defined(EMSCRIPTEN)
#define SD_API __attribute__((visibility("default"))) __attribute__((used))
#else
#define SD_API __attribute__((visibility("default")))
#endif
#endif

#endif

#ifdef __cplusplus
extern "C"
{
#endif

    typedef struct StrokeContext StrokeContext;
    typedef struct StrokePoint StrokePoint;
    typedef struct Stroke Stroke;

    enum SdStrokeCodecError
    {
        SD_STROKE_CODEC_OK = 0,
        SD_STROKE_CODEC_INVALID_ARGUMENT = 1,
        SD_STROKE_CODEC_ACTIVE_GESTURE = 2,
        SD_STROKE_CODEC_INVALID_LAYOUT = 3,
        SD_STROKE_CODEC_INVALID_DATA = 4,
        SD_STROKE_CODEC_LIMIT_EXCEEDED = 5,
        SD_STROKE_CODEC_OUT_OF_MEMORY = 6,
    };

    SD_API const char *sd_get_version(void);

    SD_API StrokeContext *sd_new_strokecontext();
    SD_API void sd_delete_strokecontext(StrokeContext *ctx);
    SD_API void sd_clear_strokecontext(StrokeContext *ctx);
    SD_API uint32_t sd_create_stroke(StrokeContext *ctx);
    // Add a point containing only x, y and radius (three f32 values).
    SD_API void sd_add_point(StrokeContext *ctx, float x, float y, float radius);
    // Atomic overwrite for a single provisional, unindexed drawing stroke; 0 is success.
    SD_API int sd_set_point_range(StrokeContext *ctx, uint32_t start_index, const StrokePoint *points, uint32_t count);

    // StrokePoint is 12 bytes: f32 x, y, radius in that order.
    SD_API StrokePoint *sd_get_points(StrokeContext *ctx);
    SD_API uint32_t sd_get_point_count(StrokeContext *ctx);
    SD_API StrokePoint *sd_get_point_at(StrokeContext *ctx, uint32_t point_idx);

    SD_API Stroke *sd_get_strokes(StrokeContext *ctx);
    SD_API uint32_t sd_get_stroke_count(const StrokeContext *ctx);
    SD_API Stroke *sd_get_stroke_at(StrokeContext *ctx, uint32_t stroke_id);
    SD_API const vec2 *sd_get_stroke_aabb(const StrokeContext *ctx, uint32_t stroke_id);

    SD_API const vec2 *sd_get_aabb(const StrokeContext *ctx);

    SD_API uint32_t sd_stroke_get_point_idx(const Stroke *stroke);
    SD_API uint32_t sd_stroke_get_point_count(const Stroke *stroke);

    SD_API uint32_t sd_sizeof_stroke();
    SD_API uint32_t sd_sizeof_point();

    /* SpatialIndex is a disposable derived index; all returned data is contiguous WASM memory. */
    SD_API const void *sd_spatial_get_segments(const StrokeContext *ctx);
    SD_API uint32_t sd_spatial_get_segment_count(const StrokeContext *ctx);
    SD_API const void *sd_spatial_get_segment_bvh_nodes(const StrokeContext *ctx);
    SD_API uint32_t sd_spatial_get_segment_bvh_node_count(const StrokeContext *ctx);
    SD_API const void *sd_spatial_get_stroke_bvh_nodes(const StrokeContext *ctx);
    SD_API uint32_t sd_spatial_get_stroke_bvh_node_count(const StrokeContext *ctx);
    SD_API const uint32_t *sd_spatial_get_stroke_leaf_indices(const StrokeContext *ctx);
    SD_API uint32_t sd_spatial_get_stroke_leaf_index_count(const StrokeContext *ctx);
    SD_API const uint32_t *sd_spatial_get_stroke_segment_roots(const StrokeContext *ctx);
    SD_API uint32_t sd_spatial_get_stroke_segment_root_count(const StrokeContext *ctx);
    SD_API uint32_t sd_spatial_get_stroke_bvh_root(const StrokeContext *ctx);
    SD_API uint32_t sd_spatial_get_indexed_stroke_count(const StrokeContext *ctx);
    SD_API bool sd_spatial_rebuild(StrokeContext *ctx);
    SD_API uint32_t sd_spatial_get_generation(const StrokeContext *ctx);
    SD_API bool sd_spatial_is_available(const StrokeContext *ctx);
    SD_API uint32_t sd_sizeof_spatial_segment();
    SD_API uint32_t sd_sizeof_spatial_bvh_node();

    SD_API void sd_concat_strokecontext(StrokeContext *dst, const StrokeContext *src);
    SD_API void sd_set_stroke_always_visible(StrokeContext *ctx, uint32_t stroke_id);

    SD_API bool sd_erase_mark(StrokeContext *ctx, float x1, float y1, float x2, float y2, float radius);
    SD_API bool sd_erase_flush(StrokeContext *ctx);
    SD_API bool sd_erase_cancel(StrokeContext *ctx);
    SD_API const uint8_t *sd_get_erase_flags(const StrokeContext *ctx);

    SD_API uint32_t sd_timeline_get_visible_pos(const StrokeContext *ctx);
    SD_API void sd_timeline_undo(StrokeContext *ctx);
    SD_API void sd_timeline_redo(StrokeContext *ctx);
    SD_API bool sd_timeline_can_undo(const StrokeContext *ctx);
    SD_API bool sd_timeline_can_redo(const StrokeContext *ctx);
    SD_API uint32_t sd_timeline_get_pos(const StrokeContext *ctx);
    SD_API uint32_t sd_timeline_get_end(const StrokeContext *ctx);

    // PNTS stores tightly packed little-endian f32 x, y, radius (12 bytes per point).
    SD_API int32_t sd_stroke_measure_points(const StrokeContext *ctx, uint32_t *out_byte_length);
    SD_API int32_t sd_stroke_measure_strokes(const StrokeContext *ctx, uint32_t *out_byte_length);
    SD_API int32_t sd_stroke_encode(
        const StrokeContext *ctx,
        uint8_t *points_data, uint32_t points_capacity,
        uint8_t *strokes_data, uint32_t strokes_capacity);
    SD_API int32_t sd_stroke_decode(
        StrokeContext *dst,
        uint32_t timeline_pos, uint32_t timeline_end,
        const uint8_t *points_data, uint32_t points_byte_length,
        uint32_t points_count, uint32_t points_stride,
        const uint8_t *strokes_data, uint32_t strokes_byte_length,
        uint32_t strokes_count, uint32_t strokes_stride);

#ifdef __cplusplus
}
#endif
