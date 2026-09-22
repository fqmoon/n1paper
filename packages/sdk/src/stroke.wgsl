// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

struct N1DistanceSample {
    distance: f32,
    color: vec4f,
};

fn nearest_k(point: vec2f, start: vec2f, end: vec2f) -> f32 {
    let point_to_start = point - start;
    let segment = end - start;
    let segment_length_squared = dot(segment, segment);
    if (segment_length_squared <= 1e-12) { return 0.0; }
    return clamp(dot(point_to_start, segment) / segment_length_squared, 0.0, 1.0);
}

fn pressure_width_factor(pressure: f32) -> f32 {
    if (pressure < 0.0) { return 1.0; }
    return 0.4 + 0.6 * clamp(pressure, 0.0, 1.0);
}

fn normalize_viewport_speed(viewport_speed: f32) -> f32 {
    if (viewport_speed != viewport_speed || viewport_speed < 0.0) { return 0.0; }
    return min(viewport_speed, 7.0);
}

fn viewport_speed_width_factor(viewport_speed: f32) -> f32 {
    return max(0.3, 1.0 - normalize_viewport_speed(viewport_speed) * 0.1);
}

fn point_actual_width(point: N1Point) -> f32 {
    return point.referenceRadius * pressure_width_factor(point.pressure) * viewport_speed_width_factor(point.viewportSpeed);
}

fn segment_actual_width(first: N1Point, second: N1Point, k: f32) -> f32 {
    let reference_radius = mix(first.referenceRadius, second.referenceRadius, k);
    let pressure_factor = mix(pressure_width_factor(first.pressure), pressure_width_factor(second.pressure), k);
    let viewport_speed_factor = mix(viewport_speed_width_factor(first.viewportSpeed), viewport_speed_width_factor(second.viewportSpeed), k);
    return reference_radius * pressure_factor * viewport_speed_factor;
}

fn elliptical_radius(direction: vec2f, width: f32, tilt: f32, orientation: f32) -> f32 {
    if (tilt < 0.0 || orientation < 0.0) { return width; }
    let minor_width = width * (0.3 + 0.7 * sin(tilt));
    let major_axis = vec2f(cos(orientation), sin(orientation));
    let minor_axis = vec2f(-sin(orientation), cos(orientation));
    let inverse_radius_squared = (dot(direction, major_axis) * dot(direction, major_axis)) / (width * width)
        + (dot(direction, minor_axis) * dot(direction, minor_axis)) / (minor_width * minor_width);
    return 1.0 / sqrt(inverse_radius_squared);
}

fn point_sample(world_position: vec2f, point: N1Point) -> N1DistanceSample {
    let delta = world_position - point.position;
    let distance = length(delta);
    let width = point_actual_width(point);
    var relative_distance = distance - width;
    if (point.tilt >= 0.0 && point.orientation >= 0.0 && distance > 1e-6) {
        relative_distance = distance - elliptical_radius(delta / distance, width, point.tilt, point.orientation);
    }
    return N1DistanceSample(relative_distance, point.color);
}

fn segment_sample(world_position: vec2f, first: N1Point, second: N1Point) -> N1DistanceSample {
    let k = nearest_k(world_position, first.position, second.position);
    let center = mix(first.position, second.position, k);
    let width = segment_actual_width(first, second, k);
    let delta = world_position - center;
    let distance = length(delta);
    var relative_distance = distance - width;
    let tilt = mix(first.tilt, second.tilt, k);
    let orientation = mix(first.orientation, second.orientation, k);
    if (tilt >= 0.0 && orientation >= 0.0 && distance > 1e-6) {
        relative_distance = distance - elliptical_radius(delta / distance, width, tilt, orientation);
    }
    return N1DistanceSample(relative_distance, mix(first.color, second.color, k));
}

fn sample_wins(sample: N1DistanceSample, stroke_index: u32, segment_index: u32,
    min_distance: f32, best_stroke_index: u32, best_segment_index: u32) -> bool {
    if (sample.distance < min_distance) { return true; }
    if (sample.distance != min_distance) { return false; }
    if (stroke_index != best_stroke_index) { return stroke_index > best_stroke_index; }
    return segment_index < best_segment_index;
}

