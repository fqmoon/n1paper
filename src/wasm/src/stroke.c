#include <emscripten/emscripten.h>
#include <stdlib.h>
#include <stdio.h>
#include <string.h>
#include <assert.h>
#include "stroke.h"

EMSCRIPTEN_KEEPALIVE
Stroke *Stroke_new()
{
    Stroke *stroke = (Stroke *)malloc(sizeof(Stroke));
    if (!stroke) return NULL;

    // 初始容量64个点
    stroke->point_capacity = 64;
    stroke->points = (StrokePoint *)malloc(stroke->point_capacity * sizeof(StrokePoint));
    if (!stroke->points) {
        free(stroke);
        return NULL;
    }
    stroke->point_count = 0;

    // 默认黑色
    stroke->color[0] = stroke->color[1] = stroke->color[2] = 0.0f;
    stroke->color[3] = 1.0f;

    return stroke;
}

EMSCRIPTEN_KEEPALIVE
void Stroke_add_point(Stroke *stroke, float x, float y, float z, float width, uint32_t color, float pressure, float tilt, float ori, uint64_t time)
{
    if (!stroke) return;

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

EMSCRIPTEN_KEEPALIVE
void Stroke_set_color(Stroke *stroke, float r, float g, float b, float a)
{
    if (!stroke) return;
    stroke->color[0] = r;
    stroke->color[1] = g;
    stroke->color[2] = b;
    stroke->color[3] = a;
}