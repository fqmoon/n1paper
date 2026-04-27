#pragma once
#include <stdint.h>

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

    SD_API StrokeContext *sd_new();
    SD_API void sd_free(StrokeContext *ctx);
    SD_API void sd_clear(StrokeContext *ctx);
    SD_API void sd_concat(StrokeContext *dst, const StrokeContext *src);
    SD_API uint32_t sd_create_stroke(StrokeContext *ctx);
    SD_API void sd_last_stroke_add_point(
        StrokeContext *ctx, float x, float y, float z, float width, uint32_t color,
        float pressure, float tilt, float ori, uint64_t time);
    SD_API uint8_t *sd_get_all_points_ptr(StrokeContext *ctx);
    SD_API uint32_t sd_get_all_points_count(StrokeContext *ctx);
    SD_API uint8_t *sd_get_strokes_ptr(StrokeContext *ctx);
    SD_API uint32_t sd_get_strokes_count(const StrokeContext *ctx);
    SD_API uint32_t sd_get_stroke_point_idx(const StrokeContext *ctx, uint32_t stroke_id);
    SD_API uint32_t sd_get_stroke_point_count(const StrokeContext *ctx, uint32_t stroke_id);

#ifdef __cplusplus
}
#endif