fn distance_to_centerline_bounds(position: vec2f, bounds: vec4f) -> f32 {
    let outside = max(max(bounds.xy - position, vec2f(0.0)), position - bounds.zw);
    return length(outside);
}

fn node_can_improve(position: vec2f, node: N1InternalSpatialBvhNode, min_distance: f32) -> bool {
    // Strict comparison keeps equal-distance candidates available for the stable tie-break.
    return distance_to_centerline_bounds(position, node.bounds) - node.max_reference_radius <= min_distance;
}

fn consider_stroke_linear(world_position: vec2f, timeline_position: u32, stroke_index: u32,
    min_distance: ptr<function, f32>, final_color: ptr<function, vec4f>,
    best_stroke_index: ptr<function, u32>, best_segment_index: ptr<function, u32>) {
    let stroke = n1_stroke(stroke_index);
    if (n1_stroke_created_at(stroke) > timeline_position || n1_stroke_erased_at(stroke) <= timeline_position) { return; }
    let begin = n1_stroke_point_begin(stroke);
    let count = n1_stroke_point_count(stroke);
    if (count == 0u) { return; }
    if (count == 1u) {
        let sample = point_sample(world_position, n1_point(begin));
        if (sample_wins(sample, stroke_index, 0u, *min_distance, *best_stroke_index, *best_segment_index)) {
            *min_distance = sample.distance;
            *final_color = sample.color;
            *best_stroke_index = stroke_index;
            *best_segment_index = 0u;
        }
        return;
    }
    for (var point_index = begin; point_index + 1u < begin + count; point_index++) {
        let sample = segment_sample(world_position, n1_point(point_index), n1_point(point_index + 1u));
        let segment_index = point_index - begin;
        if (sample_wins(sample, stroke_index, segment_index, *min_distance, *best_stroke_index, *best_segment_index)) {
            *min_distance = sample.distance;
            *final_color = sample.color;
            *best_stroke_index = stroke_index;
            *best_segment_index = segment_index;
        }
    }
}

fn vertex_for_bounds(bounds: N1Bounds, index: u32) -> vec2f {
    if (index == 0u) { return bounds.min; }
    if (index == 1u) { return vec2f(bounds.max.x, bounds.min.y); }
    if (index == 2u) { return vec2f(bounds.min.x, bounds.max.y); }
    return bounds.max;
}

fn world_to_clip(position: vec2f, viewer: N1Viewer, resolution: vec2f) -> vec4f {
    let view_position = (position - vec2f(viewer.x, viewer.y)) * viewer.zoom;
    let aspect = resolution.x / resolution.y;
    return vec4f(view_position * vec2f(2.0, 2.0 * aspect) + vec2f(-1.0, 1.0), 0.0, 1.0);
}

fn view_to_world(position: vec2f, viewer: N1Viewer) -> vec2f { return position / viewer.zoom + vec2f(viewer.x, viewer.y); }
fn pixel_world_size(viewer: N1Viewer, resolution: vec2f) -> f32 { return 1.0 / (resolution.x * viewer.zoom); }

@vertex
fn n1_vertex_main(@builtin(vertex_index) vertex_index: u32) -> @builtin(position) vec4f {
    let viewer = n1_viewer();
    let resolution = n1_resolution();
    let anti_alias = 0.5 * pixel_world_size(viewer, resolution);
    let bounds = n1_draw_bounds();
    return world_to_clip(vertex_for_bounds(N1Bounds(bounds.min - vec2f(anti_alias), bounds.max + vec2f(anti_alias)), vertex_index), viewer, resolution);
}

