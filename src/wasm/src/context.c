#include "context.h"
#include "stroke.h"
#include "command.h"
#include <stdio.h>
#include <assert.h>
#include <stdlib.h>

#define DEFAULT_MAX_SCENE_OBJECTS 1024
#define DEFAULT_CMD_BUFFER_SIZE (1024 * 1024) // 1MB 初始命令缓冲区大小

Context *Context_new()
{
    Context *ctx = (Context *)malloc(sizeof(Context));
    if (ctx)
    {
        Context_init(ctx);
    }
    return ctx;
}

void Context_init(Context *ctx)
{
    if (!ctx)
        return;

    ctx->max_strokes = DEFAULT_MAX_SCENE_OBJECTS;
    ctx->strokes = (Stroke *)malloc(ctx->max_strokes * sizeof(Stroke));
    ctx->stroke_count = 0;

    for (uint32_t i = 0; i < ctx->max_strokes; i++)
    {
        ctx->strokes[i].points = NULL;
        ctx->strokes[i].point_count = 0;
        ctx->strokes[i].point_capacity = 0;
    }
    CommandBuffer_init(&ctx->cmd_buf, DEFAULT_CMD_BUFFER_SIZE);
}

void Context_reset(Context *ctx)
{
    // TODO
}

void Context_clean(Context *ctx)
{
    if (!ctx)
        return;

    if (ctx->strokes)
    {
        for (uint32_t i = 0; i < ctx->max_strokes; i++)
        {
            if (ctx->strokes[i].points)
            {
                free(ctx->strokes[i].points);
            }
        }
        free(ctx->strokes);
        ctx->strokes = NULL;
    }
    ctx->stroke_count = 0;
    CommandBuffer_clean(&ctx->cmd_buf);
}

void Context_free(Context *ctx)
{
    if (!ctx)
        return;

    Context_clean(ctx);
    free(ctx);
}

Stroke *Context_get_stroke_internal(Context *ctx, uint32_t stroke_id)
{
    if (!ctx || stroke_id >= ctx->max_strokes)
        return NULL;
    return &ctx->strokes[stroke_id];
}

uint32_t Context_create_stroke(Context *ctx)
{
    if (!ctx)
        return -1;
    const uint32_t stroke_id = ctx->stroke_count;
    if (stroke_id >= ctx->max_strokes)
        return -1; // Context 已满
    Stroke_init(&ctx->strokes[stroke_id]);
    ctx->stroke_count++;
    return stroke_id;
}

void Context_add_stroke_point(Context *ctx, uint32_t stroke_id, float x, float y, float z, float width, uint32_t color, float pressure, float tilt, float ori, uint64_t time)
{
    if (!ctx)
        return;

    Stroke *stroke = Context_get_stroke_internal(ctx, stroke_id);
    if (stroke)
    {
        Stroke_add_point(stroke, x, y, z, width, color, pressure, tilt, ori, time);
    }
}

int Context_generate_render_commands(Context *ctx)
{
    if (!ctx)
        return -1;

    CommandBuffer_reset(&ctx->cmd_buf);

    if (ctx->stroke_count > 0)
    {
        printf("生成笔迹渲染命令: 笔迹数量=%d\n", ctx->stroke_count);

        for (uint32_t i = 0; i < ctx->stroke_count; i++)
        {
            Stroke *stroke = &ctx->strokes[i];
            // TODO 判定条件fix
            // assert(stroke->points); // 假设 stroke->points 在 stroke_count > 0 时总是有效
            if (stroke->points) // 检查笔画是否已初始化并有点
            {
                DrawInstancedCommand *cmd = (DrawInstancedCommand *)CommandBuffer_add_command(
                    &ctx->cmd_buf, RENDER_CMD_DRAW_INSTANCED, sizeof(DrawInstancedCommand));
                if (cmd)
                {
                    cmd->vertex_resource_id = i; // 暂时使用笔画 ID 作为资源 ID
                    cmd->instance_resource_id = 0;
                    cmd->instance_count = 0;
                    cmd->_padding = 0;
                }
            }
        }
    }
    printf("命令生成完成，共 %d 个命令\n", ctx->cmd_buf.command_count);
    return 0;
}

uint8_t *Context_get_command_buffer_data(const Context *ctx)
{
    if (!ctx)
        return NULL;
    return CommandBuffer_get_data(&ctx->cmd_buf);
}

int Context_get_command_buffer_size(const Context *ctx)
{
    if (!ctx)
        return 0;
    return CommandBuffer_get_command_size(&ctx->cmd_buf);
}

int Context_get_command_count(const Context *ctx)
{
    if (!ctx)
        return 0;
    return CommandBuffer_get_commmand_count(&ctx->cmd_buf);
}

uint8_t *Context_get_stroke_points_ptr(Context *ctx, uint32_t stroke_id)
{
    if (!ctx)
        return NULL;
    Stroke *stroke = Context_get_stroke_internal(ctx, stroke_id);
    if (stroke)
        return (uint8_t *)stroke->points;
    return NULL;
}

uint32_t Context_get_stroke_point_count(Context *ctx, uint32_t stroke_id)
{
    if (!ctx)
        return 0;
    Stroke *stroke = Context_get_stroke_internal(ctx, stroke_id);
    return stroke ? stroke->point_count : 0;
}