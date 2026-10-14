// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

// Graph paper: world-space cells with screen-space line widths.
/* @n1paper params
n1_param_color color #6B859E18 control=color_picker
n1_param_subdivisions i32 10 min=1 max=20 control=number
*/
const MINOR_WIDTH_PX: f32 = 0.7;
const MAJOR_WIDTH_PX: f32 = 1.25;
const MINOR_ALPHA: f32 = 0.045 / 0.095;

fn grid_distance(world_position: vec2f, spacing: f32) -> f32 {
    let cell = world_position / spacing;
    let distance = abs(cell - round(cell)) * spacing;
    return min(distance.x, distance.y);
}

fn line_coverage(distance: f32, pixel_world_size: f32, width_px: f32) -> f32 {
    let half_width = pixel_world_size * width_px * 0.5;
    let aa = pixel_world_size * 0.75;
    return 1.0 - smoothstep(
        max(0.0, half_width - aa),
        half_width + aa,
        distance,
    );
}

@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let resolution = n1_resolution();
    let viewer = n1_viewer();
    let view_position = position.xy / vec2f(resolution.x, -resolution.x);
    let world_position = view_position / viewer.zoom + vec2f(viewer.x, viewer.y);
    let pixel_world_size = 1.0 / (resolution.x * viewer.zoom);

    let major_spacing = 0.10;
    let minor_spacing = major_spacing / f32(n1_param_subdivisions());
    let minor_coverage = line_coverage(
        grid_distance(world_position, minor_spacing), pixel_world_size, MINOR_WIDTH_PX,
    );
    let minor_lod = smoothstep(4.0, 8.0, minor_spacing / pixel_world_size);
    let major_coverage = line_coverage(
        grid_distance(world_position, major_spacing), pixel_world_size, MAJOR_WIDTH_PX,
    );
    let major_lod = smoothstep(2.0, 5.0, major_spacing / pixel_world_size);
    // Major lines replace minor lines rather than stacking their opacity.
    let grid_alpha = max(
        minor_coverage * minor_lod * MINOR_ALPHA,
        major_coverage * major_lod,
    );

    // Only grid lines contribute; the space between them preserves the previous image.
    let color = n1_param_color();
    let source_alpha = color.a * grid_alpha;
    let previous = n1_previous_color(position.xy);
    return vec4f(color.rgb * source_alpha, source_alpha) + previous * (1.0 - source_alpha);
}
