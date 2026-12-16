// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/* @n1paper meta
title name="Ghost Pen" name[zh-Hans]="重影笔" description="Draws solid strokes with a same-shaped projection offset in a fixed direction. The projection and the ink share the same antialiased edge and differ only in color and position." description[zh-Hans]="绘制实心笔画，并沿固定方向错开一块同形投影。投影与墨迹共用同一套抗锯齿边缘，只是颜色和位置不同。"
n1_param_ink_color color #111111FF label="Ink Color" label[zh-Hans]="墨色" description="Color and opacity of the stroke itself." description[zh-Hans]="笔画本体的颜色与不透明度。"
n1_param_shadow_color color #D64532FF label="Projection Color" label[zh-Hans]="投影色" description="Color and opacity of the offset projection." description[zh-Hans]="错开的那一块投影的颜色与不透明度。"
n1_param_shadow_angle f32 -45 min=-180 max=180 label="Direction" label[zh-Hans]="方向" description="Direction of the projection relative to the ink, in degrees. 0 is right, 90 is up, -45 is down-right." description[zh-Hans]="投影相对墨迹的方向，单位为度。0 向右，90 向上，-45 为右下。"
n1_param_shadow_distance f32 7 min=0 max=160 label="Offset" label[zh-Hans]="偏移" description="Paper-space distance between the projection and the ink, on the same scale as the pen width (1000 = 1 world unit; a pen width of 3 is 0.003). It scales with the paper only, unaffected by zoom, canvas size, screen or device. 0 means the projection coincides with the ink." description[zh-Hans]="投影与墨迹错开的纸面距离，与笔宽同尺度（1000 = 1 个世界单位，笔宽 3 即 0.003）。只随纸面缩放，不受缩放倍率、画布尺寸、屏幕与设备影响。0 表示与墨迹重合。"
*/

// ===========================================================================
// Shared stroke drawing block — copied verbatim between shaders.
//
// The Shader API has no module system, so shaders that draw the Layer's
// strokes with the renderer's 1px minimum width carry this block by copy.
// Keep every copy identical, and paste a change into each of them.
//
// Caller contract:
//   * call stroke_sdf() once on every fragment, before any early return.
//     coverage uses fwidth(), whose derivative is undefined inside a
//     divergent branch;
//   * eraser hit testing keeps using stored radii; the minimum width only
//     changes rendering;
//   * positions and radii are world space, while pixel_size is one render
//     pixel expressed in world space;
//   * the query is bounded on both sides: pass far_distance as the largest
//     distance your effect still consumes, and near_distance as the deepest
//     ink interior it still tells apart. Both ends are saturation values, so
//     what comes back is clamp(exact, near_distance, far_distance).
//   * far_distance beyond the query returns itself as a sentinel meaning "no
//     ink within range", never a distance. near_distance does appear in the
//     result, meaning "at least this deep".
//   * keep |near_distance| >= the AA fringe (AA_MARGIN_PX * pixel_size). The
//     field is 1-Lipschitz, so neighbouring fragments differ by at most one
//     pixel; the fringe keeps a whole 2x2 quad exact and fwidth() unchanged.
//   * three configurations write these bounds:
//     - edge only: near_distance = -fringe, far_distance = effect reach;
//     - finite interior depth (inner glow): near_distance = -(depth + fringe);
//     - distance as data (depth colouring): near_distance ~ -1e30 and
//       far_distance huge, which disables both ends and traverses everything.
// ===========================================================================

// --- View mapping ----------------------------------------------------------

fn view_to_world(position: vec2f, viewer: N1Viewer) -> vec2f {
    return position / viewer.zoom + vec2f(viewer.x, viewer.y);
}

fn pixel_world_size(viewer: N1Viewer, resolution: vec2f) -> f32 {
    return 1.0 / (resolution.x * viewer.zoom);
}

// --- Minimum stroke width --------------------------------------------------

// Half a render pixel: the smallest saved radius that still renders as a solid
// line instead of fading out as a sub-pixel hairline.
const MIN_HALF_PX: f32 = 0.5;

