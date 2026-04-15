#pragma once
#include "scene.h"
#include "command.h"

typedef struct Context
{
    Scene scene;
    CommandBuffer cmd_buf;
} Context;

Context *Context_new();
void Context_init(Context *ctx);