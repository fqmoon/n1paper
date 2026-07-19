// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

#include "algorithm.h"
#include "stroke_context.h"
#include "stroke.h"
#include "stroke_point.h"
#include "timeline.h"

float point_to_segment_dist_sq(float px, float py, float x1, float y1, float x2, float y2)
{
    float abx = x2 - x1;
    float aby = y2 - y1;
    float apx = px - x1;
    float apy = py - y1;

    float ab_len_sq = abx * abx + aby * aby;
    if (ab_len_sq < 1e-9f)
    {
        return apx * apx + apy * apy;
    }

    float t = (apx * abx + apy * aby) / ab_len_sq;
    if (t < 0.0f) t = 0.0f;
    if (t > 1.0f) t = 1.0f;

    float nearest_x = x1 + t * abx;
    float nearest_y = y1 + t * aby;

    float dx = px - nearest_x;
    float dy = py - nearest_y;

    return dx * dx + dy * dy;
}

bool check_stroke_segment_collision(const StrokeContext *ctx, const Stroke *stroke, uint32_t current_pos, float x1, float y1, float x2, float y2, float radius)
{
    if (!timeline_stroke_is_visible(stroke->created_at, stroke->erased_at, current_pos))
    {
        return false;
    }

    float eraser_min_x = (x1 < x2 ? x1 : x2) - radius;
    float eraser_max_x = (x1 > x2 ? x1 : x2) + radius;
    float eraser_min_y = (y1 < y2 ? y1 : y2) - radius;
    float eraser_max_y = (y1 > y2 ? y1 : y2) + radius;

    if (eraser_max_x < stroke->aabb[0][0] || eraser_min_x > stroke->aabb[1][0] ||
        eraser_max_y < stroke->aabb[0][1] || eraser_min_y > stroke->aabb[1][1])
    {
        return false;
    }

    uint32_t start_idx = stroke->point_idx;
    uint32_t end_idx = stroke->point_idx + stroke->point_count;
    for (uint32_t i = start_idx; i < end_idx; i++)
    {
        const StrokePoint *p = StrokeContext_get_point_at(ctx, i);
        if (p)
        {
            float dist_sq = point_to_segment_dist_sq(p->x, p->y, x1, y1, x2, y2);
            float r_sum = radius + p->width;
            if (dist_sq <= r_sum * r_sum)
            {
                return true;
            }
        }
    }

    return false;
}
