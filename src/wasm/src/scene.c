#include <emscripten/emscripten.h>
#include <stddef.h>
#include <assert.h>
#include <stdio.h>
#include <malloc.h>
#include "command.h"
#include "scene.h"
#include "stroke.h"

// TODO need no global variable
// 全局场景管理器
Scene *g_scene = NULL;
bool g_scene_initialized = false;

// TODO 更名scene_init
// 初始化场景
void init_scene(Scene *scene, uint32_t max_objects)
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
void scene_cleanup()
{
    if (!g_scene_initialized)
        return;

    Scene *scene = g_scene;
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

    g_scene_initialized = false;
}

// 生成渲染命令（使用新的 DRAW_OBJECT 命令）
void generate_scene_render_commands_impl(Scene *scene, CommandBuffer *cmd_buffer)
{
    if (!cmd_buffer)
        return;

    // 重置命令缓冲区
    reset_command_buffer(cmd_buffer);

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
                DrawInstancedCommand *cmd = (DrawInstancedCommand *)add_command(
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
int generate_scene_render_commands(CommandBuffer *cmd_buf)
{
    if (!g_scene_initialized)
    {
        return -1;
    }

    generate_scene_render_commands_impl(g_scene, cmd_buf);
    return 0;
}

EMSCRIPTEN_KEEPALIVE
Scene *Scene_new(int max_objects)
{
    if (g_scene_initialized)
    {
        scene_cleanup();
    }

    g_scene = malloc(sizeof(Scene));
    init_scene(g_scene, max_objects);
    g_scene_initialized = true;

    return g_scene;
}

EMSCRIPTEN_KEEPALIVE
uint32_t Scene_add_stroke(const float *vertices_ptr)
{
    if (!g_scene_initialized)
    {
        return -1;
    }
    const uint32_t stroke_id = g_scene->stroke_count;
    if (stroke_id >= g_scene->max_strokes)
    {
        return -1;
    }

    Stroke *stroke = &g_scene->strokes[stroke_id];

    // TODO vertices_ptr没有应用，现在是假数据
    // 初始容量64个点
    stroke->point_capacity = 64;
    stroke->points = (StrokePoint *)malloc(stroke->point_capacity * sizeof(StrokePoint));
    stroke->point_count = 0;

    // 默认黑色
    stroke->color[0] = stroke->color[1] = stroke->color[2] = 0.0f;
    stroke->color[3] = 1.0f;

    g_scene->stroke_count++;
    printf("add stroke: id=%d, stroke count=%d\n", stroke_id, g_scene->stroke_count);
    return stroke_id;
}