// One pixel of AA padding plus one pixel of derivative guard. Added to the
// minimum radius it equals the ADR's evaluation bounds (2.5px): the 2x2 quad
// straddling a visible edge has to stay inside the queried interval, because
// fwidth() reads the neighbouring fragments' distance. Both bounds are saturating
// constants, so a clipped quad would lose the gradient the AA width needs.
const AA_MARGIN_PX: f32 = 2.0;

// Clamp a local copy only: stored geometry and eraser hit testing stay unchanged.
fn render_point(index: u32, min_radius: f32) -> N1Point {
    let point = n1_point(index);
    return N1Point(point.position, max(point.radius, min_radius));
}

// --- Distance primitives ---------------------------------------------------

struct N1DistanceSample {
    distance: f32,
};

fn point_sample(world_position: vec2f, point: N1Point) -> N1DistanceSample {
    let distance = length(world_position - point.position);
    return N1DistanceSample(distance - point.radius);
}

fn uneven_capsule_sample(world_position: vec2f, first: N1Point, second: N1Point) -> N1DistanceSample {
    let segment = second.position - first.position;
    let h = length(segment);
    let r0 = first.radius;
    let r1 = second.radius;
    // Guard before normalization: a contained sweep is exactly its larger disk.
    if (h <= 1e-6 || abs(r0 - r1) >= h) {
        if (r1 > r0) { return point_sample(world_position, second); }
        return point_sample(world_position, first);
    }

    let tangent = segment / h;
    let normal = vec2f(-tangent.y, tangent.x);
    let offset = world_position - first.position;
    let local = vec2f(dot(offset, tangent), abs(dot(offset, normal)));
    // Equal radii are a stadium: the tangent normal is exactly (0, 1).
    if (r0 == r1) {
        if (local.x < 0.0) { return N1DistanceSample(length(local) - r0); }
        if (local.x > h) { return N1DistanceSample(length(local - vec2f(h, 0.0)) - r0); }
        return N1DistanceSample(local.y - r0);
    }
    // (b, a) is the unit outward normal of the upper common tangent.
    let b = (r0 - r1) / h;
    let a = sqrt(1.0 - b * b);
    let k = a * local.x - b * local.y;
    // Tangential projection partitions the two exposed arcs and the straight side.
    if (k < 0.0) { return N1DistanceSample(length(local) - r0); }
    if (k > a * h) { return N1DistanceSample(length(local - vec2f(h, 0.0)) - r1); }
    return N1DistanceSample(b * local.x + a * local.y - r0);
}

fn segment_sample(world_position: vec2f, first: N1Point, second: N1Point) -> N1DistanceSample {
    return uneven_capsule_sample(world_position, first, second);
}

// Squared distance to the finite centerline. Zero-length matches the
// containment fallback: the sample is the first endpoint.
fn centerline_distance_sq(world_position: vec2f, first: vec2f, second: vec2f) -> f32 {
    let segment = second - first;
    let h_sq = dot(segment, segment);
    let offset = world_position - first;
    if (h_sq <= 1e-12) { return dot(offset, offset); }
    let t = clamp(dot(offset, segment) / h_sq, 0.0, 1.0);
    let nearest = offset - segment * t;
    return dot(nearest, nearest);
}

// True ink cannot sit outside the thicker rendered end, so centerline
// distance minus R is a lower bound on the exact sample. Skip only when
// that bound already cannot beat min_distance. Equality still samples:
// updates are strict `<`. d² - R² is not a distance bound.
fn segment_bound_cannot_improve(
    world_position: vec2f, first: N1Point, second: N1Point, min_distance: f32,
) -> bool {
    let radius = max(first.radius, second.radius);
    if (min_distance + radius <= 0.0) { return true; }
    let limit = min_distance + radius;
    return centerline_distance_sq(world_position, first.position, second.position) > limit * limit;
}

// --- Spatial queries -------------------------------------------------------

fn distance_to_centerline_bounds(position: vec2f, bounds: vec4f) -> f32 {
    let outside = max(max(bounds.xy - position, vec2f(0.0)), position - bounds.zw);
    return length(outside);
}

fn node_distance_lower_bound(position: vec2f, node: N1InternalSpatialBvhNode, min_radius: f32) -> f32 {
    return distance_to_centerline_bounds(position, node.bounds) - max(node.max_radius, min_radius);
}

