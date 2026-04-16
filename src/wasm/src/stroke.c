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
}

void Stroke_destroy(Stroke *stroke)
{
    utarray_done(&stroke->points);
}

void Stroke_copy(Stroke *dst, const Stroke *src)
{
    if (!dst || !src)
        return;

    utarray_init(&dst->points, &strokepoint_icd);
    utarray_concat(&dst->points, (UT_array *)&src->points);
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
}