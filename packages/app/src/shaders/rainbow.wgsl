// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/* @n1paper meta
title name="Rainbow" name[zh-Hans]="彩虹" description="Draws this layer's strokes with continuously flowing seven-color stripes; adjusts stripe direction, density, and whether stripes follow the screen or the paper." description[zh-Hans]="以持续流动的七色条纹绘制本层笔画，可调整条带方向、疏密，以及跟随屏幕还是跟随文稿。"
n1_animation_continuous bool true
n1_param_stripe_angle f32 45 min=0 max=360 label="Stripe Angle" label[zh-Hans]="条带角度" description="Direction of the stripes in degrees: 0 is horizontal, and larger values rotate counterclockwise on screen." description[zh-Hans]="条带自身的方向，单位为度：0 为水平，数值增大时在屏幕上逆时针旋转。"
n1_param_stripe_density f32 1 min=0.25 max=8 label="Stripe Density" label[zh-Hans]="条带密度" description="Stripe density multiplier; 1 is the default width (1/64 of the canvas width). Larger values make stripes narrower and denser." description[zh-Hans]="条带疏密倍数，1 为默认宽度（画布宽度的 1/64）；数值越大，条带越窄越密。"
n1_param_follow_screen bool true label="Follow Screen" label[zh-Hans]="跟随屏幕" description="When on, stripes follow the screen and do not pan or zoom with the paper; when off, stripes follow the paper, move with it and widen as you zoom in." description[zh-Hans]="开启时条带跟随屏幕，不随文稿平移和缩放；关闭时条带跟随文稿，随文稿移动，并随缩放变宽。"
n1_param_flow_speed f32 1 min=0.1 max=8 label="Flow Speed" label[zh-Hans]="流动速度" description="Multiplier of the rainbow flow speed; 1 is the default speed, about 4.2 seconds per cycle. Larger values flow faster." description[zh-Hans]="彩虹流动速度的倍数，1 为默认速度，约 4.2 秒一个循环；数值越大流动越快。"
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

fn rainbow_palette(index: u32) -> vec3f {
    switch (index % 7u) {
        case 0u: { return vec3f(1.00, 0.12, 0.20); }
        case 1u: { return vec3f(1.00, 0.48, 0.08); }
        case 2u: { return vec3f(1.00, 0.88, 0.12); }
        case 3u: { return vec3f(0.15, 0.82, 0.30); }
        case 4u: { return vec3f(0.05, 0.82, 0.90); }
        case 5u: { return vec3f(0.18, 0.35, 1.00); }
        default: { return vec3f(0.72, 0.18, 0.95); }
    }
}

fn rainbow_stripes(screen_position: vec2f, world_position: vec2f) -> vec3f {
    // Band width is a normalized view length, not a pixel count, so the pattern
    // keeps its proportions when the canvas resizes: 1/64 of the canvas width
    // at density 1. Both modes then coincide at zoom 1, and toggling the
    // switch never makes the pattern jump.
    let band_width = 0.015625 / max(n1_param_stripe_density(), 1e-3);
    // The parameter names the band's own direction, so the normal is one
    // quarter turn ahead of it.
    let angle = radians(n1_param_stripe_angle());
    let normal = vec2f(-sin(angle), cos(angle));

    let css_resolution = max(n1_css_resolution(), vec2f(1.0));
    var band_coordinate: f32;
    if (n1_param_follow_screen()) {
        // Render-pixel Y points downward; flip it so angles read counter-clockwise.
        // The canvas centre stays put as the angle changes.
        let css_position = screen_position * css_resolution
            / max(n1_resolution(), vec2f(1.0));
        let from_centre = vec2f(
            css_position.x - 0.5 * css_resolution.x,
            0.5 * css_resolution.y - css_position.y,
        );
        band_coordinate = dot(from_centre, normal) / (band_width * css_resolution.x);
    } else {
        // World-space bands are pinned to the document instead of the viewport,
        // so panning and zooming never slide them across the ink. The anchor is
        // the document point at the centre of the zoom-1 view, so switching
        // keeps the rotation centre in place. Sharing the normalized view width
        // means resize keeps both modes in proportion; only zoom separates
        // them, since world bands grow with the document.
        let world_centre = vec2f(0.5, -0.5 * css_resolution.y / css_resolution.x);
        band_coordinate = dot(world_position - world_centre, normal) / band_width;
    }

    // One palette cycle passes every 4.194304 seconds at speed 1. The rate is
    // quantized to whole cycles per 2^32 microsecond clock wrap, so the low word
    // keeps full phase precision and the loop stays seamless at any speed.
    // round(1024 * speed) is exact for speed 1, reproducing the 1024 cycles of
    // the original fixed-speed effect.
    let cycles_per_wrap = max(1.0, round(1024.0 * n1_param_flow_speed()));
    let phase = fract(f32(n1_animation_time().x) * cycles_per_wrap / 4294967296.0);
    let stripe_position = band_coordinate - phase * 7.0;

    // Wrap before conversion to u32, including negative coordinates.
    let group_position = fract(stripe_position / 7.0) * 7.0;
    let index = u32(floor(group_position));
    let within_stripe = fract(group_position);

    // Narrow transitions retain visible bands while smoothing their edges.
    let transition = smoothstep(0.88, 1.0, within_stripe);
    return mix(
        rainbow_palette(index),
        rainbow_palette(index + 1u),
        transition
    );
}

@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let resolution = n1_resolution();
    let viewer = n1_viewer();
    let world_position = view_to_world(position.xy / vec2f(resolution.x, -resolution.x), viewer);
    let sdf = stroke_sdf(world_position, pixel_world_size(viewer, resolution));
    let previous_color = n1_previous_color(position.xy);
    if (sdf.coverage <= 0.0) { return previous_color; }

    let source_alpha = sdf.coverage;
    let source_rgb = rainbow_stripes(position.xy, world_position) * source_alpha;
    return vec4f(
        source_rgb + previous_color.rgb * (1.0 - source_alpha),
        source_alpha + previous_color.a * (1.0 - source_alpha)
    );
}
