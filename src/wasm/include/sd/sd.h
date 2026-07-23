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

    SD_API StrokeContext *sd_new_strokecontext();
    SD_API void sd_delete_strokecontext(StrokeContext *ctx);
    SD_API void sd_clear_strokecontext(StrokeContext *ctx);
    SD_API uint32_t sd_create_stroke(StrokeContext *ctx);
    SD_API void sd_add_point(
        StrokeContext *ctx, float x, float y, float z, float width, uint32_t color,
        float pressure, float tilt, float ori, uint64_t time);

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

    SD_API void sd_concat_strokecontext(StrokeContext *dst, const StrokeContext *src);
    SD_API void sd_set_stroke_always_visible(StrokeContext *ctx, uint32_t stroke_id);

    SD_API bool sd_erase_mark(StrokeContext *ctx, float x1, float y1, float x2, float y2, float radius);
    SD_API bool sd_erase_flush(StrokeContext *ctx);
    SD_API void sd_recompute_aabb(StrokeContext *ctx);

    SD_API uint32_t sd_timeline_get_pos(const StrokeContext *ctx);
    SD_API uint32_t sd_timeline_get_end(const StrokeContext *ctx);
    SD_API uint32_t sd_timeline_get_visible_pos(const StrokeContext *ctx);
    SD_API void sd_timeline_undo(StrokeContext *ctx);
    SD_API void sd_timeline_redo(StrokeContext *ctx);
    SD_API bool sd_timeline_can_undo(const StrokeContext *ctx);
    SD_API bool sd_timeline_can_redo(const StrokeContext *ctx);

#ifdef __cplusplus
}
#endif
