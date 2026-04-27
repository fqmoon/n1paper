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
    UT_array stroke_points;
    UT_array strokes;
} StrokeContext;

// TODO 缺少个性化初始参数
StrokeContext *StrokeContext_new();
void StrokeContext_init(StrokeContext *ctx);
void StrokeContext_reset(StrokeContext *ctx);
void StrokeContext_destroy(StrokeContext *ctx);
void StrokeContext_free(StrokeContext *ctx);

void StrokeContext_clear(StrokeContext *ctx);

// TODO 去掉ptr：使名称统一
// TODO const化
uint8_t *StrokeContext_get_all_points_ptr(StrokeContext *ctx);
uint32_t StrokeContext_get_all_points_count(StrokeContext *ctx);

uint8_t *StrokeContext_get_strokes_ptr(StrokeContext *ctx);
uint32_t StrokeContext_get_strokes_count(const StrokeContext *ctx);

uint32_t StrokeContext_create_stroke(StrokeContext *ctx);
// TODO 光Context抽象不够，需要专门添加一个js interface层
//  这样该函数就可以用StrokePoint结构体了，且接口数量明显减少
void StrokeContext_last_stroke_add_point(StrokeContext *ctx, float x, float y, float z, float width, uint32_t color, float pressure, float tilt, float ori, uint64_t time);

Stroke *StrokeContext_get_stroke(const StrokeContext *ctx, uint32_t stroke_id);
// TODO 返回值中告诉错误：下面这些方法会静默错误，没有一个明确的错误标识
uint32_t StrokeContext_get_stroke_point_idx(const StrokeContext *ctx, uint32_t stroke_id);
uint32_t StrokeContext_get_stroke_point_count(const StrokeContext *ctx, uint32_t stroke_id);
const vec2 *StrokeContext_get_stroke_aabb(const StrokeContext *ctx, uint32_t stroke_id);

StrokePoint *StrokeContext_get_point(const StrokeContext *ctx, uint32_t point_idx);

void StrokeContext_concat(StrokeContext *dst, const StrokeContext *src);