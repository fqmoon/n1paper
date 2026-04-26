#pragma once
#include "uthash/utarray.h"
#include "cglm/cglm.h"
#include <stdint.h>

typedef struct Stroke Stroke;
typedef struct StrokePoint StrokePoint;

// 是否需要改名StrokesContext什么的
//  即把上下文拆细一些，方便后期拓展
typedef struct Context
{
    UT_array stroke_points;
    UT_array strokes;
} Context;

// TODO 缺少个性化初始参数
Context *Context_new();
void Context_init(Context *ctx);
void Context_reset(Context *ctx);
void Context_destroy(Context *ctx);
void Context_free(Context *ctx);

void Context_clear(Context *ctx);

// TODO 去掉ptr：使名称统一
// TODO const化
uint8_t *Context_get_all_points_ptr(Context *ctx);
uint32_t Context_get_all_points_count(Context *ctx);

uint8_t *Context_get_strokes_ptr(Context *ctx);
uint32_t Context_get_strokes_count(const Context *ctx);

uint32_t Context_create_stroke(Context *ctx);
// TODO 光Context抽象不够，需要专门添加一个js interface层
//  这样该函数就可以用StrokePoint结构体了，且接口数量明显减少
void Context_last_stroke_add_point(Context *ctx, float x, float y, float z, float width, uint32_t color, float pressure, float tilt, float ori, uint64_t time);

Stroke *Context_get_stroke(const Context *ctx, uint32_t stroke_id);
// TODO 返回值中告诉错误：下面这些方法会静默错误，没有一个明确的错误标识
uint32_t Context_get_stroke_point_idx(const Context *ctx, uint32_t stroke_id);
uint32_t Context_get_stroke_point_count(const Context *ctx, uint32_t stroke_id);
const vec2 *Context_get_stroke_aabb(const Context *ctx, uint32_t stroke_id);

StrokePoint *Context_get_point(const Context *ctx, uint32_t point_idx);

void Context_concat(Context *dst, const Context *src);