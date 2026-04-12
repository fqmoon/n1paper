#include "renderer_core.h"
#include <stdlib.h>
#include <string.h>
#include <stdio.h>
#include <assert.h>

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

// 添加命令到缓冲区（自动对齐到8字节边界）
void* add_command(CommandBuffer* cmd_buffer, RenderCommandId type, uint32_t size) {
    // 计算对齐偏移（8字节对齐）
    uint32_t aligned_used = (cmd_buffer->used + 7) & ~7;
    
    // 计算总大小（包含命令头）
    uint32_t total_size = sizeof(CommandHeader) + size;
    
    // 检查是否有足够空间（使用对齐后的大小）
    if (aligned_used + total_size > cmd_buffer->size) {
        // 扩展缓冲区
        uint32_t new_size = cmd_buffer->size * 2;
        while (aligned_used + total_size > new_size) {
            new_size *= 2;
        }
        
        uint8_t* new_data = (uint8_t*)realloc(cmd_buffer->data, new_size);
        if (!new_data) {
            return NULL;
        }
        
        cmd_buffer->data = new_data;
        cmd_buffer->size = new_size;
    }
    
    // 设置使用位置为对齐后的位置
    cmd_buffer->used = aligned_used;
    
    // 获取当前位置
    void* cmd_data = cmd_buffer->data + cmd_buffer->used;
    
    // 设置命令头
    CommandHeader* header = (CommandHeader*)cmd_data;
    header->type = MAKE_CMD_TYPE(CMD_CATEGORY_RENDER, type);
    header->size = total_size;  // 包含填充的命令总大小
    header->offset = cmd_buffer->used;
    
    // 更新已使用大小（跳过命令头+数据）
    cmd_buffer->used += total_size;
    cmd_buffer->command_count++;
    
    return cmd_data;
}

// 初始化场景
void init_scene(Scene* scene, uint32_t max_objects, uint32_t cmd_buffer_size) {
    // 初始化笔迹数组（新增）
    scene->strokes = (Stroke*)malloc(max_objects * sizeof(Stroke));  // 复用 max_objects
    scene->stroke_count = 0;
    scene->max_strokes = max_objects;
    
    // 初始化命令缓冲区
    scene->cmd_buffer = (CommandBuffer*)malloc(sizeof(CommandBuffer));
    init_command_buffer(scene->cmd_buffer, cmd_buffer_size);
    
    // 初始化所有笔迹（新增）
    for (uint32_t i = 0; i < max_objects; i++) {
        scene->strokes[i].points = NULL;
        scene->strokes[i].point_count = 0;
        scene->strokes[i].point_capacity = 0;
        scene->strokes[i].color[0] = scene->strokes[i].color[1] = 
        scene->strokes[i].color[2] = scene->strokes[i].color[3] = 1.0f;
    }
}

// 生成清除命令
static void add_clear_command(CommandBuffer* cmd_buffer) {
    ClearCommand* cmd = (ClearCommand*)add_command(cmd_buffer, RENDER_CMD_CLEAR, sizeof(ClearCommand));
    if (cmd) {
        cmd->clear_color[0] = 0.1f; // 深灰色背景
        cmd->clear_color[1] = 0.1f;
        cmd->clear_color[2] = 0.1f;
        cmd->clear_color[3] = 1.0f;
        cmd->clear_depth = 1.0f;
        cmd->clear_flags = 0x1; // 清除颜色
    }
}

// 生成设置管线命令
static void add_set_pipeline_command(CommandBuffer* cmd_buffer, uint32_t pipeline_id) {
    SetPipelineCommand* cmd = (SetPipelineCommand*)add_command(cmd_buffer, RENDER_CMD_SET_PIPELINE, sizeof(SetPipelineCommand));
    if (cmd) {
        cmd->pipeline_id = pipeline_id;
        cmd->bind_group_id = 0; // 暂时不使用绑定组
    }
}

// 生成绘制对象命令（新增）
static void add_draw_object_command(CommandBuffer* cmd_buffer,
                                    uint32_t vertex_id,
                                    uint32_t color_id) {
    DrawObjectCommand* cmd = (DrawObjectCommand*)add_command(
        cmd_buffer, RENDER_CMD_DRAW_OBJECT, sizeof(DrawObjectCommand));
    if (cmd) {
        cmd->vertex_resource_id = vertex_id;
        cmd->color_resource_id = color_id;
        cmd->render_flags = 0;
        // 简化处理：使用单位矩阵
        memset(cmd->transform, 0, sizeof(float) * 16);
        cmd->transform[0] = cmd->transform[5] = cmd->transform[10] = cmd->transform[15] = 1.0f;
    }
}

// 生成渲染命令（使用新的 DRAW_OBJECT 命令）
void generate_scene_render_commands_impl(Scene* scene) {
    // 重置命令缓冲区
    reset_command_buffer(scene->cmd_buffer);
    
    // 添加清除命令
    add_clear_command(scene->cmd_buffer);
    
    // 临时用一下，管线设置到1号上
    add_set_pipeline_command(scene->cmd_buffer, 1);
    // 2. 渲染笔迹
    if (scene->stroke_count > 0) {
        printf("生成笔迹渲染命令: 笔迹数量=%d\n", scene->stroke_count);
        
        // 为每个笔迹生成实例化渲染命令
        for (uint32_t i = 0; i < scene->stroke_count; i++) {
            Stroke* stroke = &scene->strokes[i];
            // TODO 判定条件fix
            assert(stroke->points);
            if (stroke->points) {
		        // TODO 现在不是instance命令逻辑了，不过也可以临时用用…
                // 使用 DRAW_INSTANCED 命令
                DrawInstancedCommand* cmd = (DrawInstancedCommand*)add_command(
                    scene->cmd_buffer, RENDER_CMD_DRAW_INSTANCED, sizeof(DrawInstancedCommand));
                if (cmd) {
                    // 其实只要一个object id就行
                    cmd->vertex_resource_id = i;  // 使用共享的QUAD顶点
                    cmd->instance_resource_id = 0;
                    cmd->instance_count = 0;
                    cmd->_padding = 0;
                }
                printf("    - DRAW_STROKE: object_id=%d\n", i);
            }
        }
    }
    
    printf("命令生成完成，共 %d 个命令\n", scene->cmd_buffer->command_count);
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
    // 清理笔迹（新增）
    if (scene->strokes) {
        for (uint32_t i = 0; i < scene->max_strokes; i++) {
            if (scene->strokes[i].points) {
                free(scene->strokes[i].points);
            }
        }
        free(scene->strokes);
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
