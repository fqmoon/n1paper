#include <emscripten/emscripten.h>
#include <stdlib.h>
#include <string.h>
#include <stdio.h>
#include <assert.h>
#include "command.h"

void init_command_buffer(CommandBuffer *cmd_buffer, uint32_t initial_size);

EMSCRIPTEN_KEEPALIVE
CommandBuffer *CommandBuffer_new(uint32_t initial_size)
{
    CommandBuffer *self = malloc(sizeof(CommandBuffer));
    if (!self)
        // TODO 替换成函数
        fprintf(stderr, "NO enough memory!");

    init_command_buffer(self, initial_size);
    return self;
}

// TODO 后面改名为{类型名}_{方法名}，类型名用大写开头的驼峰，而方法名用小写的SNAKE
// 初始化命令缓冲区
void init_command_buffer(CommandBuffer *cmd_buffer, uint32_t initial_size)
{
    cmd_buffer->data = (uint8_t *)malloc(initial_size);
    cmd_buffer->size = initial_size;
    cmd_buffer->used = 0;
    cmd_buffer->command_count = 0;

    if (cmd_buffer->data)
    {
        memset(cmd_buffer->data, 0, initial_size);
    }
}

void reset_command_buffer(CommandBuffer *cmd_buffer)
{
    cmd_buffer->used = 0;
    cmd_buffer->command_count = 0;
    if (cmd_buffer->data)
    {
        memset(cmd_buffer->data, 0, cmd_buffer->size);
    }
}

// 添加命令到缓冲区（自动对齐到8字节边界）
void *add_command(CommandBuffer *cmd_buffer, RenderCommandId type, uint32_t size)
{
    // 计算对齐偏移（8字节对齐）
    uint32_t aligned_used = (cmd_buffer->used + 7) & ~7;

    // 计算总大小（包含命令头）
    uint32_t total_size = sizeof(CommandHeader) + size;

    // 检查是否有足够空间（使用对齐后的大小）
    if (aligned_used + total_size > cmd_buffer->size)
    {
        // 扩展缓冲区
        uint32_t new_size = cmd_buffer->size * 2;
        while (aligned_used + total_size > new_size)
        {
            new_size *= 2;
        }

        uint8_t *new_data = (uint8_t *)realloc(cmd_buffer->data, new_size);
        if (!new_data)
        {
            return NULL;
        }

        cmd_buffer->data = new_data;
        cmd_buffer->size = new_size;
    }

    // 设置使用位置为对齐后的位置
    cmd_buffer->used = aligned_used;

    // 获取当前位置
    void *cmd_data = cmd_buffer->data + cmd_buffer->used;

    // 设置命令头
    CommandHeader *header = (CommandHeader *)cmd_data;
    header->type = MAKE_CMD_TYPE(CMD_CATEGORY_RENDER, type);
    header->size = total_size; // 包含填充的命令总大小
    header->offset = cmd_buffer->used;

    // 更新已使用大小（跳过命令头+数据）
    cmd_buffer->used += total_size;
    cmd_buffer->command_count++;

    return cmd_data;
}

// 获取命令缓冲区数据
uint8_t *get_command_buffer_data(const CommandBuffer *cmd_buffer)
{
    return cmd_buffer->data;
}

// 获取命令数量
uint32_t get_command_count(const CommandBuffer *cmd_buffer)
{
    return cmd_buffer->command_count;
}

// 清理命令缓冲区
void cleanup_command_buffer(CommandBuffer *cmd_buffer)
{
    if (cmd_buffer->data)
    {
        free(cmd_buffer->data);
        cmd_buffer->data = NULL;
    }
    cmd_buffer->size = 0;
    cmd_buffer->used = 0;
    cmd_buffer->command_count = 0;
}

// 获取渲染命令缓冲区
EMSCRIPTEN_KEEPALIVE
const uint8_t *get_render_commands(const CommandBuffer *cmd_buffer)
{
    if (!cmd_buffer)
    {
        return NULL;
    }

    return get_command_buffer_data(cmd_buffer);
}

// 获取渲染命令数量
EMSCRIPTEN_KEEPALIVE
int get_render_command_count(const CommandBuffer *cmd_buffer)
{
    if (!cmd_buffer)
    {
        return 0;
    }

    return get_command_count(cmd_buffer);
}

// 获取命令缓冲区大小
EMSCRIPTEN_KEEPALIVE
int get_render_commands_size(const CommandBuffer *cmd_buffer)
{
    if (!cmd_buffer)
    {
        return 0;
    }

    return cmd_buffer->used;
}
