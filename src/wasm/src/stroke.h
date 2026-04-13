#pragma once
#include <stdint.h>
#include <stdbool.h>

// 笔迹点结构
typedef struct StrokePoint
{
    float x, y, z;  // 位置
    float width;    // 宽度
    float pressure; // 压力（影响透明度）
    float padding;  // 填充对齐
} StrokePoint;

// 笔迹结构
typedef struct Stroke
{
    StrokePoint *points;     // 点数组
    uint32_t point_count;    // 点的数量
    uint32_t point_capacity; // 容量
    float color[4];          // 颜色 RGBA
} Stroke;
