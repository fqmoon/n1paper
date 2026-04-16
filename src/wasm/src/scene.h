#pragma once
#include <stdbool.h>
#include <stdint.h>

typedef struct Stroke Stroke;
typedef struct CommandBuffer CommandBuffer;

typedef struct
{
    Stroke *strokes;       // 笔迹数组（新增）
    uint32_t stroke_count; // 笔迹数量
    uint32_t max_strokes;  // 最大笔迹数量
} Scene;

void Scene_init(Scene *scene, uint32_t max_objects);
int Scene_generate_render_commands(Scene *scene, CommandBuffer *cmd_buf);
void Scene_clean(Scene *scene);
Scene *Scene_new(int max_objects);
uint32_t Scene_create_stroke(Scene *scene);
Stroke *Scene_get_stroke(Scene *scene, uint32_t stroke_id);