#ifndef RENDERER_CORE_H
#define RENDERER_CORE_H

#include <stdint.h>
#include <stdbool.h>

// 渲染命令类型
typedef enum {
    CMD_SET_PIPELINE = 1,
    CMD_SET_VERTEX_BUFFER = 2,
    CMD_SET_INDEX_BUFFER = 3,
    CMD_DRAW = 4,
    CMD_DRAW_INDEXED = 5,
    CMD_SET_UNIFORM = 6,
    CMD_CLEAR = 7,
    CMD_PRESENT = 8
} RenderCommandType;

// 基础渲染命令
typedef struct {
    uint32_t type;          // RenderCommandType
    uint32_t size;          // 命令数据大小
    uint32_t offset;        // 在命令缓冲区中的偏移
} RenderCommandHeader;

// 设置管线命令
typedef struct {
    RenderCommandHeader header;
    uint32_t pipeline_id;   // 管线ID
    uint32_t bind_group_id; // 绑定组ID
} SetPipelineCommand;
// TODO 只有绘制命令完成了，别的命令没有

// 设置顶点缓冲区命令
typedef struct {
    RenderCommandHeader header;
    uint32_t slot;          // 缓冲区槽位
    uint32_t buffer_id;     // 缓冲区ID
    uint64_t offset;        // 偏移
    uint64_t size;          // 大小
} SetVertexBufferCommand;

// 绘制命令
typedef struct {
    RenderCommandHeader header;
    uint32_t vertex_count;  // 顶点数量
    uint32_t instance_count;// 实例数量
    uint32_t first_vertex;  // 起始顶点
    uint32_t first_instance;// 起始实例
} DrawCommand;

// 清除命令
typedef struct {
    RenderCommandHeader header;
    float clear_color[4];   // RGBA清除颜色
    float clear_depth;      // 深度清除值
    uint32_t clear_flags;   // 清除标志
} ClearCommand;

// 命令缓冲区
typedef struct {
    uint8_t* data;          // 命令数据缓冲区
    uint32_t size;          // 缓冲区总大小
    uint32_t used;          // 已使用大小
    uint32_t command_count; // 命令数量
} CommandBuffer;

// 场景对象
typedef struct {
    float* vertices;        // 顶点数据
    uint32_t vertex_count;  // 顶点数量
    float* colors;          // 颜色数据
    uint32_t color_count;   // 颜色数量
    uint32_t object_id;     // 对象ID
} SceneObject;

// 场景管理器
typedef struct {
    SceneObject* objects;   // 场景对象数组
    uint32_t object_count;  // 对象数量
    uint32_t max_objects;   // 最大对象数量
    CommandBuffer* cmd_buffer; // 命令缓冲区
} Scene;

// 初始化命令缓冲区
void init_command_buffer(CommandBuffer* cmd_buffer, uint32_t initial_size);

// 重置命令缓冲区
void reset_command_buffer(CommandBuffer* cmd_buffer);

// 添加命令到缓冲区
void* add_command(CommandBuffer* cmd_buffer, RenderCommandType type, uint32_t size);

// 初始化场景
void init_scene(Scene* scene, uint32_t max_objects, uint32_t cmd_buffer_size);

// 添加对象到场景
uint32_t add_scene_object(Scene* scene, float* vertices, uint32_t vertex_count, float* colors, uint32_t color_count);

// 生成渲染命令
void generate_render_commands(Scene* scene);

// 获取命令缓冲区数据
uint8_t* get_command_buffer_data(CommandBuffer* cmd_buffer);

// 获取命令数量
uint32_t get_command_count(CommandBuffer* cmd_buffer);

// 清理场景
void cleanup_scene(Scene* scene);

// 清理命令缓冲区
void cleanup_command_buffer(CommandBuffer* cmd_buffer);

#endif // RENDERER_CORE_H
