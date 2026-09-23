// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

#include "stroke_codec.h"
#include "stroke.h"
#include "stroke_context.h"
#include "stroke_point.h"
#include <math.h>
#include <string.h>
#include <limits.h>

#define POINT_STRIDE 48u
#define STROKE_STRIDE 16u
#define POINT_PADDING_OFFSET 28u
#define POINT_TAIL_PADDING_OFFSET 44u
#define MAX_BYTES (64u * 1024u * 1024u)

static void put32(uint8_t *p, uint32_t v)
{
    p[0] = v;
    p[1] = v >> 8;
    p[2] = v >> 16;
    p[3] = v >> 24;
}

static void put64(uint8_t *p, uint64_t v)
{
    for (uint32_t i = 0; i < 8; i++)
        p[i] = (uint8_t)(v >> (i * 8));
}

static uint32_t get32(const uint8_t *p)
{
    return (uint32_t)p[0] | ((uint32_t)p[1] << 8) | ((uint32_t)p[2] << 16) | ((uint32_t)p[3] << 24);
}

static uint64_t get64(const uint8_t *p)
{
    uint64_t v = 0;
    for (uint32_t i = 0; i < 8; i++)
        v |= (uint64_t)p[i] << (i * 8);
    return v;
}

static void putf(uint8_t *p, float v)
{
    uint32_t bits;
    memcpy(&bits, &v, 4);
    put32(p, bits);
}

static float getf(const uint8_t *p)
{
    uint32_t bits = get32(p);
    float v;
    memcpy(&v, &bits, 4);
    return v;
}

static bool finite_point(const StrokePoint *p)
{
    // The Host normalizes viewport_speed only for the default-geometry radius;
    // the raw value remains available to custom shaders and is preserved here.
    return p && isfinite(p->x) && isfinite(p->y) && isfinite(p->reference_radius) && isfinite(p->pressure) && isfinite(p->tilt) && isfinite(p->ori);
}

static bool valid_ctx(const StrokeContext *ctx)
{
    return ctx && ctx->timeline.gesture_pos == 0 && ctx->timeline.pos <= ctx->timeline.end;
}

static bool valid_lifecycle(const Stroke *s, uint32_t end)
{
    return s && (s->created_at == UINT32_MAX || s->created_at <= end) && (s->erased_at == UINT32_MAX || s->erased_at <= end) && (s->created_at == UINT32_MAX || s->erased_at == UINT32_MAX || s->created_at <= s->erased_at);
}

static int32_t validate_model(const StrokeContext *ctx)
{
    if (!valid_ctx(ctx))
        return ctx && ctx->timeline.gesture_pos ? SD_STROKE_CODEC_ACTIVE_GESTURE : SD_STROKE_CODEC_INVALID_DATA;
    uint32_t pn = StrokeContext_get_point_count(ctx), sn = StrokeContext_get_stroke_count(ctx);
    uint64_t bytes = (uint64_t)pn * POINT_STRIDE + (uint64_t)sn * STROKE_STRIDE;
    if (bytes > MAX_BYTES)
        return SD_STROKE_CODEC_LIMIT_EXCEEDED;
    for (uint32_t i = 0; i < pn; i++)
        if (!finite_point(StrokeContext_get_point_at(ctx, i)))
            return SD_STROKE_CODEC_INVALID_DATA;
    for (uint32_t i = 0; i < sn; i++)
    {
        const Stroke *s = StrokeContext_get_stroke_at(ctx, i);
        if (!valid_lifecycle(s, ctx->timeline.end) || s->point_idx > pn || s->point_count > pn - s->point_idx)
            return SD_STROKE_CODEC_INVALID_DATA;
    }
    return SD_STROKE_CODEC_OK;
}

static int32_t measure(const StrokeContext *ctx, uint32_t stride, uint32_t *out, bool points)
{
    if (!ctx || !out)
        return SD_STROKE_CODEC_INVALID_ARGUMENT;
    int32_t validation = validate_model(ctx);
    if (validation)
        return validation;
    uint32_t count = points ? StrokeContext_get_point_count(ctx) : StrokeContext_get_stroke_count(ctx);
    uint64_t bytes = (uint64_t)count * stride;
    if (bytes > MAX_BYTES || bytes > UINT32_MAX)
        return SD_STROKE_CODEC_LIMIT_EXCEEDED;
    *out = (uint32_t)bytes;
    return SD_STROKE_CODEC_OK;
}

int32_t stroke_codec_measure_points(const StrokeContext *c, uint32_t *o)
{
    return measure(c, POINT_STRIDE, o, true);
}

int32_t stroke_codec_measure_strokes(const StrokeContext *c, uint32_t *o)
{
    return measure(c, STROKE_STRIDE, o, false);
}

