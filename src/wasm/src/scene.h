#pragma once
#include <stdbool.h>

typedef struct Stroke Stroke;

typedef struct
{
    Stroke *strokes;       // 笔迹数组（新增）
    uint32_t stroke_count; // 笔迹数量
    uint32_t max_strokes;  // 最大笔迹数量
} Scene;

extern Scene *g_scene;
extern bool g_scene_initialized;