// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

#include "algorithm.h"
#include "stroke_context.h"
#include "stroke.h"
#include "stroke_point.h"
#include "timeline.h"
#include <float.h>
#include <math.h>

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

// On one projection interval, the vector from the nearest eraser point to
// the swept disk center and the combined radius are both affine in t.
static bool sweep_disk_hits(double ox, double oy, double vx, double vy,
    double radius, double radius_delta, double t)
{
    const double dx = ox + t * vx;
    const double dy = oy + t * vy;
    const double r = radius + t * radius_delta;
    const double distance_sq = dx * dx + dy * dy;
    const double radius_sq = r * r;
    // Only account for double arithmetic roundoff, not a world-space margin.
    return distance_sq - radius_sq <= 16.0 * DBL_EPSILON * (distance_sq + radius_sq);
}

static bool sweep_interval_hits(double ox, double oy, double vx, double vy,
    double radius, double radius_delta, double lo, double hi)
{
    if (sweep_disk_hits(ox, oy, vx, vy, radius, radius_delta, lo) ||
        sweep_disk_hits(ox, oy, vx, vy, radius, radius_delta, hi))
        return true;

    // f(t) = |offset + t * velocity|^2 - (radius + t * radius_delta)^2.
    // A concave or linear f has its minimum at an interval endpoint.
    const double a = vx * vx + vy * vy - radius_delta * radius_delta;
    if (a <= 0.0)
        return false;
    const double b = 2.0 * (ox * vx + oy * vy - radius * radius_delta);
    const double t = -b / (2.0 * a);
    return t > lo && t < hi && sweep_disk_hits(ox, oy, vx, vy, radius, radius_delta, t);
}

static bool uneven_capsule_hits(const StrokePoint *first, const StrokePoint *second,
    float x1, float y1, float x2, float y2, float eraser_radius)
{
    // Match rollerball-pen.wgsl before normalization, including its short-segment
    // approximation and the first-endpoint tie break for equal radii.
    const float sx = second->x - first->x;
    const float sy = second->y - first->y;
    const float h = sqrtf(sx * sx + sy * sy);
    if (h <= 1e-6f || fabsf(first->radius - second->radius) >= h)
    {
        first = second->radius > first->radius ? second : first;
        second = first;
    }

    // The sweep is a union of linearly varying disks. A disk hits the eraser
    // capsule iff its center is within disk_radius + eraser_radius of the
    // eraser centerline. Squaring is valid because input radii are nonnegative.
    const double ox = (double)first->x - x1;
    const double oy = (double)first->y - y1;
    const double vx = (double)second->x - first->x;
    const double vy = (double)second->y - first->y;
    const double wx = (double)x2 - x1;
    const double wy = (double)y2 - y1;
    const double w_sq = wx * wx + wy * wy;
    const double radius = (double)first->radius + eraser_radius;
    const double radius_delta = (double)second->radius - first->radius;
    if (w_sq == 0.0)
        return sweep_interval_hits(ox, oy, vx, vy, radius, radius_delta, 0.0, 1.0);

    // The unclamped eraser projection is affine. Its crossings of 0 and 1
    // split [0,1] into at most three exact quadratic intervals; no sampling.
    const double projection_start = ox * wx + oy * wy;
    const double projection_delta = vx * wx + vy * wy;
    double cuts[4] = {0.0, 1.0};
    unsigned int count = 2;
    if (projection_delta != 0.0)
    {
        const double at_start = -projection_start / projection_delta;
        const double at_end = (w_sq - projection_start) / projection_delta;
        if (at_start > 0.0 && at_start < 1.0) cuts[count++] = at_start;
        if (at_end > 0.0 && at_end < 1.0) cuts[count++] = at_end;
    }
    for (unsigned int i = 1; i < count; i++)
    {
        const double value = cuts[i];
        unsigned int j = i;
        while (j > 0 && cuts[j - 1] > value)
        {
            cuts[j] = cuts[j - 1];
            j--;
        }
        cuts[j] = value;
    }

    for (unsigned int i = 0; i + 1 < count; i++)
    {
        const double lo = cuts[i];
        const double hi = cuts[i + 1];
        const double projection = projection_start + (lo + (hi - lo) * 0.5) * projection_delta;
        double qx = ox, qy = oy, dx = vx, dy = vy;
        if (projection >= w_sq)
        {
            qx -= wx;
            qy -= wy;
        }
        else if (projection > 0.0)
        {
            const double u0 = projection_start / w_sq;
            const double du = projection_delta / w_sq;
            qx -= u0 * wx;
            qy -= u0 * wy;
            dx -= du * wx;
            dy -= du * wy;
        }
        if (sweep_interval_hits(qx, qy, dx, dy, radius, radius_delta, lo, hi))
            return true;
    }
    return false;
}

bool check_stroke_segment_collision(const StrokeContext *ctx, const Stroke *stroke, const Timeline *tl, float x1, float y1, float x2, float y2, float radius)
{
    if (!timeline_stroke_is_visible(tl, stroke->created_at, stroke->erased_at))
        return false;

    float eraser_min_x = (x1 < x2 ? x1 : x2) - radius;
    float eraser_max_x = (x1 > x2 ? x1 : x2) + radius;
    float eraser_min_y = (y1 < y2 ? y1 : y2) - radius;
    float eraser_max_y = (y1 > y2 ? y1 : y2) + radius;

    if (eraser_max_x < stroke->aabb[0][0] || eraser_min_x > stroke->aabb[1][0] ||
        eraser_max_y < stroke->aabb[0][1] || eraser_min_y > stroke->aabb[1][1])
    {
        return false;
    }

    if (stroke->point_count == 0)
        return false;
    const StrokePoint *first = StrokeContext_get_point_at(ctx, stroke->point_idx);
    if (stroke->point_count == 1)
    {
        if (!first) return false;
        const float dist_sq = point_to_segment_dist_sq(first->x, first->y, x1, y1, x2, y2);
        const float r_sum = radius + first->radius;
        return dist_sq <= r_sum * r_sum;
    }

    for (uint32_t i = 1; i < stroke->point_count; i++)
    {
        const StrokePoint *second = StrokeContext_get_point_at(ctx, stroke->point_idx + i);
        if (first && second && uneven_capsule_hits(first, second, x1, y1, x2, y2, radius))
            return true;
        first = second;
    }

    return false;
}
