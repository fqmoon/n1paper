#include <emscripten/emscripten.h>
#include <stddef.h>
#include <assert.h>
#include <stdio.h>
#include <malloc.h>
#include "command.h"
#include "scene.h"
#include "string.h"
#include "stroke.h"

void Scene_init(Scene *scene, uint32_t max_objects)
{
    // 初始化笔迹数组（新增）
    scene->strokes = (Stroke *)malloc(max_objects * sizeof(Stroke)); // 复用 max_objects
    scene->stroke_count = 0;
    scene->max_strokes = max_objects;

    // 初始化所有笔迹（新增）
    for (uint32_t i = 0; i < max_objects; i++)
    {
        scene->strokes[i].points = NULL;
        scene->strokes[i].point_count = 0;
        scene->strokes[i].point_capacity = 0;
        scene->strokes[i].color[0] = scene->strokes[i].color[1] =
            scene->strokes[i].color[2] = scene->strokes[i].color[3] = 1.0f;
    }
}

EMSCRIPTEN_KEEPALIVE
void Scene_clean(Scene *scene)
{
    if (!scene)
        return;

    // 清理笔迹（新增）
    if (scene->strokes)
    {
        for (uint32_t i = 0; i < scene->max_strokes; i++)
        {
            if (scene->strokes[i].points)
            {
                free(scene->strokes[i].points);
            }
        }
        free(scene->strokes);
    }
    free(scene);
}

// 生成渲染命令（使用新的 DRAW_OBJECT 命令）
void Scene_generate_render_commands_impl(Scene *scene, CommandBuffer *cmd_buffer)
{
    if (!cmd_buffer || !scene)
        return;

    // 重置命令缓冲区
    CommandBuffer_reset(cmd_buffer);

    // 2. 渲染笔迹
    if (scene->stroke_count > 0)
    {
        printf("生成笔迹渲染命令: 笔迹数量=%d\n", scene->stroke_count);

        // 为每个笔迹生成实例化渲染命令
        for (uint32_t i = 0; i < scene->stroke_count; i++)
        {
            Stroke *stroke = &scene->strokes[i];
            // TODO 判定条件fix
            assert(stroke->points);
            if (stroke->points)
            {
                // TODO 现在不是instance命令逻辑了，不过也可以临时用用…
                // 使用 DRAW_INSTANCED 命令
                DrawInstancedCommand *cmd = (DrawInstancedCommand *)CommandBuffer_add_command(
                    cmd_buffer, RENDER_CMD_DRAW_INSTANCED, sizeof(DrawInstancedCommand));
                if (cmd)
                {
                    // 其实只要一个object id就行
                    cmd->vertex_resource_id = i; // 使用共享的QUAD顶点
                    cmd->instance_resource_id = 0;
                    cmd->instance_count = 0;
                    cmd->_padding = 0;
                }
                printf("    - DRAW_STROKE: object_id=%d\n", i);
            }
        }
    }

    printf("命令生成完成，共 %d 个命令\n", cmd_buffer->command_count);
}

// 生成渲染命令
EMSCRIPTEN_KEEPALIVE
int Scene_generate_render_commands(Scene *scene, CommandBuffer *cmd_buf)
{
    if (!scene)
    {
        return -1;
    }

    Scene_generate_render_commands_impl(scene, cmd_buf);
    return 0;
}

EMSCRIPTEN_KEEPALIVE
Scene *Scene_new(int max_objects)
{
    Scene *scene = malloc(sizeof(Scene));
    Scene_init(scene, max_objects);
    return scene;
}

EMSCRIPTEN_KEEPALIVE
uint32_t Scene_add_stroke(Scene *scene, Stroke *new_stroke)
{
    if (!scene || !new_stroke)
    {
        return -1;
    }
    const uint32_t stroke_id = scene->stroke_count;
    if (stroke_id >= scene->max_strokes)
    {
        // 场景已满，返回错误
        return -1;
    }

    // 从场景的笔迹数组中获取一个位置
    Stroke *dest_stroke = &scene->strokes[stroke_id];

    // TODO 移动接口？还是说Stroke_new本身就不合理
    // 采用“移动”语义，将 new_stroke 的所有权转移到 scene 中
    // 转移 points 缓冲区的所有权
    dest_stroke->points = new_stroke->points;
    dest_stroke->point_count = new_stroke->point_count;
    dest_stroke->point_capacity = new_stroke->point_capacity;
    memcpy(dest_stroke->color, new_stroke->color, sizeof(dest_stroke->color));

    // 将 new_stroke 的指针置空，防止JS端释放时造成 double free
    new_stroke->points = NULL;

    scene->stroke_count++;
    printf("add stroke: id=%d, stroke count=%d\n", stroke_id, scene->stroke_count);
    return stroke_id;
}