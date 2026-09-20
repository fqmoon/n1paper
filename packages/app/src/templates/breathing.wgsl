// @n1paper animation on
// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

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
    // NaN compares unequal to itself. Negative infinity is covered by the
    // negative-value check; positive infinity is capped by the upper bound.
    if (viewport_speed != viewport_speed || viewport_speed < 0.0) { return 0.0; }
    return min(viewport_speed, 7.0);
}

fn viewport_speed_width_factor(viewport_speed: f32) -> f32 {
    // viewportSpeed is viewport-widths per second. Seven is the maximum effective
    // speed because it produces the minimum width factor of 0.3.
    let normalized_viewport_speed = normalize_viewport_speed(viewport_speed);
    return max(0.3, 1.0 - normalized_viewport_speed * 0.1);
}

fn point_actual_width(point: N1Point) -> f32 {
    return point.referenceRadius * pressure_width_factor(point.pressure) * viewport_speed_width_factor(point.viewportSpeed);
}

fn segment_actual_width(first: N1Point, second: N1Point, k: f32) -> f32 {
    let reference_radius = mix(first.referenceRadius, second.referenceRadius, k);
    let pressure_factor = mix(pressure_width_factor(first.pressure), pressure_width_factor(second.pressure), k);
    let viewport_speed_factor = mix(
        viewport_speed_width_factor(first.viewportSpeed),
        viewport_speed_width_factor(second.viewportSpeed),
        k);
    return reference_radius * pressure_factor * viewport_speed_factor;
}