int32_t stroke_codec_encode(const StrokeContext *ctx, uint8_t *pd, uint32_t pc, uint8_t *sd, uint32_t sc)
{
    uint32_t pl, sl;
    int32_t r = stroke_codec_measure_points(ctx, &pl);
    if (r)
        return r;
    r = stroke_codec_measure_strokes(ctx, &sl);
    if (r)
        return r;
    if ((pl && !pd) || (sl && !sd))
        return SD_STROKE_CODEC_INVALID_ARGUMENT;
    if (pc < pl || sc < sl)
        return SD_STROKE_CODEC_INVALID_LAYOUT;
    for (uint32_t i = 0; i < pl / POINT_STRIDE; i++)
    {
        const StrokePoint *p = StrokeContext_get_point_at(ctx, i);
        uint8_t *d = pd + i * POINT_STRIDE;
        putf(d, p->x);                  // x @ 0
        putf(d + 4, p->y);              // y @ 4
        putf(d + 8, p->reference_radius);           // reference_radius @ 8
        put32(d + 12, p->color);         // color @ 12
        putf(d + 16, p->pressure);       // pressure @ 16
        putf(d + 20, p->tilt);           // tilt @ 20
        putf(d + 24, p->ori);            // orientation @ 24
        put32(d + POINT_PADDING_OFFSET, 0); // explicit padding @ 28
        put64(d + 32, p->timestamp_us);  // timestamp_us @ 32
        putf(d + 40, p->viewport_speed);     // viewportSpeed @ 40
        put32(d + POINT_TAIL_PADDING_OFFSET, 0); // tail padding @ 44
    }
    for (uint32_t i = 0; i < sl / STROKE_STRIDE; i++)
    {
        const Stroke *s = StrokeContext_get_stroke_at(ctx, i);
        uint8_t *d = sd + i * STROKE_STRIDE;
        put32(d, s->point_idx);
        put32(d + 4, s->point_count);
        put32(d + 8, s->created_at);
        put32(d + 12, s->erased_at);
    }
    return SD_STROKE_CODEC_OK;
}

static int32_t view_ok(const uint8_t *data, uint32_t bytes, uint32_t count, uint32_t stride)
{
    if (stride == 0 || count > UINT32_MAX / stride || bytes != count * stride)
        return SD_STROKE_CODEC_INVALID_LAYOUT;
    if (bytes && !data)
        return SD_STROKE_CODEC_INVALID_ARGUMENT;
    return SD_STROKE_CODEC_OK;
}

static void decode_point(const uint8_t *d, StrokePoint *p)
{
    p->x = getf(d);
    p->y = getf(d + 4);
    p->reference_radius = getf(d + 8);
    p->color = get32(d + 12);
    p->pressure = getf(d + 16);
    p->tilt = getf(d + 20);
    p->ori = getf(d + 24);
    // @28..@31 and @44..@47 are reserved padding, not Point fields.
    p->timestamp_us = get64(d + 32);
    p->viewport_speed = getf(d + 40);
}

int32_t stroke_codec_decode(StrokeContext *dst, uint32_t pos, uint32_t end, const uint8_t *pd, uint32_t pl, uint32_t pn, uint32_t ps, const uint8_t *sd, uint32_t sl, uint32_t sn, uint32_t ss)
{
    if (!dst)
        return SD_STROKE_CODEC_INVALID_ARGUMENT;
    if (dst->timeline.gesture_pos != 0)
        return SD_STROKE_CODEC_ACTIVE_GESTURE;
    if (pos > end)
        return SD_STROKE_CODEC_INVALID_DATA;
    if (ps != POINT_STRIDE || ss != STROKE_STRIDE)
        return SD_STROKE_CODEC_INVALID_LAYOUT;
    int32_t r = view_ok(pd, pl, pn, ps);
    if (r)
        return r;
    r = view_ok(sd, sl, sn, ss);
    if (r)
        return r;
    if ((uint64_t)pl + sl > MAX_BYTES)
        return SD_STROKE_CODEC_LIMIT_EXCEEDED;
    StrokeContext replacement;
    StrokeContext_init(&replacement);
    replacement.timeline.pos = pos;
    replacement.timeline.end = end;
    for (uint32_t i = 0; i < pn; i++)
    {
        StrokePoint p = {0};
        const uint8_t *data = pd + i * ps;
        decode_point(data, &p);
        if (!finite_point(&p))
        {
            StrokeContext_deinit(&replacement);
            return SD_STROKE_CODEC_INVALID_DATA;
        }
        utarray_push_back(&replacement.points, &p);
    }
    for (uint32_t i = 0; i < sn; i++)
    {
        const uint8_t *d = sd + i * ss;
        uint32_t idx = get32(d), count = get32(d + 4), created = get32(d + 8), erased = get32(d + 12);
        if (idx > pn || count > pn - idx || (created != UINT32_MAX && created > end) || (erased != UINT32_MAX && erased > end) || (created != UINT32_MAX && erased != UINT32_MAX && created > erased))
        {
            StrokeContext_deinit(&replacement);
            return SD_STROKE_CODEC_INVALID_DATA;
        }
        uint32_t id = StrokeContext_create_stroke(&replacement);
        Stroke *s = StrokeContext_get_stroke_at(&replacement, id);
        if (!s)
        {
            StrokeContext_deinit(&replacement);
            return SD_STROKE_CODEC_OUT_OF_MEMORY;
        }
        s->point_idx = idx;
        s->point_count = 0;
        s->created_at = created;
        s->erased_at = erased;
        glm_aabb2d_invalidate(s->aabb);
        for (uint32_t j = 0; j < count; j++)
        {
            const StrokePoint *p = StrokeContext_get_point_at(&replacement, idx + j);
            Stroke_add_point(s, p->x, p->y, p->reference_radius);
        }
    }
    StrokeContext_recompute_aabb(&replacement);
    SpatialIndex_rebuild(&replacement.spatial_index, &replacement);
    StrokeContext old = *dst;
    *dst = replacement;
    StrokeContext_deinit(&old);
    return SD_STROKE_CODEC_OK;
}
