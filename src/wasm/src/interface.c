#include "stroke_context.h"
#include <stdint.h>

StrokeContext *sd_new()
{
    return StrokeContext_new();
}
void sd_free(StrokeContext *ctx)
{
    StrokeContext_free(ctx);
}
void sd_clear(StrokeContext *ctx)
{
    StrokeContext_clear(ctx);
}
void sd_concat(StrokeContext *dst, const StrokeContext *src)
{
    StrokeContext_concat(dst, src);
}
uint32_t sd_create_stroke(StrokeContext *ctx)
{
    return StrokeContext_create_stroke(ctx);
}
void sd_last_stroke_add_point(
    StrokeContext *ctx,
    float x, float y, float z, float width, uint32_t color,
    float pressure, float tilt, float ori, uint64_t time)
{
    StrokeContext_last_stroke_add_point(ctx, x, y, z, width, color, pressure, tilt, ori, time);
}
uint8_t *sd_get_all_points_ptr(StrokeContext *ctx)
{
    return StrokeContext_get_all_points_ptr(ctx);
}
uint32_t sd_get_all_points_count(StrokeContext *ctx)
{
    return StrokeContext_get_all_points_count(ctx);
}
uint8_t *sd_get_strokes_ptr(StrokeContext *ctx)
{
    return StrokeContext_get_strokes_ptr(ctx);
}
uint32_t sd_get_strokes_count(const StrokeContext *ctx)
{
    return StrokeContext_get_strokes_count(ctx);
}
uint32_t sd_get_stroke_point_idx(const StrokeContext *ctx, uint32_t stroke_id)
{
    return StrokeContext_get_stroke_point_idx(ctx, stroke_id);
}
uint32_t sd_get_stroke_point_count(const StrokeContext *ctx, uint32_t stroke_id)
{
    return StrokeContext_get_stroke_point_count(ctx, stroke_id);
}
const vec2 *sd_get_stroke_aabb(const StrokeContext *ctx, uint32_t stroke_id)
{
    return StrokeContext_get_stroke_aabb(ctx, stroke_id);
}
