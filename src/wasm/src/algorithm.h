// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

#pragma once
#include <stdbool.h>
#include <stdint.h>

typedef struct StrokeContext StrokeContext;
typedef struct Stroke Stroke;

float point_to_segment_dist_sq(float px, float py, float x1, float y1, float x2, float y2);
bool check_stroke_segment_collision(const StrokeContext *ctx, const Stroke *stroke, uint32_t current_pos, float x1, float y1, float x2, float y2, float radius);
