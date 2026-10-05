// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

#include "stroke_codec.h"
#include "stroke_context.h"
#include "stroke.h"
#include "stroke_point.h"
#include "spatial_index.h"
#include <assert.h>
#include <math.h>
#include <stdlib.h>
#include <string.h>

static void add_stroke(StrokeContext *ctx, float x)
{
    StrokeContext *src = StrokeContext_new();
    assert(src);
    assert(StrokeContext_create_stroke(src) == 0);
    StrokeContext_last_stroke_add_point(src, x, 0, 1);
    StrokeContext_last_stroke_add_point(src, x + 1, 0, 1);
    StrokeContext_concat(ctx, src);
    StrokeContext_delete(src);
}

static StrokeContext *history(void)
{
    StrokeContext *c = StrokeContext_new();
    assert(c);
    add_stroke(c, 0);
    add_stroke(c, 20);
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
    assert(pl == 48 && sl == 32);
    assert(read_float(p) == 0.0f);
    assert(read_float(p + 4) == 0.0f);
    assert(read_float(p + 8) == 1.0f);
    assert(read_float(p + 12) == 1.0f);
    assert(read_float(p + 24) == 20.0f);
    StrokeContext *d = StrokeContext_new();
    assert(decode(d, c->timeline.pos, c->timeline.end, p, pl, 4, 12, s, sl, 2, 16) == 0);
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
    assert(decode(target, 1, 0, p, pl, 4, 12, s, sl, 2, 16) == SD_STROKE_CODEC_INVALID_DATA);
    assert(StrokeContext_get_point_count(target) == old);
    assert(decode(target, 2, 2, p, pl, 4, 11, s, sl, 2, 16) == SD_STROKE_CODEC_INVALID_LAYOUT);
    assert(decode(target, 2, 2, p, pl, 4, 48, s, sl, 2, 16) == SD_STROKE_CODEC_INVALID_LAYOUT);
    assert(decode(target, 2, 2, p, pl - 1, 4, 12, s, sl, 2, 16) == SD_STROKE_CODEC_INVALID_LAYOUT);
    assert(decode(target, 2, 2, p, pl, 4, 12, s, sl, 2, 16) == 0);
    uint8_t saved_radius[4];
    memcpy(saved_radius, p + 8, sizeof(saved_radius));
    p[8] = 0;
    p[9] = 0;
    p[10] = 0xc0;
    p[11] = 0x7f; // NaN radius
    assert(decode(target, 2, 2, p, pl, 4, 12, s, sl, 2, 16) == SD_STROKE_CODEC_INVALID_DATA);
    assert(StrokeContext_get_point_at(target, 0)->radius == 1.0f);
    memcpy(p + 8, saved_radius, sizeof(saved_radius));
    s[0] = 5;
    s[1] = 0;
    s[2] = 0;
    s[3] = 0;
    assert(decode(target, 2, 2, p, pl, 4, 12, s, sl, 2, 16) == SD_STROKE_CODEC_INVALID_DATA);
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
    StrokeContext_get_point_at(c, 0)->radius = NAN;
    assert(stroke_codec_measure_points(c, &pl) == SD_STROKE_CODEC_INVALID_DATA);
    StrokeContext_get_point_at(c, 0)->radius = 1.0f;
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
    assert(a->erased_at == UINT32_MAX);
    assert(b->created_at == 2);
    assert(c->timeline.pos == 1 && c->timeline.end == 2);
    assert(StrokeContext_timeline_can_redo(c));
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

static void test_erase_cancel_preserves_content_and_redo(void)
{
    for (int redo_erase = 0; redo_erase < 2; redo_erase++)
    {
        StrokeContext *c = history();
        if (redo_erase)
        {
            assert(StrokeContext_erase_mark(c, 0, 0, 0, 0, 2));
            assert(StrokeContext_erase_flush(c));
        }
        StrokeContext_timeline_undo(c);
        Stroke before[2];
        memcpy(before, StrokeContext_get_strokes(c), sizeof(before));
        uint32_t pos = c->timeline.pos, end = c->timeline.end;
        vec2 bounds[2];
        memcpy(bounds, c->aabb, sizeof(bounds));
        assert(StrokeContext_erase_mark(c, 0, 0, 0, 0, 2));
        assert(!StrokeContext_erase_mark(c, 0, 0, 0, 0, 2));
        assert(memcmp(before, StrokeContext_get_strokes(c), sizeof(before)) == 0);
        assert(memcmp(bounds, c->aabb, sizeof(bounds)) == 0);
        const uint8_t *flags = StrokeContext_get_erase_flags(c);
        assert(flags[0] == 1);
        assert(flags[2] == 0 && flags[3] == 0); // Upload padding is deterministic.
        assert(utarray_len(&c->pending_erase_flags) == 4);
        assert(c->timeline.pos == pos && c->timeline.end == end);
        assert(StrokeContext_timeline_can_redo(c));
        assert(StrokeContext_erase_cancel(c));
        assert(!StrokeContext_erase_cancel(c));
        assert(!StrokeContext_erase_flush(c));
        assert(memcmp(before, StrokeContext_get_strokes(c), sizeof(before)) == 0);
        assert(StrokeContext_get_erase_flags(c)[0] == 0);
        uint32_t length;
        assert(stroke_codec_measure_strokes(c, &length) == SD_STROKE_CODEC_OK);
        StrokeContext_timeline_redo(c);
        assert(c->timeline.pos == end);
        assert(StrokeContext_erase_mark(c, 0, 0, 0, 0, 2) == !redo_erase);
        StrokeContext_clear(c);
        assert(!StrokeContext_has_pending_erase(c));
        StrokeContext_delete(c);
    }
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

static void add_polyline(StrokeContext *ctx, float x, uint32_t point_count)
{
    StrokeContext *src = StrokeContext_new();
    assert(src && point_count > 0);
    assert(StrokeContext_create_stroke(src) == 0);
    for (uint32_t i = 0; i < point_count; i++)
    {
        const float y = i % 2u == 0u ? (float)i : -(float)i;
        StrokeContext_last_stroke_add_point(src, x + (float)i, y, (float)(i + 1u));
    }
    StrokeContext_concat(ctx, src);
    StrokeContext_delete(src);
}

static void assert_float_eq(float actual, float expected)
{
    assert(fabsf(actual - expected) < 0.0001f);
}

static void assert_segment_tree(const SpatialIndex *index, uint32_t node_index, uint32_t expected_begin, uint32_t expected_count)
{
    assert(node_index < index->segment_bvh_node_count);
    const SdBvhNode *node = &index->segment_bvh_nodes[node_index];
    if (node->left == SD_SPATIAL_INVALID_NODE)
    {
        assert(node->right == SD_SPATIAL_INVALID_NODE);
        assert(node->begin >= expected_begin);
        assert(node->begin + node->count <= expected_begin + expected_count);
        assert(node->count > 0 && node->count <= SD_SPATIAL_SEGMENT_LEAF_SIZE);
        return;
    }
    assert(node->right != SD_SPATIAL_INVALID_NODE);
    assert(node->begin == 0 && node->count == 0);
    assert_segment_tree(index, node->left, expected_begin, expected_count);
    assert_segment_tree(index, node->right, expected_begin, expected_count);
}

static void test_spatial_index_build_and_lifecycle(void)
{
    StrokeContext *ctx = StrokeContext_new();
    assert(ctx && ctx->spatial_index.available);
    add_polyline(ctx, 0.0f, 6);  /* five segments fit within one leaf */
    add_polyline(ctx, 20.0f, 1); /* a point-only Stroke remains queryable */
    add_polyline(ctx, 40.0f, 2);
    assert(ctx->spatial_index.indexed_stroke_count == 0);
    assert(SpatialIndex_rebuild(&ctx->spatial_index, ctx));

    const SpatialIndex *index = &ctx->spatial_index;
    assert(index->available);
    assert(index->segment_count == 6);
    assert(index->stroke_segment_root_count == 3);
    assert(index->stroke_segment_roots[0] != SD_SPATIAL_INVALID_NODE);
    assert(index->stroke_segment_roots[1] == SD_SPATIAL_INVALID_NODE);
    assert(index->stroke_segment_roots[2] != SD_SPATIAL_INVALID_NODE);
    assert(index->segment_bvh_node_count == 2);
    assert_segment_tree(index, index->stroke_segment_roots[0], 0, 5);
    assert_segment_tree(index, index->stroke_segment_roots[2], 5, 1);

    const SdBvhNode *first_root = &index->segment_bvh_nodes[index->stroke_segment_roots[0]];
    assert_float_eq(first_root->min_x, 0.0f);
    assert_float_eq(first_root->max_x, 5.0f);
    assert_float_eq(first_root->min_y, -5.0f);
    assert_float_eq(first_root->max_y, 4.0f);
    assert_float_eq(first_root->max_radius, 6.0f);

    assert(index->stroke_bvh_root != SD_SPATIAL_INVALID_NODE);
    assert(index->stroke_leaf_index_count == 3);
    bool seen[3] = {false, false, false};
    for (uint32_t i = 0; i < index->stroke_leaf_index_count; i++)
    {
        const uint32_t stroke_index = index->stroke_leaf_indices[i];
        assert(stroke_index < 3);
        assert(!seen[stroke_index]);
        seen[stroke_index] = true;
    }
    assert(seen[0] && seen[1] && seen[2]);
    const SdBvhNode *stroke_root = &index->stroke_bvh_nodes[index->stroke_bvh_root];
    assert_float_eq(stroke_root->min_x, 0.0f);
    assert_float_eq(stroke_root->max_x, 41.0f);
    assert_float_eq(stroke_root->min_y, -5.0f);
    assert_float_eq(stroke_root->max_y, 4.0f);
    assert_float_eq(stroke_root->max_radius, 6.0f);

    const uint32_t generation = index->generation;
    StrokeContext_timeline_undo(ctx);
    StrokeContext_timeline_redo(ctx);
    assert(ctx->spatial_index.generation == generation);

    uint8_t *points, *strokes;
    uint32_t points_length, strokes_length;
    encode(ctx, &points, &points_length, &strokes, &strokes_length);
    StrokeContext *decoded = StrokeContext_new();
    assert(decoded);
    assert(decode(decoded, ctx->timeline.pos, ctx->timeline.end, points, points_length,
        StrokeContext_get_point_count(ctx), 12, strokes, strokes_length,
        StrokeContext_get_stroke_count(ctx), 16) == 0);
    assert(decoded->spatial_index.available);
    assert(decoded->spatial_index.indexed_stroke_count == 3);
    assert(decoded->spatial_index.segment_count == index->segment_count);
    assert(decoded->spatial_index.stroke_leaf_index_count == index->stroke_leaf_index_count);
    free(points);
    free(strokes);
    StrokeContext_delete(decoded);

    StrokeContext_clear(ctx);
    assert(ctx->spatial_index.available);
    assert(ctx->spatial_index.segment_count == 0);
    assert(ctx->spatial_index.indexed_stroke_count == 0);
    assert(ctx->spatial_index.segment_bvh_node_count == 0);
    assert(ctx->spatial_index.stroke_bvh_root == SD_SPATIAL_INVALID_NODE);
    StrokeContext_delete(ctx);
}

static void test_spatial_index_allocation_failure_falls_back(void)
{
    StrokeContext *ctx = history();
    assert(SpatialIndex_rebuild(&ctx->spatial_index, ctx));
    assert(ctx->spatial_index.available);
    ctx->spatial_index.force_allocation_failure = true;
    add_polyline(ctx, 100.0f, 2);
    assert(StrokeContext_get_stroke_count(ctx) == 3);
    assert(ctx->spatial_index.available);
    assert(ctx->spatial_index.indexed_stroke_count == 2);
    assert(!SpatialIndex_rebuild(&ctx->spatial_index, ctx));
    assert(!ctx->spatial_index.available);
    assert(ctx->spatial_index.indexed_stroke_count == 0);
    assert(ctx->spatial_index.segment_count == 0);

    ctx->spatial_index.force_allocation_failure = false;
    assert(SpatialIndex_rebuild(&ctx->spatial_index, ctx));
    assert(ctx->spatial_index.available);
    assert(ctx->spatial_index.segment_count == 3);
    assert(ctx->spatial_index.indexed_stroke_count == 3);
    StrokeContext_delete(ctx);
}

static void test_spatial_index_prefix_survives_append(void)
{
    StrokeContext *ctx = history();
    assert(ctx->spatial_index.indexed_stroke_count == 0);
    assert(SpatialIndex_rebuild(&ctx->spatial_index, ctx));
    const uint32_t generation = ctx->spatial_index.generation;
    const SdBvhNode *nodes = ctx->spatial_index.stroke_bvh_nodes;

    add_polyline(ctx, 40.0f, 2);
    add_polyline(ctx, 60.0f, 1);
    assert(ctx->spatial_index.available);
    assert(ctx->spatial_index.generation == generation);
    assert(ctx->spatial_index.stroke_bvh_nodes == nodes);
    assert(ctx->spatial_index.indexed_stroke_count == 2);
    assert(StrokeContext_get_stroke_count(ctx) == 4);

    assert(SpatialIndex_rebuild(&ctx->spatial_index, ctx));
    assert(ctx->spatial_index.indexed_stroke_count == 4);
    assert(ctx->spatial_index.generation == generation + 1);
    StrokeContext_last_stroke_add_point(ctx, 61.0f, 0.0f, 1.0f);
    assert(!ctx->spatial_index.available);
    assert(ctx->spatial_index.indexed_stroke_count == 0);
    StrokeContext_delete(ctx);
}

int main(void)
{
    test_round_trip();
    test_validation_and_transaction();
    test_capacity_and_bad_point();
    test_erase_after_undo_discards_redo_branch();
    test_empty_erase_after_undo_keeps_redo_branch();
    test_erase_cancel_preserves_content_and_redo();
    test_spatial_index_build_and_lifecycle();
    test_spatial_index_allocation_failure_falls_back();
    test_spatial_index_prefix_survives_append();
    return 0;
}
