#include "context.h"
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
        return NULL;

    Scene_init(&ctx->scene, DEFAULT_MAX_SCENE_OBJECTS);
    CommandBuffer_init(&ctx->cmd_buf, DEFAULT_CMD_BUFFER_SIZE);
}