// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

#pragma once
#include "timeline.h"
#include "spatial_index.h"
#include "uthash/utarray.h"
#include "cglm/cglm.h"
#include <stdint.h>

typedef struct Stroke Stroke;
typedef struct StrokePoint StrokePoint;

typedef struct StrokeContext
{
    UT_array points;
    UT_array strokes;
    vec2 aabb[2];
    Timeline timeline;
    SpatialIndex spatial_index;
} StrokeContext;

// TODO 缺少个性化初始参数
StrokeContext *StrokeContext_new();
void StrokeContext_delete(StrokeContext *ctx);
void StrokeContext_init(StrokeContext *ctx);
void StrokeContext_deinit(StrokeContext *ctx);
void StrokeContext_clear(StrokeContext *ctx);
void StrokeContext_concat(StrokeContext *dst, const StrokeContext *src);

StrokePoint *StrokeContext_get_points(const StrokeContext *ctx);
uint32_t StrokeContext_get_point_count(const StrokeContext *ctx);
StrokePoint *StrokeContext_get_point_at(const StrokeContext *ctx, uint32_t point_idx);

Stroke *StrokeContext_get_strokes(const StrokeContext *ctx);
uint32_t StrokeContext_get_stroke_count(const StrokeContext *ctx);
Stroke *StrokeContext_get_stroke_at(const StrokeContext *ctx, uint32_t stroke_id);
const vec2 *StrokeContext_get_stroke_aabb(const StrokeContext *ctx, uint32_t stroke_id);

const vec2 *StrokeContext_get_aabb(const StrokeContext *ctx);

uint32_t StrokeContext_create_stroke(StrokeContext *ctx);
void StrokeContext_set_stroke_always_visible(StrokeContext *ctx, uint32_t stroke_id);
// TODO 简化参数
void StrokeContext_last_stroke_add_point(
    StrokeContext *ctx, float x, float y, float reference_radius, uint32_t color,
    float pressure, float tilt, float ori, uint64_t timestamp_us, float viewport_speed);

bool StrokeContext_erase_mark(StrokeContext *ctx, float x1, float y1, float x2, float y2, float radius);
bool StrokeContext_erase_flush(StrokeContext *ctx);
void StrokeContext_recompute_aabb(StrokeContext *ctx);
void StrokeContext_clean_stale_range(StrokeContext *ctx, uint32_t old_c, uint32_t old_max);

uint32_t StrokeContext_timeline_get_visible_pos(const StrokeContext *ctx);
uint32_t StrokeContext_timeline_get_pos(const StrokeContext *ctx);
uint32_t StrokeContext_timeline_get_end(const StrokeContext *ctx);
void StrokeContext_timeline_undo(StrokeContext *ctx);
void StrokeContext_timeline_redo(StrokeContext *ctx);
bool StrokeContext_timeline_can_undo(const StrokeContext *ctx);
bool StrokeContext_timeline_can_redo(const StrokeContext *ctx);
