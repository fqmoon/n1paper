// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

#include "stroke_codec.h"
#include "stroke_context.h"
#include "stroke.h"
#include "stroke_point.h"
#include <assert.h>
#include <math.h>
#include <stdlib.h>
#include <string.h>

static void add_stroke(StrokeContext *ctx, float x, uint64_t t)
{
    StrokeContext *src = StrokeContext_new();
    assert(src);
    assert(StrokeContext_create_stroke(src) == 0);
    StrokeContext_last_stroke_add_point(src, x, 0, 1, 0xff00ffff, .5f, .1f, .2f, t, 3.0f);
    StrokeContext_last_stroke_add_point(src, x + 1, 0, 1, 0xff00ffff, .6f, .2f, .3f, t + 1, 4.0f);
    StrokeContext_concat(ctx, src);
    StrokeContext_delete(src);
}

static StrokeContext *history(void)
{
    StrokeContext *c = StrokeContext_new();
    assert(c);
    add_stroke(c, 0, 100);
    add_stroke(c, 20, 200);
    return c;
}

static void same(const StrokeContext *a, const StrokeContext *b)
{
    assert(a->timeline.pos == b->timeline.pos && a->timeline.end == b->timeline.end);
    assert(StrokeContext_get_point_count(a) == StrokeContext_get_point_count(b));
    assert(StrokeContext_get_stroke_count(a) == StrokeContext_get_stroke_count(b));
    for (uint32_t i = 0; i < StrokeContext_get_point_count(a); i++)
        assert(memcmp(StrokeContext_get_point_at(a, i), StrokeContext_get_point_at(b, i), sizeof(StrokePoint)) == 0);
    for (uint32_t i = 0; i < StrokeContext_get_stroke_count(a); i++)
    {
        const Stroke *x = StrokeContext_get_stroke_at(a, i), *y = StrokeContext_get_stroke_at(b, i);
        assert(x->point_idx == y->point_idx && x->point_count == y->point_count && x->created_at == y->created_at && x->erased_at == y->erased_at);
    }
}

static void encode(const StrokeContext *c, uint8_t **p, uint32_t *pl, uint8_t **s, uint32_t *sl)
{
    assert(stroke_codec_measure_points(c, pl) == 0);
    assert(stroke_codec_measure_strokes(c, sl) == 0);
    *p = malloc(*pl);
    *s = malloc(*sl);
    assert((*pl == 0 || *p) && (*sl == 0 || *s));
    assert(stroke_codec_encode(c, *p, *pl, *s, *sl) == 0);
}

static int decode(StrokeContext *c, uint32_t pos, uint32_t end, const uint8_t *p, uint32_t pl, uint32_t pn, uint32_t ps, const uint8_t *s, uint32_t sl, uint32_t sn, uint32_t ss)
{
    return stroke_codec_decode(c, pos, end, p, pl, pn, ps, s, sl, sn, ss);
}

static uint32_t read_u32(const uint8_t *p)
{
    return (uint32_t)p[0] | ((uint32_t)p[1] << 8) | ((uint32_t)p[2] << 16) | ((uint32_t)p[3] << 24);
}

static float read_float(const uint8_t *p)
{
    uint32_t bits = read_u32(p);
    float value;
    memcpy(&value, &bits, sizeof(value));
    return value;
}

static uint64_t read_u64(const uint8_t *p)
{
    uint64_t value = 0;
    for (uint32_t i = 0; i < 8; i++)
        value |= (uint64_t)p[i] << (i * 8);
    return value;
}

static void test_round_trip(void)
{
    StrokeContext *c = history();
    StrokeContext_timeline_undo(c);
    StrokeContext_timeline_redo(c);
    assert(StrokeContext_erase_mark(c, 0, 0, 0, 0, 2));
    assert(StrokeContext_erase_flush(c));
    uint8_t *p, *s;
    uint32_t pl, sl;
    encode(c, &p, &pl, &s, &sl);
    assert(pl == 192 && sl == 32);
    assert(read_float(p) == 0.0f);
    assert(read_float(p + 4) == 0.0f);
    assert(read_float(p + 8) == 1.0f);
    assert(read_u32(p + 12) == 0xff00ffff);
    assert(read_float(p + 16) == .5f);
    assert(read_float(p + 20) == .1f);
    assert(read_float(p + 24) == .2f);
    assert(read_u32(p + 28) == 0);
    assert(read_u64(p + 32) == 100);
    assert(read_float(p + 40) == 3.0f);
    assert(read_u32(p + 44) == 0);
    StrokeContext *d = StrokeContext_new();
    assert(decode(d, c->timeline.pos, c->timeline.end, p, pl, 4, 48, s, sl, 2, 16) == 0);
    same(c, d);
    free(p);
    free(s);
    StrokeContext_delete(d);
    StrokeContext_delete(c);
}

