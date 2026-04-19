#include <stdlib.h>
#include <stdio.h>
#include <string.h>
#include <assert.h>
#include "stroke.h"

static const UT_icd strokepoint_icd = {
    .sz = sizeof(StrokePoint),
    .init = NULL,
    .copy = NULL,
    .dtor = NULL,
};

void Stroke_init(Stroke *stroke)
{
    if (!stroke)
        return;

    utarray_init(&stroke->points, &strokepoint_icd);
    utarray_reserve(&stroke->points, 64);

    glm_aabb2d_invalidate(stroke->aabb);
}

void Stroke_destroy(Stroke *stroke)
{
    utarray_done(&stroke->points);

    glm_aabb2d_invalidate(stroke->aabb);
}

void Stroke_copy(Stroke *dst, const Stroke *src)
{
    if (!dst || !src)
        return;

    utarray_init(&dst->points, &strokepoint_icd);
    utarray_concat(&dst->points, (UT_array *)&src->points);

    glm_aabb2d_copy(src->aabb, dst->aabb);
}

void stroke_utarray_init(void *elt)
{
    Stroke_init((Stroke *)elt);
}

void stroke_utarray_dtor(void *elt)
{
    Stroke_destroy((Stroke *)elt);
}

void stroke_utarray_copy(void *dst, const void *src)
{
    Stroke_copy((Stroke *)dst, (const Stroke *)src);
}

void Stroke_add_point(Stroke *stroke, float x, float y, float z, float width, uint32_t color, float pressure, float tilt, float ori, uint64_t time)
{
    if (!stroke)
        return;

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

    utarray_push_back(&stroke->points, &point);

    vec2 pos2d = {x, y};
    glm_vec2_minv(stroke->aabb[0], pos2d, stroke->aabb[0]);
    glm_vec2_maxv(stroke->aabb[1], pos2d, stroke->aabb[1]);
    // printf("aabb:[%f, %f, %f, %f]\n",
    //        stroke->aabb[0][0], stroke->aabb[0][1],
    //        stroke->aabb[1][0], stroke->aabb[1][1]);
}

const vec2 *Stroke_get_aabb(const Stroke *stroke)
{
    return stroke->aabb;
}
