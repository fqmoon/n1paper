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

    ctx->timeline.pos = 0;
    ctx->timeline.end = 0;
    ctx->timeline.gesture_pos = 0;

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
    ctx->timeline.pos = 0;
    ctx->timeline.end = 0;
    ctx->timeline.gesture_pos = 0;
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
        stroke->created_at = 1;  // visible by default (overwritten by timeline_commit for history)
        stroke->erased_at = TIMELINE_NONE;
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

static void clean_stale_range(StrokeContext *ctx, uint32_t old_c, uint32_t old_max)
{
    uint32_t count = utarray_len(&ctx->strokes);
    for (uint32_t i = 0; i < count; i++)
    {
        Stroke *s = (Stroke *)utarray_eltptr(&ctx->strokes, i);
        if (old_c < s->created_at && s->created_at <= old_max)
            s->created_at = TIMELINE_NONE;
        if (old_c < s->erased_at && s->erased_at <= old_max)
            s->erased_at = TIMELINE_NONE;
    }
}

bool StrokeContext_erase_mark(StrokeContext *ctx, float x1, float y1, float x2, float y2, float radius)
{
    if (!ctx) return false;

    // 首次调用:预占位 gesture_pos (stale 清理延迟到 erase_flush 执行)
    if (ctx->timeline.gesture_pos == 0)
    {
        ctx->timeline.gesture_pos = ctx->timeline.pos + 1;
    }

    uint32_t gp = ctx->timeline.gesture_pos;
    bool erased_any = false;
    uint32_t stroke_count = utarray_len(&ctx->strokes);

    for (uint32_t i = 0; i < stroke_count; i++)
    {
        Stroke *stroke = (Stroke *)utarray_eltptr(&ctx->strokes, i);

        // 跳过 stale 笔画(undo 后被跳过的未来 action),它们将在 erase_flush 中被清理
        if (ctx->timeline.pos < ctx->timeline.end &&
            stroke->created_at > ctx->timeline.pos && stroke->created_at <= ctx->timeline.end)
            continue;

        if (!timeline_stroke_is_visible(stroke->created_at, stroke->erased_at, gp))
            continue;
        if (check_stroke_segment_collision(ctx, stroke, gp, x1, y1, x2, y2, radius))
        {
            stroke->erased_at = gp;
            erased_any = true;
        }
    }

    if (erased_any)
    {
        glm_aabb2d_invalidate(ctx->aabb);
        for (uint32_t i = 0; i < stroke_count; i++)
        {
            Stroke *s = (Stroke *)utarray_eltptr(&ctx->strokes, i);
            if (ctx->timeline.pos < ctx->timeline.end &&
                s->created_at > ctx->timeline.pos && s->created_at <= ctx->timeline.end)
                continue;
            if (timeline_stroke_is_visible(s->created_at, s->erased_at, gp))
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

    // 检查是否真的有 stroke 被标记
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

    // 确认有笔画被标记后才执行 stale 清理并推进时间线
    if (ctx->timeline.pos < ctx->timeline.end)
        clean_stale_range(ctx, ctx->timeline.pos, ctx->timeline.end);

    ctx->timeline.pos = gp;
    ctx->timeline.end = gp;
    ctx->timeline.gesture_pos = 0;
    return true;
}

void StrokeContext_recompute_aabb(StrokeContext *ctx)
{
    if (!ctx) return;
    glm_aabb2d_invalidate(ctx->aabb);
    uint32_t count = utarray_len(&ctx->strokes);
    for (uint32_t i = 0; i < count; i++)
    {
        Stroke *s = (Stroke *)utarray_eltptr(&ctx->strokes, i);
        if (timeline_stroke_is_visible(s->created_at, s->erased_at, ctx->timeline.pos))
        {
            glm_aabb2d_merge(ctx->aabb, s->aabb, ctx->aabb);
        }
    }
}

uint32_t StrokeContext_timeline_get_pos(const StrokeContext *ctx)
{
    return ctx->timeline.pos;
}

uint32_t StrokeContext_timeline_get_visible_pos(const StrokeContext *ctx)
{
    return timeline_visible_pos(&ctx->timeline);
}

uint32_t StrokeContext_timeline_get_end(const StrokeContext *ctx)
{
    return ctx->timeline.end;
}

void StrokeContext_timeline_commit_stroke(StrokeContext *ctx)
{
    if (!ctx) return;

    uint32_t old_c = ctx->timeline.pos;
    uint32_t old_max = ctx->timeline.end;

    if (old_c < old_max)
        clean_stale_range(ctx, old_c, old_max);

    ctx->timeline.pos++;
    ctx->timeline.end = ctx->timeline.pos;

    uint32_t count = utarray_len(&ctx->strokes);
    if (count > 0)
    {
        Stroke *s = (Stroke *)utarray_eltptr(&ctx->strokes, count - 1);
        s->created_at = ctx->timeline.pos;
        s->erased_at = TIMELINE_NONE;
    }
}

void StrokeContext_timeline_undo(StrokeContext *ctx)
{
    if (!ctx || ctx->timeline.pos == 0) return;
    ctx->timeline.pos--;
}

void StrokeContext_timeline_redo(StrokeContext *ctx)
{
    if (!ctx || ctx->timeline.pos >= ctx->timeline.end) return;
    ctx->timeline.pos++;
}

bool StrokeContext_timeline_can_undo(const StrokeContext *ctx)
{
    return ctx && ctx->timeline.pos > 0;
}

bool StrokeContext_timeline_can_redo(const StrokeContext *ctx)
{
    return ctx && ctx->timeline.pos < ctx->timeline.end;
}