fn node_can_improve(position: vec2f, node: N1InternalSpatialBvhNode, min_distance: f32, min_radius: f32) -> bool {
    return node_distance_lower_bound(position, node, min_radius) <= min_distance;
}

// min_distance only shrinks, so a child that already loses is not pushed.
// The pop check stays: the nearer child can tighten min_distance before the
// farther one runs. If the children that still qualify do not fit, push none.
// That capacity fallback is separate from this prune.
fn push_improving_children(
    stack: ptr<function, array<u32, 16>>,
    stack_size: ptr<function, u32>,
    left: u32,
    right: u32,
    left_bound: f32,
    right_bound: f32,
    min_distance: f32,
) {
    let push_left = left_bound <= min_distance;
    let push_right = right_bound <= min_distance;
    let push_count = select(0u, 1u, push_left) + select(0u, 1u, push_right);
    if (*stack_size + push_count > 16u) { return; }
    if (push_left && push_right) {
        let left_first = left_bound < right_bound;
        // The stack is LIFO: push the farther child first.
        (*stack)[*stack_size] = select(left, right, left_first);
        (*stack)[*stack_size + 1u] = select(right, left, left_first);
        *stack_size += 2u;
    } else if (push_left) {
        (*stack)[*stack_size] = left;
        *stack_size += 1u;
    } else if (push_right) {
        (*stack)[*stack_size] = right;
        *stack_size += 1u;
    }
}

fn consider_stroke_linear(world_position: vec2f, timeline_position: u32, stroke_index: u32,
    min_distance: ptr<function, f32>, min_radius: f32, near_distance: f32) {
    let stroke = n1_stroke(stroke_index);
    if (n1_stroke_created_at(stroke) > timeline_position || n1_stroke_erased_at(stroke) <= timeline_position) { return; }
    let bounds = n1_stroke_bounds(stroke);
    let bound_distance = distance_to_centerline_bounds(
        world_position, vec4f(bounds.min - vec2f(min_radius), bounds.max + vec2f(min_radius)));
    // Stored Stroke bounds already include saved radii; this extra padding
    // conservatively contains the view-dependent radius increase.
    if (bound_distance > max(*min_distance, 0.0)) { return; }
    let begin = n1_stroke_point_begin(stroke);
    let count = n1_stroke_point_count(stroke);
    if (count == 0u) { return; }
    if (count == 1u) {
        let sample = point_sample(world_position, render_point(begin, min_radius));
        if (sample.distance < *min_distance) {
            *min_distance = sample.distance;
            // Saturated deep inside the ink: nothing below can change the
            // clamped answer, so stop descending this stroke.
            if (*min_distance <= near_distance) { return; }
        }
        return;
    }
    for (var point_index = begin; point_index + 1u < begin + count; point_index++) {
        let sample = segment_sample(world_position,
            render_point(point_index, min_radius), render_point(point_index + 1u, min_radius));
        if (sample.distance < *min_distance) {
            *min_distance = sample.distance;
            if (*min_distance <= near_distance) { return; }
        }
    }
}

