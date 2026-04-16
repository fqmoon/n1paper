#include <stdlib.h>
#include <stdio.h>
#include <string.h>
#include <assert.h>
#include "stroke.h"

void Stroke_init(Stroke *stroke)
{
    if (!stroke)
        return;

    stroke->point_capacity = 64;
    stroke->points = (StrokePoint *)malloc(stroke->point_capacity * sizeof(StrokePoint));
    assert(stroke->points && "OOM!");
    stroke->point_count = 0;
}

void Stroke_destroy(Stroke *stroke)
{
    if (stroke->points)
    {
        free(stroke->points);
    }
    stroke->point_count = 0;
    stroke->point_capacity = 0;
}

void Stroke_add_point(Stroke *stroke, float x, float y, float z, float width, uint32_t color, float pressure, float tilt, float ori, uint64_t time)
{
    if (!stroke)
        return;

    // TODO replace by utarray
    // 检查容量，必要时扩展
    if (stroke->point_count >= stroke->point_capacity)
    {
        stroke->point_capacity *= 2;
        stroke->points = (StrokePoint *)realloc(stroke->points,
                                                stroke->point_capacity * sizeof(StrokePoint));
    }

    StrokePoint *point = &stroke->points[stroke->point_count];
    point->x = x;
    point->y = y;
    point->z = z;
    point->width = width;
    point->color = color;
    point->pressure = pressure;
    point->tilt = tilt;
    point->ori = ori;
    point->time = time;

    stroke->point_count++;
}