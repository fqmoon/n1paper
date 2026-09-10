// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

#include <stdlib.h>
#include <stdio.h>
#include <string.h>
#include <assert.h>
#include "stroke.h"

static void stroke_utarray_init(void *elt)
{
    Stroke_init((Stroke *)elt);
}

static void stroke_utarray_dtor(void *elt)
{
    Stroke_deinit((Stroke *)elt);
}

static void stroke_utarray_copy(void *dst, const void *src)
{
    Stroke_copy((Stroke *)dst, (const Stroke *)src);
}

const UT_icd stroke_icd = {
    .sz = sizeof(Stroke),
    .init = stroke_utarray_init,
    .copy = stroke_utarray_copy,
    .dtor = stroke_utarray_dtor,
};

void Stroke_init(Stroke *stroke)
{
    if (!stroke)
        return;

    stroke->point_idx = 0;
    stroke->point_count = 0;
    stroke->created_at = UINT32_MAX;
    stroke->erased_at = UINT32_MAX;

    glm_aabb2d_invalidate(stroke->aabb);
}

void Stroke_deinit(Stroke *stroke)
{
    if (!stroke)
        return;

    glm_aabb2d_invalidate(stroke->aabb);
}

void Stroke_copy(Stroke *dst, const Stroke *src)
{
    if (!dst || !src)
        return;

    dst->point_idx = src->point_idx;
    dst->point_count = src->point_count;
    dst->created_at = src->created_at;
    dst->erased_at = src->erased_at;

    glm_aabb2d_copy((vec2 *)src->aabb, dst->aabb);
}

void Stroke_add_point(Stroke *stroke, float x, float y, float reference_radius)
{
    if (!stroke)
        return;

    stroke->point_count++;

    // left-bottom
    vec2 lb = {x - reference_radius, y - reference_radius};
    // right-top
    vec2 rt = {x + reference_radius, y + reference_radius};
    glm_vec2_minv(stroke->aabb[0], lb, stroke->aabb[0]);
    glm_vec2_maxv(stroke->aabb[1], rt, stroke->aabb[1]);
}

uint32_t Stroke_get_point_idx(const Stroke *stroke)
{
    assert(stroke && "stroke is null");
    return stroke->point_idx;
}

uint32_t Stroke_get_point_count(const Stroke *stroke)
{
    assert(stroke && "stroke is null");
    return stroke->point_count;
}

const vec2 *Stroke_get_aabb(const Stroke *stroke)
{
    assert(stroke && "stroke is null");
    return stroke->aabb;
}
