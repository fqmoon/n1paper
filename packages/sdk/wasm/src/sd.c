// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

#include "sd.h"
#include "stroke_context.h"
#include "stroke.h"
#include "stroke_point.h"
#include "stroke_codec.h"
#include "spatial_index.h"
#include <stdint.h>

#ifndef SD_APP_VERSION
#error "SD_APP_VERSION must be injected by the SDK build"
#endif

SD_API const char *sd_get_version(void)
{
    return SD_APP_VERSION;
}

StrokeContext *sd_new_strokecontext()
{
    return StrokeContext_new();
}

void sd_delete_strokecontext(StrokeContext *ctx)
{
    StrokeContext_delete(ctx);
}

void sd_clear_strokecontext(StrokeContext *ctx)
{
    StrokeContext_clear(ctx);
}

uint32_t sd_create_stroke(StrokeContext *ctx)
{
    return StrokeContext_create_stroke(ctx);
}

void sd_add_point(StrokeContext *ctx, float x, float y, float radius)
{
    StrokeContext_last_stroke_add_point(ctx, x, y, radius);
}

int sd_set_point_range(StrokeContext *ctx, uint32_t start_index, const StrokePoint *points, uint32_t count)
{
    return StrokeContext_set_point_range(ctx, start_index, points, count);
}

SD_API StrokePoint *sd_get_point_at(StrokeContext *ctx, uint32_t point_idx)
{
    return StrokeContext_get_point_at(ctx, point_idx);
}

StrokePoint *sd_get_points(StrokeContext *ctx)
{
    return StrokeContext_get_points(ctx);
}

uint32_t sd_get_point_count(StrokeContext *ctx)
{
    return StrokeContext_get_point_count(ctx);
}

SD_API Stroke *sd_get_stroke_at(StrokeContext *ctx, uint32_t stroke_id)
{
    return StrokeContext_get_stroke_at(ctx, stroke_id);
}

SD_API const vec2 *sd_get_stroke_aabb(const StrokeContext *ctx, uint32_t stroke_id)
{
    return StrokeContext_get_stroke_aabb(ctx, stroke_id);
}

SD_API const vec2 *sd_get_aabb(const StrokeContext *ctx)
{
    return StrokeContext_get_aabb(ctx);
}

SD_API uint32_t sd_stroke_get_point_idx(const Stroke *stroke)
{
    return Stroke_get_point_idx(stroke);
}

SD_API uint32_t sd_stroke_get_point_count(const Stroke *stroke)
{
    return Stroke_get_point_count(stroke);
}

Stroke *sd_get_strokes(StrokeContext *ctx)
{
    return StrokeContext_get_strokes(ctx);
}

uint32_t sd_get_stroke_count(const StrokeContext *ctx)
{
    return StrokeContext_get_stroke_count(ctx);
}

SD_API uint32_t sd_sizeof_stroke()
{
    return sizeof(Stroke);
}

SD_API uint32_t sd_sizeof_point()
{
    return sizeof(StrokePoint);
}

SD_API const void *sd_spatial_get_segments(const StrokeContext *ctx)
{
    return ctx ? ctx->spatial_index.segments : NULL;
}

SD_API uint32_t sd_spatial_get_segment_count(const StrokeContext *ctx)
{
    return ctx ? ctx->spatial_index.segment_count : 0;
}

SD_API const void *sd_spatial_get_segment_bvh_nodes(const StrokeContext *ctx)
{
    return ctx ? ctx->spatial_index.segment_bvh_nodes : NULL;
}

SD_API uint32_t sd_spatial_get_segment_bvh_node_count(const StrokeContext *ctx)
{
    return ctx ? ctx->spatial_index.segment_bvh_node_count : 0;
}

SD_API const void *sd_spatial_get_stroke_bvh_nodes(const StrokeContext *ctx)
{
    return ctx ? ctx->spatial_index.stroke_bvh_nodes : NULL;
}

SD_API uint32_t sd_spatial_get_stroke_bvh_node_count(const StrokeContext *ctx)
{
    return ctx ? ctx->spatial_index.stroke_bvh_node_count : 0;
}

SD_API const uint32_t *sd_spatial_get_stroke_leaf_indices(const StrokeContext *ctx)
{
    return ctx ? ctx->spatial_index.stroke_leaf_indices : NULL;
}

SD_API uint32_t sd_spatial_get_stroke_leaf_index_count(const StrokeContext *ctx)
{
    return ctx ? ctx->spatial_index.stroke_leaf_index_count : 0;
}

SD_API const uint32_t *sd_spatial_get_stroke_segment_roots(const StrokeContext *ctx)
{
    return ctx ? ctx->spatial_index.stroke_segment_roots : NULL;
}

