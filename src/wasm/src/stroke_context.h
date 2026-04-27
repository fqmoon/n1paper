#pragma once
#include "uthash/utarray.h"
#include "cglm/cglm.h"
#include <stdint.h>

typedef struct Stroke Stroke;
typedef struct StrokePoint StrokePoint;

// 是否需要改名StrokesContext什么的
//  即把上下文拆细一些，方便后期拓展
typedef struct StrokeContext
{
    UT_array points;
    UT_array strokes;
} StrokeContext;

// TODO 缺少个性化初始参数
StrokeContext *StrokeContext_new();
void StrokeContext_delete(StrokeContext *ctx);
void StrokeContext_init(StrokeContext *ctx);
void StrokeContext_deinit(StrokeContext *ctx);
void StrokeContext_clear(StrokeContext *ctx);
void StrokeContext_concat(StrokeContext *dst, const StrokeContext *src);

// TODO 去掉ptr：使名称统一
// TODO const化
StrokePoint *StrokeContext_get_points(StrokeContext *ctx);
uint32_t StrokeContext_get_point_count(StrokeContext *ctx);
StrokePoint *StrokeContext_get_point_at(const StrokeContext *ctx, uint32_t point_idx);

Stroke *StrokeContext_get_strokes(StrokeContext *ctx);
uint32_t StrokeContext_get_stroke_count(const StrokeContext *ctx);
Stroke *StrokeContext_get_stroke_at(const StrokeContext *ctx, uint32_t stroke_id);
const vec2 *StrokeContext_get_stroke_aabb(const StrokeContext *ctx, uint32_t stroke_id);

uint32_t StrokeContext_create_stroke(StrokeContext *ctx);
// TODO 简化参数
void StrokeContext_last_stroke_add_point(
    StrokeContext *ctx, float x, float y, float z, float width, uint32_t color,
    float pressure, float tilt, float ori, uint64_t time);
