// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

#include "stroke_context.h"
#include "stroke.h"
#include "stroke_point.h"
#include "util.h"
#include "algorithm.h"
#include <stdio.h>
#include <assert.h>
#include <stdlib.h>

#define DEFAULT_STROKE_CNT (1000)
#define DEFAULT_STROKE_POINT_CNT (1000 * 10)

StrokeContext *StrokeContext_new()
{
    StrokeContext *ctx = (StrokeContext *)malloc(sizeof(StrokeContext));
    if (ctx)
    {
        StrokeContext_init(ctx);
    }
    return ctx;
}

void StrokeContext_init(StrokeContext *ctx)
{
    // TODO assert, no return
    if (!ctx)
        return;

    utarray_init(&ctx->points, &strokepoint_icd);
    utarray_reserve(&ctx->points, DEFAULT_STROKE_POINT_CNT);

    utarray_init(&ctx->strokes, &stroke_icd);
    utarray_reserve(&ctx->strokes, DEFAULT_STROKE_CNT);

    glm_aabb2d_invalidate(ctx->aabb);
}

void StrokeContext_deinit(StrokeContext *ctx)
{
    if (!ctx)
        return;

    utarray_done(&ctx->points);
    utarray_done(&ctx->strokes);
    glm_aabb2d_invalidate(ctx->aabb);
}

void StrokeContext_delete(StrokeContext *ctx)
{
    if (!ctx)
        return;

    StrokeContext_deinit(ctx);
    free(ctx);
}

void StrokeContext_clear(StrokeContext *ctx)
{
    if (!ctx)
        return;

    utarray_clear(&ctx->points);
    utarray_clear(&ctx->strokes);
    glm_aabb2d_invalidate(ctx->aabb);
}

StrokePoint *StrokeContext_get_points(const StrokeContext *ctx)
{
    return utarray_eltptr(&ctx->points, 0);
}

uint32_t StrokeContext_get_point_count(const StrokeContext *ctx)
{
    return utarray_len(&ctx->points);
}

Stroke *StrokeContext_get_strokes(const StrokeContext *ctx)
{
    return utarray_eltptr(&ctx->strokes, 0);
}

uint32_t StrokeContext_get_stroke_count(const StrokeContext *ctx)
{
    return utarray_len(&ctx->strokes);
}

Stroke *StrokeContext_get_stroke_at(const StrokeContext *ctx, uint32_t stroke_id)
{
    if (!ctx || stroke_id >= utarray_len(&ctx->strokes))
        return NULL;
    return utarray_eltptr(&ctx->strokes, stroke_id);
}

uint32_t StrokeContext_create_stroke(StrokeContext *ctx)
{
    if (!ctx)
        return -1;
    const uint32_t stroke_id = utarray_len(&ctx->strokes);
    utarray_extend_back(&ctx->strokes);

    Stroke *stroke = StrokeContext_get_stroke_at(ctx, stroke_id);
    if (stroke)
    {
        stroke->point_idx = utarray_len(&ctx->points);
        stroke->point_count = 0;
    }

    return stroke_id;
}

void StrokeContext_last_stroke_add_point(StrokeContext *ctx, float x, float y, float z, float width, uint32_t color, float pressure, float tilt, float ori, uint64_t time)
{
    if (!ctx)
        return;

    uint32_t stroke_count = StrokeContext_get_stroke_count(ctx);
    if (stroke_count == 0)
    {
        return;
    }
    uint32_t stroke_id = stroke_count - 1;
    Stroke *stroke = StrokeContext_get_stroke_at(ctx, stroke_id);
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
    utarray_push_back(&ctx->points, &point);

    glm_aabb2d_merge(ctx->aabb, stroke->aabb, ctx->aabb);
}

uint32_t StrokeContext_get_point_idx(const StrokeContext *ctx, uint32_t stroke_id)
{
    const Stroke *stroke = StrokeContext_get_stroke_at(ctx, stroke_id);
    if (stroke == NULL)
    {
        fprintf(stderr, "stroke_id %u not exist\n", stroke_id);
        return -1;
    }
    return stroke->point_idx;
}

const vec2 *StrokeContext_get_stroke_aabb(const StrokeContext *ctx, uint32_t stroke_id)
{
    const Stroke *stroke = StrokeContext_get_stroke_at(ctx, stroke_id);
    if (stroke == NULL)
    {
        fprintf(stderr, "stroke_id %u not exist\n", stroke_id);
        return NULL;
    }
    return Stroke_get_aabb(stroke);
}

const vec2 *StrokeContext_get_aabb(const StrokeContext *ctx)
{
    return ctx->aabb;
}

StrokePoint *StrokeContext_get_point_at(const StrokeContext *ctx, uint32_t point_idx)
{
    if (!ctx || point_idx >= utarray_len(&ctx->points))
        return NULL;
    return utarray_eltptr(&ctx->points, point_idx);
}

void StrokeContext_concat(StrokeContext *dst, const StrokeContext *src)
{
    CHECK(dst && src);

    uint32_t src_strokes_cnt = StrokeContext_get_stroke_count(src);
    for (uint32_t i = 0; i < src_strokes_cnt; i++)
    {
        Stroke *src_stroke = StrokeContext_get_stroke_at(src, i);
        CHECK(src_stroke);
        StrokeContext_create_stroke(dst);

        for (uint32_t j = 0; j < src_stroke->point_count; j++)
        {
            StrokePoint *src_point = StrokeContext_get_point_at(src, src_stroke->point_idx + j);
            CHECK(src_point);
            StrokeContext_last_stroke_add_point(dst, src_point->x, src_point->y, src_point->z, src_point->width, src_point->color, src_point->pressure, src_point->tilt, src_point->ori, src_point->time);
        }
    }
}

bool StrokeContext_erase_stroke(StrokeContext *ctx, float x1, float y1, float x2, float y2, float radius)
{
    if (!ctx)
        return false;

    bool erased_any = false;
    uint32_t stroke_count = utarray_len(&ctx->strokes);
    for (uint32_t i = 0; i < stroke_count; i++)
    {
        Stroke *stroke = (Stroke *)utarray_eltptr(&ctx->strokes, i);
        if (check_stroke_segment_collision(ctx, stroke, x1, y1, x2, y2, radius))
        {
            stroke->visible = 0;
            erased_any = true;
        }
    }

    // 如果发生了擦除，这里会把笔画包围盒缩小，比较浪费性能
    // LATER 目前是合理的，但后面实现了UNDO/REDO之后应该有一个tree结构来存
    if (erased_any)
    {
        glm_aabb2d_invalidate(ctx->aabb);
        for (uint32_t i = 0; i < stroke_count; i++)
        {
            Stroke *s = (Stroke *)utarray_eltptr(&ctx->strokes, i);
            if (s->visible)
            {
                glm_aabb2d_merge(ctx->aabb, s->aabb, ctx->aabb);
            }
        }
    }

    return erased_any;
}
