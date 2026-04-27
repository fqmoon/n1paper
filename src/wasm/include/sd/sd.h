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
    typedef struct StrokePoint StrokePoint;
    typedef struct Stroke Stroke;

    SD_API StrokeContext *sd_StrokeContext_new();
    SD_API void sd_StrokeContext_delete(StrokeContext *ctx);
    SD_API void sd_StrokeContext_clear(StrokeContext *ctx);
    SD_API uint32_t sd_create_stroke(StrokeContext *ctx);
    SD_API void sd_add_point(
        StrokeContext *ctx, float x, float y, float z, float width, uint32_t color,
        float pressure, float tilt, float ori, uint64_t time);
    SD_API StrokePoint *sd_get_points(StrokeContext *ctx);
    SD_API uint32_t sd_get_point_count(StrokeContext *ctx);
    SD_API Stroke *sd_get_strokes(StrokeContext *ctx);
    SD_API uint32_t sd_get_stroke_count(const StrokeContext *ctx);

#ifdef __cplusplus
}
#endif
