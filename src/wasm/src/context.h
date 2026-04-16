#pragma once
#include "command.h"

typedef struct Stroke Stroke;

typedef struct Context
{
    Stroke *strokes;
    uint32_t stroke_count;
    uint32_t max_strokes;
    CommandBuffer cmd_buf;
} Context;

Context *Context_new();
void Context_init(Context *ctx);
void Context_reset(Context *ctx);
void Context_clean(Context *ctx);
void Context_free(Context *ctx);

Stroke *Context_get_stroke_internal(Context *ctx, uint32_t stroke_id);

uint32_t Context_create_stroke(Context *ctx);
void Context_add_stroke_point(Context *ctx, uint32_t stroke_id, float x, float y, float z, float width, uint32_t color, float pressure, float tilt, float ori, uint64_t time);

int Context_generate_render_commands(Context *ctx);
uint8_t *Context_get_command_buffer_data(const Context *ctx);
int Context_get_command_buffer_size(const Context *ctx);
int Context_get_command_count(const Context *ctx);