// Distance to the nearest visible stroke, clamped to the interval the caller
// declares: `clamp(exact, near_distance, far_distance)`. Positions further than
// `far_distance` outside the draw bounds return `far_distance` itself, which is
// a sentinel for "no ink within range" rather than a distance, so callers can
// read it as no contribution without branching. `near_distance` is reachable
// instead: once a sample is at least that deep, deeper samples cannot change
// the clamped result, so the traversal stops. Draw bounds already contain the
// saved radii, so both bounds only have to add the minimum-width growth and the
// antialias fringe. Committed strokes are queried through the spatial index;
// anything outside it falls back to the linear scan.
fn stroke_distance(world_position: vec2f, min_radius: f32, near_distance: f32, far_distance: f32) -> f32 {
    let bounds = n1_draw_bounds();
    let outside = max(max(bounds.min - world_position, vec2f(0.0)), world_position - bounds.max);
    if (max(outside.x, outside.y) > far_distance) { return far_distance; }

    let timeline_position = n1_timeline_position();
    // The far bound bounds the traversal exactly like the draw-bounds cull: once
    // a node's lower bound passes it, no point below can be nearer than declared.
    var min_distance = far_distance;

    let use_bvh = n1_internal_spatial.available != 0u
        && n1_internal_spatial.stroke_bvh_root != 0xFFFFFFFFu
        && n1_internal_spatial.stroke_bvh_root < arrayLength(&n1_internal_stroke_bvh_nodes);
    if (use_bvh) {
        var stroke_stack: array<u32, 16>;
        var stroke_stack_size = 1u;
        stroke_stack[0] = n1_internal_spatial.stroke_bvh_root;
        loop {
            if (stroke_stack_size == 0u) { break; }
            stroke_stack_size--;
            let node_index = stroke_stack[stroke_stack_size];
            let node = n1_internal_stroke_bvh_nodes[node_index];
            if (!node_can_improve(world_position, node, min_distance, min_radius)) { continue; }
            if (node.left == 0xFFFFFFFFu) {
                for (var leaf_offset = 0u; leaf_offset < node.count; leaf_offset++) {
                    let stroke_index = n1_internal_stroke_leaf_indices[node.begin + leaf_offset];
                    let stroke = n1_stroke(stroke_index);
                    if (n1_stroke_created_at(stroke) > timeline_position || n1_stroke_erased_at(stroke) <= timeline_position) { continue; }
                    let count = n1_stroke_point_count(stroke);
                    let begin = n1_stroke_point_begin(stroke);
                    if (count == 1u) {
                        let sample = point_sample(world_position, render_point(begin, min_radius));
                        if (sample.distance < min_distance) {
                            min_distance = sample.distance;
                            // Already at least as deep as the near bound, so the
                            // clamped answer is the bound itself.
                            if (min_distance <= near_distance) { return near_distance; }
                        }
                    } else if (count > 1u) {
                        let root = n1_internal_stroke_segment_roots[stroke_index];
                        var segment_stack: array<u32, 16>;
                        var segment_stack_size = 1u;
                        segment_stack[0] = root;
                        loop {
                            if (segment_stack_size == 0u) { break; }
                            segment_stack_size--;
                            let segment_node_index = segment_stack[segment_stack_size];
                            let segment_node = n1_internal_segment_bvh_nodes[segment_node_index];
                            if (!node_can_improve(world_position, segment_node, min_distance, min_radius)) { continue; }
                            if (segment_node.left == 0xFFFFFFFFu) {
                                for (var segment_offset = 0u; segment_offset < segment_node.count; segment_offset++) {
                                    let segment = n1_internal_segments[segment_node.begin + segment_offset];
                                    let first_index = segment.y;
                                    let first = render_point(first_index, min_radius);
                                    let second = render_point(first_index + 1u, min_radius);
                                    if (segment_bound_cannot_improve(world_position, first, second, min_distance)) { continue; }
                                    let sample = segment_sample(world_position, first, second);
                                    if (sample.distance < min_distance) {
                                        min_distance = sample.distance;
                                        if (min_distance <= near_distance) { return near_distance; }
                                    }
                                }
                            } else {
                                let left_bound = node_distance_lower_bound(
                                    world_position, n1_internal_segment_bvh_nodes[segment_node.left], min_radius);
                                let right_bound = node_distance_lower_bound(
                                    world_position, n1_internal_segment_bvh_nodes[segment_node.right], min_radius);
                                push_improving_children(&segment_stack, &segment_stack_size,
                                    segment_node.left, segment_node.right, left_bound, right_bound, min_distance);
                            }
                        }
                    }
                }
            } else {
                let left_bound = node_distance_lower_bound(world_position, n1_internal_stroke_bvh_nodes[node.left], min_radius);
                let right_bound = node_distance_lower_bound(world_position, n1_internal_stroke_bvh_nodes[node.right], min_radius);
                push_improving_children(&stroke_stack, &stroke_stack_size,
                    node.left, node.right, left_bound, right_bound, min_distance);
            }
        }
    }

    let linear_begin = select(0u, n1_internal_spatial.indexed_stroke_count, use_bvh);
    for (var stroke_index = linear_begin; stroke_index < n1_stroke_count(); stroke_index++) {
        if (min_distance <= near_distance) { break; }
        consider_stroke_linear(world_position, timeline_position, stroke_index, &min_distance, min_radius, near_distance);
    }
    return max(min_distance, near_distance);
}

// --- Coverage --------------------------------------------------------------