SD_API uint32_t sd_spatial_get_stroke_segment_root_count(const StrokeContext *ctx)
{
    return ctx ? ctx->spatial_index.stroke_segment_root_count : 0;
}

SD_API uint32_t sd_spatial_get_stroke_bvh_root(const StrokeContext *ctx)
{
    return ctx ? ctx->spatial_index.stroke_bvh_root : SD_SPATIAL_INVALID_NODE;
}

SD_API uint32_t sd_spatial_get_indexed_stroke_count(const StrokeContext *ctx)
{
    return ctx ? ctx->spatial_index.indexed_stroke_count : 0;
}

SD_API bool sd_spatial_rebuild(StrokeContext *ctx)
{
    return ctx && SpatialIndex_rebuild(&ctx->spatial_index, ctx);
}

SD_API uint32_t sd_spatial_get_generation(const StrokeContext *ctx)
{
    return ctx ? ctx->spatial_index.generation : 0;
}

SD_API bool sd_spatial_is_available(const StrokeContext *ctx)
{
    return ctx && ctx->spatial_index.available;
}

SD_API uint32_t sd_sizeof_spatial_segment()
{
    return sizeof(SdSegment);
}

SD_API uint32_t sd_sizeof_spatial_bvh_node()
{
    return sizeof(SdBvhNode);
}

SD_API void sd_concat_strokecontext(StrokeContext *dst, const StrokeContext *src)
{
    StrokeContext_concat(dst, src);
}

SD_API bool sd_erase_mark(StrokeContext *ctx, float x1, float y1, float x2, float y2, float radius)
{
    return StrokeContext_erase_mark(ctx, x1, y1, x2, y2, radius);
}

SD_API bool sd_erase_flush(StrokeContext *ctx)
{
    return StrokeContext_erase_flush(ctx);
}

SD_API bool sd_erase_cancel(StrokeContext *ctx)
{
    return StrokeContext_erase_cancel(ctx);
}

SD_API const uint8_t *sd_get_erase_flags(const StrokeContext *ctx)
{
    return StrokeContext_get_erase_flags(ctx);
}

SD_API uint32_t sd_timeline_get_visible_pos(const StrokeContext *ctx)
{
    return StrokeContext_timeline_get_visible_pos(ctx);
}

SD_API void sd_set_stroke_always_visible(StrokeContext *ctx, uint32_t stroke_id)
{
    StrokeContext_set_stroke_always_visible(ctx, stroke_id);
}

SD_API void sd_timeline_undo(StrokeContext *ctx)
{
    StrokeContext_timeline_undo(ctx);
}

SD_API void sd_timeline_redo(StrokeContext *ctx)
{
    StrokeContext_timeline_redo(ctx);
}

SD_API bool sd_timeline_can_undo(const StrokeContext *ctx)
{
    return StrokeContext_timeline_can_undo(ctx);
}

SD_API bool sd_timeline_can_redo(const StrokeContext *ctx)
{
    return StrokeContext_timeline_can_redo(ctx);
}

SD_API uint32_t sd_timeline_get_pos(const StrokeContext *ctx)
{
    return StrokeContext_timeline_get_pos(ctx);
}

SD_API uint32_t sd_timeline_get_end(const StrokeContext *ctx)
{
    return StrokeContext_timeline_get_end(ctx);
}

SD_API int32_t sd_stroke_measure_points(
    const StrokeContext *ctx, uint32_t *out_byte_length)
{
    return stroke_codec_measure_points(ctx, out_byte_length);
}

SD_API int32_t sd_stroke_measure_strokes(
    const StrokeContext *ctx, uint32_t *out_byte_length)
{
    return stroke_codec_measure_strokes(ctx, out_byte_length);
}

SD_API int32_t sd_stroke_encode(
    const StrokeContext *ctx,
    uint8_t *points_data, uint32_t points_capacity,
    uint8_t *strokes_data, uint32_t strokes_capacity)
{
    return stroke_codec_encode(
        ctx, points_data, points_capacity, strokes_data, strokes_capacity);
}

SD_API int32_t sd_stroke_decode(
    StrokeContext *dst,
    uint32_t timeline_pos, uint32_t timeline_end,
    const uint8_t *points_data, uint32_t points_byte_length,
    uint32_t points_count, uint32_t points_stride,
    const uint8_t *strokes_data, uint32_t strokes_byte_length,
    uint32_t strokes_count, uint32_t strokes_stride)
{
    return stroke_codec_decode(
        dst, timeline_pos, timeline_end,
        points_data, points_byte_length, points_count, points_stride,
        strokes_data, strokes_byte_length, strokes_count, strokes_stride);
}
