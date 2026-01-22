#include "renderer_core.h"
#include <stdlib.h>
#include <string.h>
#include <stdio.h>

// 初始化命令缓冲区
void init_command_buffer(CommandBuffer* cmd_buffer, uint32_t initial_size) {
    cmd_buffer->data = (uint8_t*)malloc(initial_size);
    cmd_buffer->size = initial_size;
    cmd_buffer->used = 0;
    cmd_buffer->command_count = 0;
    
    if (cmd_buffer->data) {
        memset(cmd_buffer->data, 0, initial_size);
    }
}

// 重置命令缓冲区
void reset_command_buffer(CommandBuffer* cmd_buffer) {
    cmd_buffer->used = 0;
    cmd_buffer->command_count = 0;
    if (cmd_buffer->data) {
        memset(cmd_buffer->data, 0, cmd_buffer->size);
    }
}

// 添加命令到缓冲区
void* add_command(CommandBuffer* cmd_buffer, RenderCommandType type, uint32_t size) {
    // 检查是否有足够空间
    if (cmd_buffer->used + size > cmd_buffer->size) {
        // 扩展缓冲区
        uint32_t new_size = cmd_buffer->size * 2;
        while (cmd_buffer->used + size > new_size) {
            new_size *= 2;
        }
        
        uint8_t* new_data = (uint8_t*)realloc(cmd_buffer->data, new_size);
        if (!new_data) {
            return NULL;
        }
        
        cmd_buffer->data = new_data;
        cmd_buffer->size = new_size;
    }
    
    // 获取当前位置
    void* cmd_data = cmd_buffer->data + cmd_buffer->used;
    
    // 设置命令头
    RenderCommandHeader* header = (RenderCommandHeader*)cmd_data;
    header->type = type;
    header->size = size;
    header->offset = cmd_buffer->used;
    
    // 更新已使用大小
    cmd_buffer->used += size;
    cmd_buffer->command_count++;
    
    return cmd_data;
}

// 初始化场景
void init_scene(Scene* scene, uint32_t max_objects, uint32_t cmd_buffer_size) {
    scene->objects = (SceneObject*)malloc(max_objects * sizeof(SceneObject));
    scene->object_count = 0;
    scene->max_objects = max_objects;
    
    // 初始化命令缓冲区
    scene->cmd_buffer = (CommandBuffer*)malloc(sizeof(CommandBuffer));
    init_command_buffer(scene->cmd_buffer, cmd_buffer_size);
    
    // 初始化所有对象
    for (uint32_t i = 0; i < max_objects; i++) {
        scene->objects[i].vertices = NULL;
        scene->objects[i].vertex_count = 0;
        scene->objects[i].colors = NULL;
        scene->objects[i].color_count = 0;
        scene->objects[i].object_id = i;
    }
}

// 添加对象到场景
uint32_t add_scene_object(Scene* scene, float* vertices, uint32_t vertex_count, float* colors, uint32_t color_count) {
    if (scene->object_count >= scene->max_objects) {
        return UINT32_MAX; // 场景已满
    }
    
    uint32_t object_id = scene->object_count;
    SceneObject* obj = &scene->objects[object_id];
    
    // 复制顶点数据
    if (vertices && vertex_count > 0) {
        obj->vertices = (float*)malloc(vertex_count * 3 * sizeof(float)); // 每个顶点3个坐标
        memcpy(obj->vertices, vertices, vertex_count * 3 * sizeof(float));
        obj->vertex_count = vertex_count;
    }
    
    // 复制颜色数据
    if (colors && color_count > 0) {
        obj->colors = (float*)malloc(color_count * 3 * sizeof(float)); // 每个颜色3个分量
        memcpy(obj->colors, colors, color_count * 3 * sizeof(float));
        obj->color_count = color_count;
    }
    
    obj->object_id = object_id;
    scene->object_count++;
    
    return object_id;
}

// 生成清除命令
static void add_clear_command(CommandBuffer* cmd_buffer) {
    ClearCommand* cmd = (ClearCommand*)add_command(cmd_buffer, CMD_CLEAR, sizeof(ClearCommand));
    if (cmd) {
        cmd->clear_color[0] = 0.1f; // 深灰色背景
        cmd->clear_color[1] = 0.1f;
        cmd->clear_color[2] = 0.1f;
        cmd->clear_color[3] = 1.0f;
        cmd->clear_depth = 1.0f;
        cmd->clear_flags = 0x1; // 清除颜色
    }
}

// 生成绘制命令
static void add_draw_command(CommandBuffer* cmd_buffer, uint32_t vertex_count) {
    DrawCommand* cmd = (DrawCommand*)add_command(cmd_buffer, CMD_DRAW, sizeof(DrawCommand));
    if (cmd) {
        cmd->vertex_count = vertex_count;
        cmd->instance_count = 1;
        cmd->first_vertex = 0;
        cmd->first_instance = 0;
    }
}

// 生成渲染命令
void generate_render_commands(Scene* scene) {
    // 重置命令缓冲区
    reset_command_buffer(scene->cmd_buffer);
    
    // 添加清除命令
    add_clear_command(scene->cmd_buffer);
    
    // 为每个对象生成绘制命令
    for (uint32_t i = 0; i < scene->object_count; i++) {
        SceneObject* obj = &scene->objects[i];
        if (obj->vertices && obj->vertex_count > 0) {
            // 生成绘制命令
            add_draw_command(scene->cmd_buffer, obj->vertex_count);
        }
    }
}

// 获取命令缓冲区数据
uint8_t* get_command_buffer_data(CommandBuffer* cmd_buffer) {
    return cmd_buffer->data;
}

// 获取命令数量
uint32_t get_command_count(CommandBuffer* cmd_buffer) {
    return cmd_buffer->command_count;
}

// 清理场景
void cleanup_scene(Scene* scene) {
    if (scene->objects) {
        for (uint32_t i = 0; i < scene->max_objects; i++) {
            if (scene->objects[i].vertices) {
                free(scene->objects[i].vertices);
            }
            if (scene->objects[i].colors) {
                free(scene->objects[i].colors);
            }
        }
        free(scene->objects);
    }
    
    if (scene->cmd_buffer) {
        cleanup_command_buffer(scene->cmd_buffer);
        free(scene->cmd_buffer);
    }
}

// 清理命令缓冲区
void cleanup_command_buffer(CommandBuffer* cmd_buffer) {
    if (cmd_buffer->data) {
        free(cmd_buffer->data);
        cmd_buffer->data = NULL;
    }
    cmd_buffer->size = 0;
    cmd_buffer->used = 0;
    cmd_buffer->command_count = 0;
}