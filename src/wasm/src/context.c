#include "context.h"
#include "stroke.h"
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

    Scene_init(&ctx->scene, DEFAULT_MAX_SCENE_OBJECTS);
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

    Scene_clean(&ctx->scene);
    CommandBuffer_clean(&ctx->cmd_buf);
}

void Context_free(Context *ctx)
{
    if (!ctx)
        return;

    Context_clean(ctx);
    free(ctx);
}

uint32_t Context_create_stroke(Context *ctx)
{
    if (!ctx)
        return -1;
    return Scene_create_stroke(&ctx->scene);
}

void Context_add_stroke_point(Context *ctx, uint32_t stroke_id, float x, float y, float z, float width, uint32_t color, float pressure, float tilt, float ori, uint64_t time)
{
    if (!ctx)
        return;

    Stroke *stroke = Scene_get_stroke(&ctx->scene, stroke_id);
    if (stroke)
    {
        Stroke_add_point(stroke, x, y, z, width, color, pressure, tilt, ori, time);
    }
}

int Context_generate_render_commands(Context *ctx)
{
    if (!ctx)
        return -1;
    return Scene_generate_render_commands(&ctx->scene, &ctx->cmd_buf);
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
    Stroke *stroke = Scene_get_stroke(&ctx->scene, stroke_id);
    if (stroke)
        return (uint8_t *)stroke->points;
    return NULL;
}

uint32_t Context_get_stroke_point_count(Context *ctx, uint32_t stroke_id)
{
    if (!ctx)
        return 0;
    Stroke *stroke = Scene_get_stroke(&ctx->scene, stroke_id);
    return stroke ? stroke->point_count : 0;
}