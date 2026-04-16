#pragma once
#include <stdint.h>

// 命令大类（高8位）
#define CMD_CATEGORY_RENDER 0x00
#define CMD_CATEGORY_BUSINESS 0x01

// 构建完整命令类型: (category << 24) | id
#define MAKE_CMD_TYPE(category, id) (((uint32_t)(category) << 24) | ((id) & 0xFFFFFF))
#define GET_CMD_CATEGORY(type) (((type) >> 24) & 0xFF)
#define GET_CMD_ID(type) ((type) & 0xFFFFFF)

// 渲染命令编号（低24位）
typedef enum
{
    RENDER_CMD_DRAW_INSTANCED = 12 // 新增：实例化渲染
} RenderCommandId;

// 业务命令编号（低24位）
typedef enum
{
    BUSINESS_CMD_INIT_SCENE = 1,
    BUSINESS_CMD_LOAD_RESOURCE = 2,
    BUSINESS_CMD_UPDATE_STATE = 3
    // ... 后续扩展
} BusinessCommandId;

// 基础命令头
typedef struct
{
    uint32_t type;   // 命令类型（高8位: 大类, 低24位: 编号）
    uint32_t size;   // 命令数据大小
    uint32_t offset; // 在命令缓冲区中的偏移
} CommandHeader;

// TODO 更名
// 实例化绘制命令（新增，用于笔迹渲染）
typedef struct DrawInstancedCommand
{
    CommandHeader header;
    uint32_t vertex_resource_id;   // 顶点资源（共享的QUAD）
    uint32_t instance_resource_id; // 实例资源（笔迹点数据）
    uint32_t instance_count;       // 实例数量
    uint32_t _padding;             // 填充对齐
} DrawInstancedCommand;

// 命令缓冲区
typedef struct CommandBuffer
{
    uint8_t *data;          // 命令数据缓冲区
    uint32_t size;          // 缓冲区总大小
    uint32_t used;          // 已使用大小
    uint32_t command_count; // 命令数量
} CommandBuffer;

void CommandBuffer_init(CommandBuffer *cmd_buffer, uint32_t initial_size);
void *CommandBuffer_add_command(CommandBuffer *cmd_buffer, RenderCommandId type, uint32_t size);
void CommandBuffer_reset(CommandBuffer *cmd_buffer);
void CommandBuffer_destroy(CommandBuffer *cmd_buffer);
uint8_t *CommandBuffer_get_data(const CommandBuffer *cmd_buffer);
int CommandBuffer_get_commmand_count(const CommandBuffer *cmd_buffer);
int CommandBuffer_get_command_size(const CommandBuffer *cmd_buffer);