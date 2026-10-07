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
#include <string.h>
#include <math.h>

static const UT_icd erase_flag_icd = {sizeof(uint8_t), NULL, NULL, NULL};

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
    utarray_init(&ctx->pending_erase_flags, &erase_flag_icd);
    SpatialIndex_init(&ctx->spatial_index);

    glm_aabb2d_invalidate(ctx->aabb);
}

void StrokeContext_deinit(StrokeContext *ctx)
{
    if (!ctx)
        return;

    utarray_done(&ctx->points);
    utarray_done(&ctx->strokes);
    utarray_done(&ctx->pending_erase_flags);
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
    utarray_clear(&ctx->pending_erase_flags);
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
    /* Appending a new stroke leaves the indexed history prefix unchanged. */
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

void StrokeContext_last_stroke_add_point(StrokeContext *ctx, float x, float y, float radius)
{
    if (!ctx)
        return;

    uint32_t stroke_count = StrokeContext_get_stroke_count(ctx);
    if (stroke_count == 0)
    {
        return;
    }
    uint32_t stroke_id = stroke_count - 1;
    /* Editing an indexed stroke changes its BVH bounds/segments. */
    if (stroke_id < ctx->spatial_index.indexed_stroke_count)
        SpatialIndex_invalidate(&ctx->spatial_index);
    Stroke *stroke = StrokeContext_get_stroke_at(ctx, stroke_id);
    if (stroke)
    {
        Stroke_add_point(stroke, x, y, radius);
    }

    StrokePoint point = {0};
    point.x = x;
    point.y = y;
    point.radius = radius;
    utarray_push_back(&ctx->points, &point);

    glm_aabb2d_merge(ctx->aabb, stroke->aabb, ctx->aabb);
}

int StrokeContext_set_point_range(StrokeContext *ctx, uint32_t start_index, const StrokePoint *points, uint32_t count)
{
    /* This ABI deliberately excludes committed/history contexts. */
    if (!ctx || !points || count == 0 || StrokeContext_get_stroke_count(ctx) != 1
        || ctx->timeline.pos != 0 || ctx->timeline.end != 0 || ctx->spatial_index.indexed_stroke_count != 0)
        return 1;
    Stroke *stroke = StrokeContext_get_stroke_at(ctx, 0);
    const uint32_t point_count = StrokeContext_get_point_count(ctx);
    if (stroke->created_at != 0 || stroke->erased_at != UINT32_MAX || stroke->point_idx != 0
        || stroke->point_count != point_count || start_index > point_count || count > point_count - start_index)
        return 1;
    for (uint32_t i = 0; i < count; i++)
    {
        if (!isfinite(points[i].x) || !isfinite(points[i].y) || !isfinite(points[i].radius) || points[i].radius <= 0)
            return 1;
    }

    StrokePoint *all_points = StrokeContext_get_points(ctx);
    memmove(all_points + start_index, points, (size_t)count * sizeof(StrokePoint));
    /* Rebuild both bounds, not a union with the old geometry: updates can shrink. */
    glm_aabb2d_invalidate(stroke->aabb);
    for (uint32_t i = 0; i < point_count; i++)
    {
        const StrokePoint *point = all_points + i;
        vec2 lb = {point->x - point->radius, point->y - point->radius};
        vec2 rt = {point->x + point->radius, point->y + point->radius};
        glm_vec2_minv(stroke->aabb[0], lb, stroke->aabb[0]);
        glm_vec2_maxv(stroke->aabb[1], rt, stroke->aabb[1]);
    }
    StrokeContext_recompute_aabb(ctx);
    return 0;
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
            StrokeContext_last_stroke_add_point(dst, src_point->x, src_point->y, src_point->radius);
        }
    }

    dst->timeline.pos += 1;
    dst->timeline.end = dst->timeline.pos;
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

bool StrokeContext_has_pending_erase(const StrokeContext *ctx)
{
    if (!ctx) return false;
    for (uint32_t i = 0; i < utarray_len(&ctx->pending_erase_flags); i++)
        if (*(uint8_t *)utarray_eltptr(&ctx->pending_erase_flags, i)) return true;
    return false;
}

const uint8_t *StrokeContext_get_erase_flags(const StrokeContext *ctx)
{
    return utarray_front(&ctx->pending_erase_flags);
}

bool StrokeContext_erase_mark(StrokeContext *ctx, float x1, float y1, float x2, float y2, float radius)
{
    if (!ctx) return false;
    uint32_t count = utarray_len(&ctx->strokes);
    /* Allocate before changing flags; new slots are zero-initialized. */
    utarray_resize(&ctx->pending_erase_flags, (count + 3u) & ~3u);
    bool changed = false;
    for (uint32_t i = 0; i < count; i++)
    {
        uint8_t *flag = utarray_eltptr(&ctx->pending_erase_flags, i);
        Stroke *stroke = utarray_eltptr(&ctx->strokes, i);
        if (*flag || !timeline_stroke_is_visible(&ctx->timeline, stroke->created_at, stroke->erased_at))
            continue;
        if (check_stroke_segment_collision(ctx, stroke, &ctx->timeline, x1, y1, x2, y2, radius))
        {
            *flag = 1;
            changed = true;
        }
    }
    return changed;
}

bool StrokeContext_erase_cancel(StrokeContext *ctx)
{
    if (!ctx) return false;
    bool changed = StrokeContext_has_pending_erase(ctx);
    if (utarray_len(&ctx->pending_erase_flags))
        memset(ctx->pending_erase_flags.d, 0, utarray_len(&ctx->pending_erase_flags));
    return changed;
}

bool StrokeContext_erase_flush(StrokeContext *ctx)
{
    if (!StrokeContext_has_pending_erase(ctx))
    {
        StrokeContext_erase_cancel(ctx);
        return false;
    }
    Timeline *tl = &ctx->timeline;
    if (tl->pos < tl->end) StrokeContext_clean_stale_range(ctx, tl->pos, tl->end);
    uint32_t next = tl->pos + 1;
    for (uint32_t i = 0; i < utarray_len(&ctx->pending_erase_flags); i++)
    {
        if (*(uint8_t *)utarray_eltptr(&ctx->pending_erase_flags, i))
            StrokeContext_get_stroke_at(ctx, i)->erased_at = next;
    }
    tl->pos = next;
    tl->end = next;
    memset(ctx->pending_erase_flags.d, 0, utarray_len(&ctx->pending_erase_flags));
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