fn elliptical_radius(direction: vec2f, width: f32, tilt: f32, orientation: f32) -> f32 {
    if (tilt < 0.0 || orientation < 0.0) { return width; }
    let minor_width = width * (0.3 + 0.7 * sin(tilt));
    let major_axis = vec2f(cos(orientation), sin(orientation));
    let minor_axis = vec2f(-sin(orientation), cos(orientation));
    let major_projection = dot(direction, major_axis);
    let minor_projection = dot(direction, minor_axis);
    let inverse_radius_squared = (major_projection * major_projection) / (width * width)
        + (minor_projection * minor_projection) / (minor_width * minor_width);
    return 1.0 / sqrt(inverse_radius_squared);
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

fn view_to_world(position: vec2f, viewer: N1Viewer) -> vec2f {
    return position / viewer.zoom + vec2f(viewer.x, viewer.y);
}

fn pixel_world_size(viewer: N1Viewer, resolution: vec2f) -> f32 {
    return 1.0 / (resolution.x * viewer.zoom);
}

const BREATHING_PERIOD_US: u32 = 3000000u;
const BREATHING_TWO_TO_32_MOD_PERIOD: u32 = 1967296u;

// Multiplies modulo BREATHING_PERIOD_US without overflowing u32. Both operands
// and every intermediate value stay below twice the period.
fn breathing_modulo_multiply(left: u32, right: u32) -> u32 {
    var multiplicand = left % BREATHING_PERIOD_US;
    var multiplier = right;
    var result = 0u;
    for (var bit = 0u; bit < 32u; bit += 1u) {
        if ((multiplier & 1u) != 0u) {
            result = (result + multiplicand) % BREATHING_PERIOD_US;
        }
        multiplicand = (multiplicand + multiplicand) % BREATHING_PERIOD_US;
        multiplier = multiplier >> 1u;
    }
    return result;
}

fn breathing_time_modulo() -> u32 {
    let timestamp = n1_time();
    let high_contribution = breathing_modulo_multiply(
        timestamp.y % BREATHING_PERIOD_US,
        BREATHING_TWO_TO_32_MOD_PERIOD);
    return (high_contribution + timestamp.x % BREATHING_PERIOD_US) % BREATHING_PERIOD_US;
}

fn breathing_opacity() -> f32 {
    let phase = f32(breathing_time_modulo()) / f32(BREATHING_PERIOD_US);
    return clamp(
        0.65 + 0.35 * sin(6.28318530717958647692 * phase - 1.57079632679489661923),
        0.3,
        1.0);
}

@vertex
fn n1_vertex_main(@builtin(vertex_index) vertex_index: u32) -> @builtin(position) vec4f {
    let viewer = n1_viewer();
    let resolution = n1_resolution();
    let anti_alias = 0.5 * pixel_world_size(viewer, resolution);
    let bounds = n1_draw_bounds();
    let expanded_bounds = N1Bounds(bounds.min - vec2f(anti_alias), bounds.max + vec2f(anti_alias));
    return world_to_clip(vertex_for_bounds(expanded_bounds, vertex_index), viewer, resolution);
}

@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let resolution = n1_resolution();
  let viewer = n1_viewer();
  let view_position = position.xy / vec2f(resolution.x, -resolution.x);
  let world_position = view_to_world(view_position, viewer);
  let anti_alias = 0.5 * pixel_world_size(viewer, resolution);
  let timeline_position = n1_timeline_position();
  var min_distance = 9999999.0;
  var final_color = vec4f(1.0);

  for (var stroke_index = n1_stroke_count(); stroke_index > 0u; stroke_index -= 1u) {
    if (min_distance <= -anti_alias) { break; }
    let stroke = n1_stroke(stroke_index - 1u);
    if (n1_stroke_created_at(stroke) > timeline_position || n1_stroke_erased_at(stroke) <= timeline_position) { continue; }

    let bounds = n1_stroke_bounds(stroke);
    if (world_position.x < bounds.min.x - anti_alias || world_position.x > bounds.max.x + anti_alias
        || world_position.y < bounds.min.y - anti_alias || world_position.y > bounds.max.y + anti_alias) { continue; }

    let begin = n1_stroke_point_begin(stroke);
    let count = n1_stroke_point_count(stroke);
    if (count == 1u) {
        let point = n1_point(begin);
        let center = point.position;
        let distance = length(world_position - center);
        let width = point_actual_width(point);
        var relative_distance = distance - width;
        if (point.tilt >= 0.0 && point.orientation >= 0.0 && distance > 1e-6) {
            relative_distance = distance - elliptical_radius((world_position - center) / distance, width, point.tilt, point.orientation);
        }
        if (relative_distance < min_distance) { min_distance = relative_distance; final_color = point.color; }
    } else {
        let end = begin + count - 1u;
        for (var point_index = begin; point_index < end; point_index += 1u) {
            let first = n1_point(point_index);
            let second = n1_point(point_index + 1u);
            let maximum_reference_radius = max(first.referenceRadius, second.referenceRadius);
            let segment_min = min(first.position, second.position) - vec2f(maximum_reference_radius + anti_alias);
            let segment_max = max(first.position, second.position) + vec2f(maximum_reference_radius + anti_alias);
            if (world_position.x < segment_min.x || world_position.x > segment_max.x || world_position.y < segment_min.y || world_position.y > segment_max.y) { continue; }
            let k = nearest_k(world_position, first.position, second.position);
            let center = mix(first.position, second.position, k);
            let width = segment_actual_width(first, second, k);
            let distance = length(world_position - center);
            var relative_distance = distance - width;
            let tilt = mix(first.tilt, second.tilt, k);
            let orientation = mix(first.orientation, second.orientation, k);
            if (tilt >= 0.0 && orientation >= 0.0 && distance > 1e-6) {
                relative_distance = distance - elliptical_radius((world_position - center) / distance, width, tilt, orientation);
            }
            if (relative_distance < min_distance) {
                min_distance = relative_distance;
                final_color = mix(first.color, second.color, k);
            }
            if (min_distance <= -anti_alias) { break; }
        }
    }
  }

  let coverage = 1.0 - smoothstep(-anti_alias, anti_alias, min_distance);
  if (coverage <= 0.0) { discard; }
  return vec4f(final_color.rgb, final_color.a * coverage * breathing_opacity());
}