static void test_validation_and_transaction(void)
{
    StrokeContext *c = history(), *target = history();
    uint8_t *p, *s;
    uint32_t pl, sl;
    encode(c, &p, &pl, &s, &sl);
    uint32_t old = StrokeContext_get_point_count(target);
    assert(decode(target, 1, 0, p, pl, 4, 48, s, sl, 2, 16) == SD_STROKE_CODEC_INVALID_DATA);
    assert(StrokeContext_get_point_count(target) == old);
    assert(decode(target, 2, 2, p, pl, 4, 39, s, sl, 2, 16) == SD_STROKE_CODEC_INVALID_LAYOUT);
    assert(decode(target, 2, 2, p, pl, 4, 40, s, sl, 2, 16) == SD_STROKE_CODEC_INVALID_LAYOUT);
    assert(decode(target, 2, 2, p, pl - 1, 4, 48, s, sl, 2, 16) == SD_STROKE_CODEC_INVALID_LAYOUT);
    assert(decode(target, 2, 2, p, pl, 4, 48, s, sl, 2, 16) == 0);
    s[0] = 5;
    s[1] = 0;
    s[2] = 0;
    s[3] = 0;
    assert(decode(target, 2, 2, p, pl, 4, 48, s, sl, 2, 16) == SD_STROKE_CODEC_INVALID_DATA);
    assert(StrokeContext_get_point_count(target) == 4);
    free(p);
    free(s);
    StrokeContext_delete(target);
    StrokeContext_delete(c);
}

static void test_capacity_and_bad_point(void)
{
    StrokeContext *c = history();
    uint8_t *p, *s;
    uint32_t pl, sl;
    assert(stroke_codec_measure_points(c, &pl) == 0);
    assert(stroke_codec_measure_strokes(c, &sl) == 0);
    p = malloc(pl);
    s = malloc(sl);
    assert(stroke_codec_encode(c, p, pl - 1, s, sl) == SD_STROKE_CODEC_INVALID_LAYOUT);
    StrokeContext_get_point_at(c, 0)->x = NAN;
    assert(stroke_codec_measure_points(c, &pl) == SD_STROKE_CODEC_INVALID_DATA);
    StrokeContext_delete(c);
    free(p);
    free(s);
    c = history();
    StrokeContext_get_point_at(c, 0)->viewport_speed = NAN;
    assert(stroke_codec_measure_points(c, &pl) == 0);
    assert(StrokeContext_erase_mark(c, 0, 0, 0, 0, 2));
    assert(stroke_codec_measure_points(c, &pl) == SD_STROKE_CODEC_ACTIVE_GESTURE);
    StrokeContext_delete(c);
}

static void test_erase_after_undo_discards_redo_branch(void)
{
    StrokeContext *c = history();
    Stroke *a = StrokeContext_get_stroke_at(c, 0);
    Stroke *b = StrokeContext_get_stroke_at(c, 1);

    StrokeContext_timeline_undo(c);
    assert(c->timeline.pos == 1 && c->timeline.end == 2);
    assert(StrokeContext_timeline_can_redo(c));

    assert(StrokeContext_erase_mark(c, 0, 0, 0, 0, 2));
    assert(a->erased_at == 2);
    assert(b->created_at == UINT32_MAX);
    assert(c->timeline.pos == 1 && c->timeline.end == 1);
    assert(StrokeContext_erase_flush(c));

    assert(c->timeline.pos == 2 && c->timeline.end == 2);
    assert(a->erased_at == 2);
    assert(b->created_at == UINT32_MAX);
    assert(!StrokeContext_timeline_can_redo(c));

    StrokeContext_timeline_undo(c);
    assert(timeline_stroke_is_visible(&c->timeline, a->created_at, a->erased_at));
    StrokeContext_timeline_redo(c);
    assert(!timeline_stroke_is_visible(&c->timeline, a->created_at, a->erased_at));
    StrokeContext_delete(c);
}

static void test_empty_erase_after_undo_keeps_redo_branch(void)
{
    StrokeContext *c = history();
    Stroke *b = StrokeContext_get_stroke_at(c, 1);

    StrokeContext_timeline_undo(c);
    assert(!StrokeContext_erase_mark(c, 10, 0, 10, 0, 1));
    assert(!StrokeContext_erase_flush(c));
    assert(c->timeline.pos == 1 && c->timeline.end == 2);
    assert(b->created_at == 2);
    assert(StrokeContext_timeline_can_redo(c));
    StrokeContext_delete(c);
}

int main(void)
{
    test_round_trip();
    test_validation_and_transaction();
    test_capacity_and_bad_point();
    test_erase_after_undo_discards_redo_branch();
    test_empty_erase_after_undo_keeps_redo_branch();
    return 0;
}
