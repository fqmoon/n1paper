#pragma once
#include <stdint.h>
#include <stdbool.h>

// 笔迹点结构
typedef struct StrokePoint
{
    float x, y, z;
    float width; // 宽度（类似半径）
    uint32_t color;
    float pressure;
    float tilt;
    float ori;
    uint64_t time;
} StrokePoint;

// 笔迹结构
typedef struct Stroke
{
    StrokePoint *points;     // 点数组
    uint32_t point_count;    // 点的数量
    uint32_t point_capacity; // 容量
    float color[4];          // 颜色 RGBA TODO 删除
} Stroke;

void Stroke_init(Stroke *stroke);
void Stroke_add_point(Stroke *stroke, float x, float y, float z, float width, uint32_t color, float pressure, float tilt, float ori, uint64_t time);
void Stroke_set_color(Stroke *stroke, float r, float g, float b, float a);
