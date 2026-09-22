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

    Timeline_init(&ctx->timeline);
    SpatialIndex_init(&ctx->spatial_index);

    glm_aabb2d_invalidate(ctx->aabb);
}

void StrokeContext_deinit(StrokeContext *ctx)
{
    if (!ctx)
        return;

    utarray_done(&ctx->points);
    utarray_done(&ctx->strokes);
    SpatialIndex_deinit(&ctx->spatial_index);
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
    SpatialIndex_clear(&ctx->spatial_index);
    Timeline_clear(&ctx->timeline);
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
    SpatialIndex_invalidate(&ctx->spatial_index);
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

void StrokeContext_last_stroke_add_point(StrokeContext *ctx, float x, float y, float reference_radius, uint32_t color, float pressure, float tilt, float ori, uint64_t timestamp_us, float viewport_speed)
{
    if (!ctx)
        return;

    SpatialIndex_invalidate(&ctx->spatial_index);
    uint32_t stroke_count = StrokeContext_get_stroke_count(ctx);
    if (stroke_count == 0)
    {
        return;
    }
    uint32_t stroke_id = stroke_count - 1;
    Stroke *stroke = StrokeContext_get_stroke_at(ctx, stroke_id);
    if (stroke)
    {
        Stroke_add_point(stroke, x, y, reference_radius);
    }

    StrokePoint point = {0};
    point.x = x;
    point.y = y;
    point.reference_radius = reference_radius;
    point.color = color;
    point.pressure = pressure;
    point.tilt = tilt;
    point.ori = ori;
    point.timestamp_us = timestamp_us;
    point.viewport_speed = viewport_speed;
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
    if (src_strokes_cnt == 0)
        return;

    if (dst->timeline.pos < dst->timeline.end)
        StrokeContext_clean_stale_range(dst, dst->timeline.pos, dst->timeline.end);

    for (uint32_t i = 0; i < src_strokes_cnt; i++)
    {
        Stroke *src_stroke = StrokeContext_get_stroke_at(src, i);
        CHECK(src_stroke);
        StrokeContext_create_stroke(dst);

        Stroke *dst_stroke = StrokeContext_get_stroke_at(dst, StrokeContext_get_stroke_count(dst) - 1);
        CHECK(dst_stroke);
        dst_stroke->created_at = dst->timeline.pos + 1;
        dst_stroke->erased_at = UINT32_MAX;

        for (uint32_t j = 0; j < src_stroke->point_count; j++)
        {
            StrokePoint *src_point = StrokeContext_get_point_at(src, src_stroke->point_idx + j);
            CHECK(src_point);
            StrokeContext_last_stroke_add_point(dst, src_point->x, src_point->y, src_point->reference_radius, src_point->color, src_point->pressure, src_point->tilt, src_point->ori, src_point->timestamp_us, src_point->viewport_speed);
        }
    }

    dst->timeline.pos += 1;
    dst->timeline.end = dst->timeline.pos;
    SpatialIndex_rebuild(&dst->spatial_index, dst);
}

void StrokeContext_clean_stale_range(StrokeContext *ctx, uint32_t old_c, uint32_t old_max)
{
    uint32_t count = utarray_len(&ctx->strokes);
    for (uint32_t i = 0; i < count; i++)
    {
        Stroke *s = (Stroke *)utarray_eltptr(&ctx->strokes, i);
        if (old_c < s->created_at && s->created_at <= old_max)
            s->created_at = UINT32_MAX;
        if (old_c < s->erased_at && s->erased_at <= old_max)
            s->erased_at = UINT32_MAX;
    }
}

bool StrokeContext_erase_mark(StrokeContext *ctx, float x1, float y1, float x2, float y2, float radius)
{
    if (!ctx)
        return false;

    if (ctx->timeline.gesture_pos == 0)
        ctx->timeline.gesture_pos = ctx->timeline.pos + 1;

    Timeline *tl = &ctx->timeline;
    bool erased_any = false;
    uint32_t stroke_count = utarray_len(&ctx->strokes);

    for (uint32_t i = 0; i < stroke_count; i++)
    {
        Stroke *stroke = (Stroke *)utarray_eltptr(&ctx->strokes, i);

        if (timeline_stroke_is_stale(tl, stroke->created_at))
            continue;
        if (!timeline_stroke_is_visible(tl, stroke->created_at, stroke->erased_at))
            continue;
        if (check_stroke_segment_collision(ctx, stroke, tl, x1, y1, x2, y2, radius))
        {
            if (tl->pos < tl->end)
            {
                StrokeContext_clean_stale_range(ctx, tl->pos, tl->end);
                // 旧 redo 分支已截断，避免同一手势后续命中再次清理新 erased_at。
                tl->end = tl->pos;
            }
            stroke->erased_at = tl->gesture_pos;
            erased_any = true;
        }
    }

    if (erased_any)
    {
        glm_aabb2d_invalidate(ctx->aabb);
        for (uint32_t i = 0; i < stroke_count; i++)
        {
            Stroke *s = (Stroke *)utarray_eltptr(&ctx->strokes, i);
            if (timeline_stroke_is_stale(tl, s->created_at))
                continue;
            if (timeline_stroke_is_visible(tl, s->created_at, s->erased_at))
                glm_aabb2d_merge(ctx->aabb, s->aabb, ctx->aabb);
        }
    }

    return erased_any;
}

bool StrokeContext_erase_flush(StrokeContext *ctx)
{
    if (!ctx || ctx->timeline.gesture_pos == 0)
        return false;

    uint32_t gp = ctx->timeline.gesture_pos;

    bool any_marked = false;
    uint32_t count = utarray_len(&ctx->strokes);
    for (uint32_t i = 0; i < count; i++)
    {
        Stroke *s = (Stroke *)utarray_eltptr(&ctx->strokes, i);
        if (s->erased_at == gp)
        {
            any_marked = true;
            break;
        }
    }

    if (!any_marked)
    {
        ctx->timeline.gesture_pos = 0;
        return false;
    }

    ctx->timeline.pos = gp;
    ctx->timeline.end = gp;
    ctx->timeline.gesture_pos = 0;
    StrokeContext_recompute_aabb(ctx);
    return true;
}

void StrokeContext_recompute_aabb(StrokeContext *ctx)
{
    if (!ctx)
        return;
    glm_aabb2d_invalidate(ctx->aabb);
    uint32_t count = utarray_len(&ctx->strokes);
    for (uint32_t i = 0; i < count; i++)
    {
        Stroke *s = (Stroke *)utarray_eltptr(&ctx->strokes, i);
        if (timeline_stroke_is_visible(&ctx->timeline, s->created_at, s->erased_at))
            glm_aabb2d_merge(ctx->aabb, s->aabb, ctx->aabb);
    }
}

uint32_t StrokeContext_timeline_get_visible_pos(const StrokeContext *ctx)
{
    return timeline_visible_pos(&ctx->timeline);
}

uint32_t StrokeContext_timeline_get_pos(const StrokeContext *ctx)
{
    return ctx ? ctx->timeline.pos : 0;
}

uint32_t StrokeContext_timeline_get_end(const StrokeContext *ctx)
{
    return ctx ? ctx->timeline.end : 0;
}

void StrokeContext_set_stroke_always_visible(StrokeContext *ctx, uint32_t stroke_id)
{
    if (!ctx)
        return;

    Stroke *s = StrokeContext_get_stroke_at(ctx, stroke_id);
    if (!s)
        return;

    s->created_at = 0;
}

void StrokeContext_timeline_undo(StrokeContext *ctx)
{
    if (!ctx || ctx->timeline.pos == 0)
        return;
    ctx->timeline.pos--;
    StrokeContext_recompute_aabb(ctx);
}

void StrokeContext_timeline_redo(StrokeContext *ctx)
{
    if (!ctx || ctx->timeline.pos >= ctx->timeline.end)
        return;
    ctx->timeline.pos++;
    StrokeContext_recompute_aabb(ctx);
}

bool StrokeContext_timeline_can_undo(const StrokeContext *ctx)
{
    return ctx && ctx->timeline.pos > 0;
}

bool StrokeContext_timeline_can_redo(const StrokeContext *ctx)
{
    return ctx && ctx->timeline.pos < ctx->timeline.end;
}