struct N1StrokeSdf {
    // Signed distance to the inked area in world space.
    distance: f32,
    // Antialiased coverage in [0, 1]; 0 means this fragment shows no ink.
    coverage: f32,
};

fn stroke_sdf(world_position: vec2f, pixel_size: f32) -> N1StrokeSdf {
    let min_radius = MIN_HALF_PX * pixel_size;
    // Reserve the minimum-width growth plus the AA fringe, so a floored or
    // antialiased edge is never clipped by the draw bounds. Both bounds use the
    // same fringe: outward so the sentinel reads as zero contribution, inward
    // so the whole 2x2 quad keeps an exact distance for fwidth().
    let fringe = AA_MARGIN_PX * pixel_size;
    let distance = stroke_distance(world_position, min_radius, -fringe, min_radius + fringe);
    // Every fragment reaches the derivative after stroke_distance() reconverges.
    // The 0.5px floor keeps sub-pixel strokes from fading away; the 1px cap
    // keeps the fringe from widening where the distance gradient is steep.
    let aa_width = clamp(0.5 * fwidth(distance), MIN_HALF_PX * pixel_size, pixel_size);
    let coverage = clamp(0.5 - distance / (2.0 * aa_width), 0.0, 1.0);
    return N1StrokeSdf(distance, coverage);
}


// --- Ghost shadow ----------------------------------------------------------
//
// The ghost is the same union shifted by a paper-space offset, not a slab
// filled between the two copies. Ink stays on the sharp stroke SDF. The ghost
// queries stroke_distance() itself, because the shifted query needs its own
// draw-bounds range.

// World-space offset. A CSS-pixel length would be normalised by the viewport
// width, so the same document would show a different ghost on a phone and on a
// desktop. The parameter shares the brush width scale instead (1000 = 1 world
// unit), which keeps the offset independent of zoom, canvas size and device.
fn paper_length(value: f32) -> f32 {
    return max(value, 0.0) * 0.001;
}

fn source_over(source: vec4f, destination: vec4f) -> vec4f {
    return source + destination * (1.0 - source.a);
}

// Same 1px antialiased fringe as the ink, so the two copies read as one
// silhouette drawn twice instead of a sharp cut against a soft one.
fn ghost_coverage(distance: f32, pixel_size: f32) -> f32 {
    let aa_width = clamp(0.5 * fwidth(distance), MIN_HALF_PX * pixel_size, pixel_size);
    return clamp(0.5 - distance / (2.0 * aa_width), 0.0, 1.0);
}

@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let resolution = n1_resolution();
    let viewer = n1_viewer();
    let pixel_size = pixel_world_size(viewer, resolution);
    let world_position = view_to_world(position.xy / vec2f(resolution.x, -resolution.x), viewer);

    let shift = paper_length(n1_param_shadow_distance());
    let radians = n1_param_shadow_angle() * 0.017453292519943295;
    let ghost_offset = vec2f(cos(radians), sin(radians)) * shift;

    let min_radius = MIN_HALF_PX * pixel_size;
    // The shifted query reaches one offset past the draw bounds, so the far
    // bound has to widen by the shift on top of the ink's own fringe margin.
    // The near bound stays the plain fringe: the ghost reads the same edge.
    let fringe = AA_MARGIN_PX * pixel_size;
    let shadow_far_distance = shift + min_radius + fringe;
    // Both distance fields run on every fragment: each coverage reads fwidth(),
    // which is undefined inside a divergent branch.
    let ink = stroke_sdf(world_position, pixel_size);
    let shadow_distance = stroke_distance(world_position - ghost_offset, min_radius, -fringe, shadow_far_distance);
    let shadow_coverage = ghost_coverage(shadow_distance, pixel_size);

    var result = n1_previous_color(position.xy);
    let shadow = n1_param_shadow_color();
    let shadow_alpha = shadow.a * shadow_coverage;
    if (shadow_alpha > 0.0) {
        result = source_over(vec4f(shadow.rgb * shadow_alpha, shadow_alpha), result);
    }
    let ink_color = n1_param_ink_color();
    let ink_alpha = ink_color.a * ink.coverage;
    if (ink_alpha > 0.0) {
        result = source_over(vec4f(ink_color.rgb * ink_alpha, ink_alpha), result);
    }
    return result;
}
