#ifndef RENDERER_CORE_H
#define RENDERER_CORE_H

#include <stdint.h>
#include <stdbool.h>

// 命令大类（高8位）
#define CMD_CATEGORY_RENDER     0x00
#define CMD_CATEGORY_BUSINESS   0x01

// 构建完整命令类型: (category << 24) | id
#define MAKE_CMD_TYPE(category, id) (((uint32_t)(category) << 24) | ((id) & 0xFFFFFF))
#define GET_CMD_CATEGORY(type) (((type) >> 24) & 0xFF)
#define GET_CMD_ID(type) ((type) & 0xFFFFFF)

// 渲染命令编号（低24位）
typedef enum {
    RENDER_CMD_SET_PIPELINE = 1,
    RENDER_CMD_CLEAR = 7,
    RENDER_CMD_PRESENT = 8,
    RENDER_CMD_REGISTER_RESOURCE = 9,   // 新增：注册资源
    RENDER_CMD_UPDATE_RESOURCE = 10,    // 新增：更新资源
    RENDER_CMD_DRAW_OBJECT = 11,        // 新增：绘制对象
    RENDER_CMD_DRAW_INSTANCED = 12      // 新增：实例化渲染
} RenderCommandId;

// 资源类型
typedef enum {
    RESOURCE_TYPE_VERTEX = 1,          // 顶点数据
    RESOURCE_TYPE_VERTEX_COLOR = 2,    // 颜色数据
    RESOURCE_TYPE_INDEX = 3,           // 索引数据
    RESOURCE_TYPE_UNIFORM = 4,         // Uniform数据
    RESOURCE_TYPE_INSTANCE = 5         // 实例数据（用于实例化渲染）
} ResourceType;

// 业务命令编号（低24位）
typedef enum {
    BUSINESS_CMD_INIT_SCENE = 1,
    BUSINESS_CMD_LOAD_RESOURCE = 2,
    BUSINESS_CMD_UPDATE_STATE = 3
    // ... 后续扩展
} BusinessCommandId;

// 基础命令头
typedef struct {
    uint32_t type;          // 命令类型（高8位: 大类, 低24位: 编号）
    uint32_t size;          // 命令数据大小
    uint32_t offset;        // 在命令缓冲区中的偏移
} CommandHeader;

// 设置管线命令
typedef struct {
    CommandHeader header;
    uint32_t pipeline_id;   // 管线ID
    uint32_t bind_group_id; // 绑定组ID
} SetPipelineCommand;

// 设置顶点缓冲区命令
typedef struct {
    CommandHeader header;
    uint32_t slot;          // 缓冲区槽位
    uint32_t buffer_id;     // 缓冲区ID
    uint32_t _padding;      // 填充以确保8字节对齐
    uint64_t offset;        // 偏移
    uint64_t size;          // 大小
} SetVertexBufferCommand;

// 绘制命令
typedef struct {
    CommandHeader header;
    uint32_t vertex_count;  // 顶点数量
    uint32_t instance_count;// 实例数量
    uint32_t first_vertex;  // 起始顶点
    uint32_t first_instance;// 起始实例
} DrawCommand;

// 清除命令
typedef struct {
    CommandHeader header;
    float clear_color[4];   // RGBA清除颜色
    float clear_depth;      // 深度清除值
    uint32_t clear_flags;   // 清除标志
} ClearCommand;

// 注册资源命令（新增）
typedef struct {
    CommandHeader header;
    uint32_t resource_type;   // ResourceType
    uint32_t resource_id;     // 逻辑资源ID（由WASM分配）
    uint32_t data_ptr;        // WASM内存地址
    uint32_t data_size;       // 数据大小（字节）
} RegisterResourceCommand;

// 更新资源命令（新增）
typedef struct {
    CommandHeader header;
    uint32_t resource_id;
    uint32_t data_ptr;
    uint32_t data_size;
    uint32_t version;         // 版本号，用于调试
} UpdateResourceCommand;

// 绘制对象命令（新增，替代SET_VERTEX_BUFFER + DRAW）
typedef struct {
    CommandHeader header;
    uint32_t vertex_resource_id;    // 顶点资源ID
    uint32_t color_resource_id;     // 颜色资源ID（0表示无）
    float transform[16];            // 4x4模型矩阵（行优先）
    uint32_t render_flags;          // 渲染标志（预留）
} DrawObjectCommand;

// 实例化绘制命令（新增，用于笔迹渲染）
typedef struct {
    CommandHeader header;
    uint32_t vertex_resource_id;    // 顶点资源（共享的QUAD）
    uint32_t instance_resource_id;  // 实例资源（笔迹点数据）
    uint32_t instance_count;        // 实例数量
    uint32_t _padding;              // 填充对齐
} DrawInstancedCommand;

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

// 笔迹点结构
typedef struct {
    float x, y, z;          // 位置
    float width;            // 宽度
    float pressure;         // 压力（影响透明度）
    float padding;          // 填充对齐
} StrokePoint;

// 笔迹结构
typedef struct {
    StrokePoint* points;    // 点数组
    uint32_t point_count;   // 点的数量
    uint32_t point_capacity; // 容量
    float color[4];         // 颜色 RGBA
} Stroke;

// 场景管理器
typedef struct {
    SceneObject* objects;     // 场景对象数组
    uint32_t object_count;    // 对象数量
    uint32_t max_objects;     // 最大对象数量
    // TODO stroke is not object?
    Stroke* strokes;          // 笔迹数组（新增）
    uint32_t stroke_count;    // 笔迹数量
    uint32_t max_strokes;     // 最大笔迹数量
    CommandBuffer* cmd_buffer; // 命令缓冲区
} Scene;

// 初始化命令缓冲区
void init_command_buffer(CommandBuffer* cmd_buffer, uint32_t initial_size);

// 重置命令缓冲区
void reset_command_buffer(CommandBuffer* cmd_buffer);

// 添加命令到缓冲区
void* add_command(CommandBuffer* cmd_buffer, RenderCommandId type, uint32_t size);

// 初始化场景
void init_scene(Scene* scene, uint32_t max_objects, uint32_t cmd_buffer_size);

// 添加对象到场景
uint32_t add_scene_object(Scene* scene, float* vertices, uint32_t vertex_count, float* colors, uint32_t color_count);

// 生成渲染命令
void generate_scene_render_commands_impl(Scene* scene);

// 生成资源注册命令（新增，初始化时调用一次）
int generate_resource_registration_commands_impl(Scene* scene);

// 获取命令缓冲区数据
uint8_t* get_command_buffer_data(CommandBuffer* cmd_buffer);

// 获取命令数量
uint32_t get_command_count(CommandBuffer* cmd_buffer);

// 清理场景
void cleanup_scene(Scene* scene);

// 清理命令缓冲区
void cleanup_command_buffer(CommandBuffer* cmd_buffer);

#endif // RENDERER_CORE_H
