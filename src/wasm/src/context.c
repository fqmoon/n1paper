#include "context.h"
#include "stroke.h"
#include "strokepoint.h"
#include "util.h"
#include <stdio.h>
#include <assert.h>
#include <stdlib.h>

#define DEFAULT_STROKE_CNT (1000)
#define DEFAULT_STROKE_POINT_CNT (1000 * 10)

Context *Context_new()
{
    Context *ctx = (Context *)malloc(sizeof(Context));
    if (ctx)
    {
        Context_init(ctx);
    }
    return ctx;
}

void Context_init(Context *ctx)
{
    // TODO assert, no return
    if (!ctx)
        return;

    utarray_init(&ctx->stroke_points, &strokepoint_icd);
    utarray_reserve(&ctx->stroke_points, DEFAULT_STROKE_POINT_CNT);

    utarray_init(&ctx->strokes, &stroke_icd);
    utarray_reserve(&ctx->strokes, DEFAULT_STROKE_CNT);
}

void Context_reset(Context *ctx)
{
    // TODO
    assert(false && "not implemented");
}

void Context_destroy(Context *ctx)
{
    if (!ctx)
        return;

    utarray_done(&ctx->stroke_points);
    utarray_done(&ctx->strokes);
}

void Context_free(Context *ctx)
{
    if (!ctx)
        return;

    Context_destroy(ctx);
    free(ctx);
}

void Context_clear(Context *ctx)
{
    if (!ctx)
        return;

    utarray_clear(&ctx->stroke_points);
    utarray_clear(&ctx->strokes);
}

uint8_t *Context_get_all_points_ptr(Context *ctx)
{
    return utarray_eltptr(&ctx->stroke_points, 0);
}

uint32_t Context_get_all_points_count(Context *ctx)
{
    return utarray_len(&ctx->stroke_points);
}

uint8_t *Context_get_strokes_ptr(Context *ctx)
{
    return utarray_eltptr(&ctx->strokes, 0);
}

uint32_t Context_get_strokes_count(const Context *ctx)
{
    return utarray_len(&ctx->strokes);
}

Stroke *Context_get_stroke(const Context *ctx, uint32_t stroke_id)
{
    if (!ctx || stroke_id >= utarray_len(&ctx->strokes))
        return NULL;
    return utarray_eltptr(&ctx->strokes, stroke_id);
}

uint32_t Context_create_stroke(Context *ctx)
{
    if (!ctx)
        return -1;
    const uint32_t stroke_id = utarray_len(&ctx->strokes);
    utarray_extend_back(&ctx->strokes);

    Stroke *stroke = Context_get_stroke(ctx, stroke_id);
    if (stroke)
    {
        stroke->point_idx = utarray_len(&ctx->stroke_points);
        stroke->point_count = 0;
    }

    return stroke_id;
}

void Context_last_stroke_add_point(Context *ctx, float x, float y, float z, float width, uint32_t color, float pressure, float tilt, float ori, uint64_t time)
{
    if (!ctx)
        return;

    uint32_t stroke_count = Context_get_strokes_count(ctx);
    if (stroke_count == 0)
    {
        return;
    }
    uint32_t stroke_id = stroke_count - 1;
    Stroke *stroke = Context_get_stroke(ctx, stroke_id);
    if (stroke)
    {
        Stroke_add_point(stroke, x, y, width);
    }

    StrokePoint point;
    point.x = x;
    point.y = y;
    point.z = z;
    point.width = width;
    point.color = color;
    point.pressure = pressure;
    point.tilt = tilt;
    point.ori = ori;
    point.time = time;
    utarray_push_back(&ctx->stroke_points, &point);
}

uint32_t Context_get_stroke_point_idx(const Context *ctx, uint32_t stroke_id)
{
    const Stroke *stroke = Context_get_stroke(ctx, stroke_id);
    if (stroke == NULL)
    {
        fprintf(stderr, "stroke_id %u not exist\n", stroke_id);
        return -1;
    }
    return stroke->point_idx;
}

uint32_t Context_get_stroke_point_count(const Context *ctx, uint32_t stroke_id)
{
    const Stroke *stroke = Context_get_stroke(ctx, stroke_id);
    if (stroke == NULL)
    {
        fprintf(stderr, "stroke_id %u not exist\n", stroke_id);
        return -1;
    }
    return stroke->point_count;
}

const vec2 *Context_get_stroke_aabb(const Context *ctx, uint32_t stroke_id)
{
    const Stroke *stroke = Context_get_stroke(ctx, stroke_id);
    if (stroke == NULL)
    {
        fprintf(stderr, "stroke_id %u not exist\n", stroke_id);
        return NULL;
    }
    return Stroke_get_aabb(stroke);
}

StrokePoint *Context_get_point(const Context *ctx, uint32_t point_idx)
{
    if (!ctx || point_idx >= utarray_len(&ctx->stroke_points))
        return NULL;
    return utarray_eltptr(&ctx->stroke_points, point_idx);
}

void Context_concat(Context *dst, const Context *src)
{
    CHECK(dst && src);

    uint32_t src_strokes_cnt = Context_get_strokes_count(src);
    for (uint32_t i = 0; i < src_strokes_cnt; i++)
    {
        Stroke *src_stroke = Context_get_stroke(src, i);
        CHECK(src_stroke);
        Context_create_stroke(dst);

        for (uint32_t j = 0; j < src_stroke->point_count; j++)
        {
            StrokePoint *src_point = Context_get_point(src, src_stroke->point_idx + j);
            CHECK(src_point);
            Context_last_stroke_add_point(dst, src_point->x, src_point->y, src_point->z, src_point->width, src_point->color, src_point->pressure, src_point->tilt, src_point->ori, src_point->time);
        }
    }
}
