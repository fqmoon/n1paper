#include <emscripten/emscripten.h>
#include "renderer_core.h"
#include <stdlib.h>
#include <stdio.h>
#include <string.h>
#include <assert.h>

// TODO need no global variable
// 全局场景管理器
static Scene g_scene = {0};
static bool g_scene_initialized = false;

// 初始化渲染器
EMSCRIPTEN_KEEPALIVE
int init_renderer(int max_objects, int cmd_buffer_size) {
    if (g_scene_initialized) {
        cleanup_scene(&g_scene);
    }
    
    init_scene(&g_scene, max_objects, cmd_buffer_size);
    g_scene_initialized = true;
    
    return 0; // 成功
}

// 生成渲染命令
EMSCRIPTEN_KEEPALIVE
int generate_scene_render_commands() {
    if (!g_scene_initialized) {
        return -1;
    }
    
    generate_scene_render_commands_impl(&g_scene);
    return 0;
}

// 获取渲染命令缓冲区
EMSCRIPTEN_KEEPALIVE
uint8_t* get_render_commands() {
    if (!g_scene_initialized || !g_scene.cmd_buffer) {
        return NULL;
    }
    
    return get_command_buffer_data(g_scene.cmd_buffer);
}

// 获取渲染命令数量
EMSCRIPTEN_KEEPALIVE
int get_render_command_count() {
    if (!g_scene_initialized || !g_scene.cmd_buffer) {
        return 0;
    }
    
    return get_command_count(g_scene.cmd_buffer);
}

// 获取命令缓冲区大小
EMSCRIPTEN_KEEPALIVE
int get_render_commands_size() {
    if (!g_scene_initialized || !g_scene.cmd_buffer) {
        return 0;
    }
    
    return g_scene.cmd_buffer->used;
}

// 清理渲染器
EMSCRIPTEN_KEEPALIVE
void cleanup_renderer() {
    if (g_scene_initialized) {
        cleanup_scene(&g_scene);
        g_scene_initialized = false;
    }
}

// 创建笔迹（新增）
EMSCRIPTEN_KEEPALIVE
int create_stroke() {
    if (!g_scene_initialized || g_scene.stroke_count >= g_scene.max_strokes) {
        return -1;
    }
    
    int stroke_id = g_scene.stroke_count;
    Stroke* stroke = &g_scene.strokes[stroke_id];
    
    // 初始容量64个点
    stroke->point_capacity = 64;
    stroke->points = (StrokePoint*)malloc(stroke->point_capacity * sizeof(StrokePoint));
    stroke->point_count = 0;
    
    // 默认黑色
    stroke->color[0] = stroke->color[1] = stroke->color[2] = 0.0f;
    stroke->color[3] = 1.0f;
    
    g_scene.stroke_count++;
    
    printf("创建笔迹: id=%d\n", stroke_id);
    return stroke_id;
}

// 添加笔迹点（新增）
EMSCRIPTEN_KEEPALIVE
void add_stroke_point(int stroke_id, float x, float y, float width, float pressure) {
    if (!g_scene_initialized || stroke_id < 0 || stroke_id >= g_scene.stroke_count) {
        return;
    }
    
    Stroke* stroke = &g_scene.strokes[stroke_id];

    // TODO replace by utarray
    // 检查容量，必要时扩展
    if (stroke->point_count >= stroke->point_capacity) {
        stroke->point_capacity *= 2;
        stroke->points = (StrokePoint*)realloc(stroke->points, 
                                               stroke->point_capacity * sizeof(StrokePoint));
    }
    
    // 添加点
    StrokePoint* point = &stroke->points[stroke->point_count];
    point->x = x;
    point->y = y;
    point->z = 0.0f;  // 2D
    point->width = width;
    point->pressure = pressure;
    point->padding = 0.0f;
    
    stroke->point_count++;
}

// 设置笔迹颜色（新增）
EMSCRIPTEN_KEEPALIVE
void set_stroke_color(int stroke_id, float r, float g, float b, float a) {
    if (!g_scene_initialized || stroke_id < 0 || stroke_id >= g_scene.stroke_count) {
        return;
    }
    
    Stroke* stroke = &g_scene.strokes[stroke_id];
    stroke->color[0] = r;
    stroke->color[1] = g;
    stroke->color[2] = b;
    stroke->color[3] = a;
}

EMSCRIPTEN_KEEPALIVE
uint32_t add_stroke(const float* vertices_ptr) {
    if (!g_scene_initialized) {
        return -1;
    }
    const uint32_t stroke_id = g_scene.stroke_count;
    if (stroke_id >= g_scene.max_strokes) {
        return -1;
    }

    Stroke *stroke = &g_scene.strokes[stroke_id];

    // TODO vertices_ptr没有应用，现在是假数据
    // 初始容量64个点
    stroke->point_capacity = 64;
    stroke->points = (StrokePoint*)malloc(stroke->point_capacity * sizeof(StrokePoint));
    stroke->point_count = 0;
    
    // 默认黑色
    stroke->color[0] = stroke->color[1] = stroke->color[2] = 0.0f;
    stroke->color[3] = 1.0f;

    g_scene.stroke_count++;
    printf("add stroke: id=%d, stroke count=%d\n", stroke_id, g_scene.stroke_count);
    return stroke_id;
}
