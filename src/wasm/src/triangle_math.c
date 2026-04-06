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

// 创建三角形对象
EMSCRIPTEN_KEEPALIVE
int create_triangle(float size, float r, float g, float b) {
    if (!g_scene_initialized) {
        return -1;
    }
    
    // 计算三角形顶点
    float height = size * 0.866f; // sqrt(3)/2
    float vertices[9] = {
        // 顶点1: 顶部
        0.0f,       height/2,   0.0f,
        // 顶点2: 左下
        -size/2,   -height/2,   0.0f,
        // 顶点3: 右下
        size/2,    -height/2,   0.0f
    };
    
    // 生成颜色（每个顶点使用相同的颜色）
    float colors[9] = {
        r, g, b,  // 顶点1
        r, g, b,  // 顶点2
        r, g, b   // 顶点3
    };
    
    // 添加到场景
    return add_scene_object(&g_scene, vertices, 3, colors, 3);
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

// 生成资源注册命令（新增，初始化时调用一次）
EMSCRIPTEN_KEEPALIVE
int generate_resource_registration_commands() {
    if (!g_scene_initialized) {
        return -1;
    }
    
    return generate_resource_registration_commands_impl(&g_scene);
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

// 获取场景对象数量
EMSCRIPTEN_KEEPALIVE
int get_scene_object_count() {
    if (!g_scene_initialized || !g_scene.objects) {
        return 0;
    }
    
    return g_scene.object_count;
}

// 获取对象顶点数据指针
EMSCRIPTEN_KEEPALIVE
float* get_object_vertices(int object_id) {
    if (!g_scene_initialized || object_id < 0 || object_id >= g_scene.object_count) {
        return NULL;
    }
    
    return g_scene.objects[object_id].vertices;
}

// 获取对象颜色数据指针
EMSCRIPTEN_KEEPALIVE
float* get_object_colors(int object_id) {
    if (!g_scene_initialized || object_id < 0 || object_id >= g_scene.object_count) {
        return NULL;
    }
    
    return g_scene.objects[object_id].colors;
}

// 获取对象顶点数量
EMSCRIPTEN_KEEPALIVE
int get_object_vertex_count(int object_id) {
    if (!g_scene_initialized || object_id < 0 || object_id >= g_scene.object_count) {
        return 0;
    }
    
    return g_scene.objects[object_id].vertex_count;
}

// 获取对象颜色数量
EMSCRIPTEN_KEEPALIVE
int get_object_color_count(int object_id) {
    if (!g_scene_initialized || object_id < 0 || object_id >= g_scene.object_count) {
        return 0;
    }
    
    return g_scene.objects[object_id].color_count;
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
