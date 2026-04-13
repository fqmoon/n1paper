#include <emscripten/emscripten.h>
#include <stdlib.h>
#include <stdio.h>
#include <string.h>
#include <assert.h>
#include "scene.h"
#include "stroke.h"

EMSCRIPTEN_KEEPALIVE
int Stroke_new()
{
    if (!g_scene_initialized || g_scene->stroke_count >= g_scene->max_strokes)
    {
        return -1;
    }

    int stroke_id = g_scene->stroke_count;
    Stroke *stroke = &g_scene->strokes[stroke_id];

    // 初始容量64个点
    stroke->point_capacity = 64;
    stroke->points = (StrokePoint *)malloc(stroke->point_capacity * sizeof(StrokePoint));
    stroke->point_count = 0;

    // 默认黑色
    stroke->color[0] = stroke->color[1] = stroke->color[2] = 0.0f;
    stroke->color[3] = 1.0f;

    g_scene->stroke_count++;

    printf("创建笔迹: id=%d\n", stroke_id);
    return stroke_id;
}

EMSCRIPTEN_KEEPALIVE
void Stroke_add_point(int stroke_id, float x, float y, float width, float pressure)
{
    if (!g_scene_initialized || stroke_id < 0 || stroke_id >= g_scene->stroke_count)
    {
        return;
    }

    Stroke *stroke = &g_scene->strokes[stroke_id];

    // TODO replace by utarray
    // 检查容量，必要时扩展
    if (stroke->point_count >= stroke->point_capacity)
    {
        stroke->point_capacity *= 2;
        stroke->points = (StrokePoint *)realloc(stroke->points,
                                                stroke->point_capacity * sizeof(StrokePoint));
    }

    // 添加点
    StrokePoint *point = &stroke->points[stroke->point_count];
    point->x = x;
    point->y = y;
    point->z = 0.0f; // 2D
    point->width = width;
    point->pressure = pressure;
    point->padding = 0.0f;

    stroke->point_count++;
}

EMSCRIPTEN_KEEPALIVE
void Stroke_set_color(int stroke_id, float r, float g, float b, float a)
{
    if (!g_scene_initialized || stroke_id < 0 || stroke_id >= g_scene->stroke_count)
    {
        return;
    }

    Stroke *stroke = &g_scene->strokes[stroke_id];
    stroke->color[0] = r;
    stroke->color[1] = g;
    stroke->color[2] = b;
    stroke->color[3] = a;
}
