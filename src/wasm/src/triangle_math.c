#include <emscripten/emscripten.h>
#include "renderer_core.h"
#include <stdlib.h>
#include <string.h>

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
    
    generate_render_commands(&g_scene);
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