@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let resolution = n1_resolution();
    let viewer = n1_viewer();
    let world_position = view_to_world(position.xy / vec2f(resolution.x, -resolution.x), viewer);
    let anti_alias = 0.5 * pixel_world_size(viewer, resolution);
    let timeline_position = n1_timeline_position();
    var min_distance = 9999999.0;
    var final_color = vec4f(1.0);
    var best_stroke_index = 0u;
    var best_segment_index = 0u;

    let use_bvh = n1_internal_spatial.available != 0u
        && n1_internal_spatial.stroke_bvh_root != 0xFFFFFFFFu
        && n1_internal_spatial.stroke_bvh_root < arrayLength(&n1_internal_stroke_bvh_nodes);
    if (use_bvh) {
        var stroke_stack: array<u32, 64>;
        var stroke_stack_size = 1u;
        stroke_stack[0] = n1_internal_spatial.stroke_bvh_root;
        loop {
            if (stroke_stack_size == 0u) { break; }
            stroke_stack_size--;
            let node_index = stroke_stack[stroke_stack_size];
            let node = n1_internal_stroke_bvh_nodes[node_index];
            if (!node_can_improve(world_position, node, min_distance)) { continue; }
            if (node.left == 0xFFFFFFFFu) {
                for (var leaf_offset = 0u; leaf_offset < node.count; leaf_offset++) {
                    let stroke_index = n1_internal_stroke_leaf_indices[node.begin + leaf_offset];
                    let stroke = n1_stroke(stroke_index);
                    if (n1_stroke_created_at(stroke) > timeline_position || n1_stroke_erased_at(stroke) <= timeline_position) { continue; }
                    let count = n1_stroke_point_count(stroke);
                    let begin = n1_stroke_point_begin(stroke);
                    if (count == 1u) {
                        let sample = point_sample(world_position, n1_point(begin));
                        if (sample_wins(sample, stroke_index, 0u, min_distance, best_stroke_index, best_segment_index)) {
                            min_distance = sample.distance; final_color = sample.color; best_stroke_index = stroke_index; best_segment_index = 0u;
                        }
                    } else if (count > 1u) {
                        let root = n1_internal_stroke_segment_roots[stroke_index];
                        var segment_stack: array<u32, 64>;
                        var segment_stack_size = 1u;
                        segment_stack[0] = root;
                        loop {
                            if (segment_stack_size == 0u) { break; }
                            segment_stack_size--;
                            let segment_node_index = segment_stack[segment_stack_size];
                            let segment_node = n1_internal_segment_bvh_nodes[segment_node_index];
                            if (!node_can_improve(world_position, segment_node, min_distance)) { continue; }
                            if (segment_node.left == 0xFFFFFFFFu) {
                                for (var segment_offset = 0u; segment_offset < segment_node.count; segment_offset++) {
                                    let segment = n1_internal_segments[segment_node.begin + segment_offset];
                                    let first_index = segment.y;
                                    let sample = segment_sample(world_position, n1_point(first_index), n1_point(first_index + 1u));
                                    let segment_index = first_index - begin;
                                    if (sample_wins(sample, stroke_index, segment_index, min_distance, best_stroke_index, best_segment_index)) {
                                        min_distance = sample.distance; final_color = sample.color; best_stroke_index = stroke_index; best_segment_index = segment_index;
                                    }
                                }
                            } else {
                                if (segment_stack_size + 2u <= 64u) {
                                    segment_stack[segment_stack_size] = segment_node.left;
                                    segment_stack[segment_stack_size + 1u] = segment_node.right;
                                    segment_stack_size += 2u;
                                }
                            }
                        }
                    }
                }
            } else if (stroke_stack_size + 2u <= 64u) {
                stroke_stack[stroke_stack_size] = node.left;
                stroke_stack[stroke_stack_size + 1u] = node.right;
                stroke_stack_size += 2u;
            }
        }
    }

    let linear_begin = select(0u, n1_internal_spatial.indexed_stroke_count, use_bvh);
    for (var stroke_index = linear_begin; stroke_index < n1_stroke_count(); stroke_index++) {
        consider_stroke_linear(world_position, timeline_position, stroke_index,
            &min_distance, &final_color, &best_stroke_index, &best_segment_index);
    }

    let coverage = 1.0 - smoothstep(-anti_alias, anti_alias, min_distance);
    if (coverage <= 0.0) { discard; }
    return vec4f(final_color.rgb, final_color.a * coverage);
}
