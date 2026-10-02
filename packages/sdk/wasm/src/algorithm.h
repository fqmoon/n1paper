// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

#pragma once
#include <stdbool.h>
#include <stdint.h>

typedef struct StrokeContext StrokeContext;
typedef struct Stroke Stroke;
typedef struct Timeline Timeline;

float point_to_segment_dist_sq(float px, float py, float x1, float y1, float x2, float y2);
// Visible strokes only, with a conservative Stroke AABB broad phase.
// Single-point strokes retain point-to-eraser-segment behavior. Multi-point
// strokes use the current built-in shader's Exact Uneven Capsule geometry,
// including h <= 1e-6 and containment -> larger endpoint disk (ties -> first).
// The eraser is a fixed-radius movement capsule; touching counts as a hit.
// O(point_count), without spatial-index access, allocation, or sampling.
// Reference geometry excludes AA and custom/persisted shader visual effects.
bool check_stroke_segment_collision(const StrokeContext *ctx, const Stroke *stroke, const Timeline *tl, float x1, float y1, float x2, float y2, float radius);
