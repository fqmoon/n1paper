#pragma once
#include "uthash/utarray.h"
#include <stdint.h>

typedef struct Stroke Stroke;

typedef struct Context
{
    UT_array stroke_points;
    UT_array strokes;
} Context;

Context *Context_new();
void Context_init(Context *ctx);
void Context_reset(Context *ctx);
void Context_destroy(Context *ctx);
void Context_free(Context *ctx);

uint8_t *Context_get_all_points_ptr(Context *ctx);
uint32_t Context_get_all_points_count(Context *ctx);

uint8_t *Context_get_strokes_ptr(Context *ctx);
uint32_t Context_get_strokes_count(Context *ctx);

Stroke *Context_get_stroke(Context *ctx, uint32_t stroke_id);

uint32_t Context_create_stroke(Context *ctx);
void Context_add_stroke_point(Context *ctx, uint32_t stroke_id, float x, float y, float z, float width, uint32_t color, float pressure, float tilt, float ori, uint64_t time);
