#pragma once
#include "command.h"
#include "uthash/utarray.h"

typedef struct Stroke Stroke;

typedef struct Context
{
    UT_array stroke_points;
    UT_array strokes;
    CommandBuffer cmd_buf;
} Context;

Context *Context_new();
void Context_init(Context *ctx);
void Context_reset(Context *ctx);
void Context_destroy(Context *ctx);
void Context_free(Context *ctx);

uint8_t *Context_get_all_points_ptr(Context *ctx);
uint32_t Context_get_all_points_count(Context *ctx);

Stroke *Context_get_stroke(Context *ctx, uint32_t stroke_id);

uint32_t Context_create_stroke(Context *ctx);
void Context_add_stroke_point(Context *ctx, uint32_t stroke_id, float x, float y, float z, float width, uint32_t color, float pressure, float tilt, float ori, uint64_t time);

// TODO WASM是纯数据模块，与图形无关，不应该有这种接口
//  或者说要改个名字
int Context_generate_render_commands(Context *ctx);
uint8_t *Context_get_command_buffer_data(const Context *ctx);
int Context_get_command_buffer_size(const Context *ctx);
int Context_get_command_count(const Context *ctx);