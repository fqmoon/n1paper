// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

struct N1DistanceSample {
    distance: f32,
};

fn nearest_k(point: vec2f, start: vec2f, end: vec2f) -> f32 {
    let point_to_start = point - start;
    let segment = end - start;
    let segment_length_squared = dot(segment, segment);
    if (segment_length_squared <= 1e-12) { return 0.0; }
    return clamp(dot(point_to_start, segment) / segment_length_squared, 0.0, 1.0);
}

fn point_sample(world_position: vec2f, point: N1Point) -> N1DistanceSample {
    let distance = length(world_position - point.position);
    return N1DistanceSample(distance - point.radius);
}

fn segment_sample(world_position: vec2f, first: N1Point, second: N1Point) -> N1DistanceSample {
    let k = nearest_k(world_position, first.position, second.position);
    let center = mix(first.position, second.position, k);
    let radius = mix(first.radius, second.radius, k);
    let distance = length(world_position - center);
    return N1DistanceSample(distance - radius);
}

fn distance_to_centerline_bounds(position: vec2f, bounds: vec4f) -> f32 {
    let outside = max(max(bounds.xy - position, vec2f(0.0)), position - bounds.zw);
    return length(outside);
}

fn node_distance_lower_bound(position: vec2f, node: N1InternalSpatialBvhNode) -> f32 {
    return distance_to_centerline_bounds(position, node.bounds) - node.max_radius;
}

fn node_can_improve(position: vec2f, node: N1InternalSpatialBvhNode, min_distance: f32) -> bool {
    return node_distance_lower_bound(position, node) <= min_distance;
}

fn consider_stroke_linear(world_position: vec2f, timeline_position: u32, stroke_index: u32,
    min_distance: ptr<function, f32>) {
    let stroke = n1_stroke(stroke_index);
    if (n1_stroke_created_at(stroke) > timeline_position || n1_stroke_erased_at(stroke) <= timeline_position) { return; }
    let bounds = n1_stroke_bounds(stroke);
    let bound_distance = distance_to_centerline_bounds(world_position, vec4f(bounds.min, bounds.max));
    if (bound_distance > max(*min_distance, 0.0)) { return; }
    let begin = n1_stroke_point_begin(stroke);
    let count = n1_stroke_point_count(stroke);
    if (count == 0u) { return; }
    if (count == 1u) {
        let sample = point_sample(world_position, n1_point(begin));
        if (sample.distance < *min_distance) {
            *min_distance = sample.distance;
        }
        return;
    }
    for (var point_index = begin; point_index + 1u < begin + count; point_index++) {
        let sample = segment_sample(world_position, n1_point(point_index), n1_point(point_index + 1u));
        if (sample.distance < *min_distance) {
            *min_distance = sample.distance;
        }
    }
}

fn view_to_world(position: vec2f, viewer: N1Viewer) -> vec2f { return position / viewer.zoom + vec2f(viewer.x, viewer.y); }
fn pixel_world_size(viewer: N1Viewer, resolution: vec2f) -> f32 { return 1.0 / (resolution.x * viewer.zoom); }

@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let resolution = n1_resolution();
    let viewer = n1_viewer();
    let world_position = view_to_world(position.xy / vec2f(resolution.x, -resolution.x), viewer);
    let pixel_size = pixel_world_size(viewer, resolution);
    let previous_color = n1_previous_color(position.xy);
    let bounds = n1_draw_bounds();
    let inside_visible = world_position.x >= bounds.min.x - pixel_size
        && world_position.y >= bounds.min.y - pixel_size
        && world_position.x <= bounds.max.x + pixel_size
        && world_position.y <= bounds.max.y + pixel_size;
    let inside_eval = world_position.x >= bounds.min.x - 2.0 * pixel_size
        && world_position.y >= bounds.min.y - 2.0 * pixel_size
        && world_position.x <= bounds.max.x + 2.0 * pixel_size
        && world_position.y <= bounds.max.y + 2.0 * pixel_size;

    // A finite distance outside the evaluation range keeps derivative quads
    // well-behaved. The extra pixel separates this fallback from visible AA.
    var min_distance = 2.0 * pixel_size;
    if (inside_eval) {
        min_distance = 9999999.0;
        let timeline_position = n1_timeline_position();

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
                            if (sample.distance < min_distance) {
                                min_distance = sample.distance;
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
                                        if (sample.distance < min_distance) {
                                            min_distance = sample.distance;
                                        }
                                    }
                                } else {
                                    if (segment_stack_size + 2u <= 64u) {
                                        let left_bound = node_distance_lower_bound(world_position, n1_internal_segment_bvh_nodes[segment_node.left]);
                                        let right_bound = node_distance_lower_bound(world_position, n1_internal_segment_bvh_nodes[segment_node.right]);
                                        let left_first = left_bound < right_bound;
                                        // The stack is LIFO: push the farther child first.
                                        segment_stack[segment_stack_size] = select(segment_node.left, segment_node.right, left_first);
                                        segment_stack[segment_stack_size + 1u] = select(segment_node.right, segment_node.left, left_first);
                                        segment_stack_size += 2u;
                                    }
                                }
                            }
                        }
                    }
                } else if (stroke_stack_size + 2u <= 64u) {
                    let left_bound = node_distance_lower_bound(world_position, n1_internal_stroke_bvh_nodes[node.left]);
                    let right_bound = node_distance_lower_bound(world_position, n1_internal_stroke_bvh_nodes[node.right]);
                    let left_first = left_bound < right_bound;
                    stroke_stack[stroke_stack_size] = select(node.left, node.right, left_first);
                    stroke_stack[stroke_stack_size + 1u] = select(node.right, node.left, left_first);
                    stroke_stack_size += 2u;
                }
            }
        }

        let linear_begin = select(0u, n1_internal_spatial.indexed_stroke_count, use_bvh);
        for (var stroke_index = linear_begin; stroke_index < n1_stroke_count(); stroke_index++) {
            consider_stroke_linear(world_position, timeline_position, stroke_index, &min_distance);
        }
    }

    // Every fragment reaches the derivative after the SDF branch reconverges.
    let aa_width = clamp(0.5 * fwidth(min_distance), 1e-6 * pixel_size, pixel_size);
    if (!inside_visible) { return previous_color; }
    let coverage = clamp(0.5 - min_distance / (2.0 * aa_width), 0.0, 1.0);
    if (coverage <= 0.0) { return previous_color; }

    let color = n1_layer_color();
    let source_alpha = color.a * coverage;
    if (source_alpha <= 0.0) { return previous_color; }
    let output_alpha = source_alpha + previous_color.a * (1.0 - source_alpha);
    let output_rgb = (color.rgb * source_alpha + previous_color.rgb * previous_color.a * (1.0 - source_alpha))
        / max(output_alpha, 1e-6);
    return vec4f(output_rgb, output_alpha);
}
