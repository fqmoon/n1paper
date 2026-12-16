// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

// Graph paper: fixed two-level or zoom-adaptive grids with render-pixel line widths.
/* @n1paper meta
title name="Grid Paper" name[zh-Hans]="网格纸" description="Draws a paper background with major and minor grid lines, switching density smoothly with zoom." description[zh-Hans]="绘制带主次网格线的纸张背景，可随缩放平滑切换疏密。"
n1_layer_accept_strokes bool false
n1_param_color color #6B859E18 control=color_picker label="Color" label[zh-Hans]="颜色" description="Color and opacity of the grid lines." description[zh-Hans]="设置网格线的颜色与不透明度。"
n1_param_subdivisions i32 10 min=1 max=20 control=number label="Subdivisions" label[zh-Hans]="细分数" description="Sets how many minor cells each major cell holds; with continuous on, also sets the spacing ratio between neighbouring grid levels." description[zh-Hans]="设置每个大格的细分数；开启无级后，也决定相邻网格层级的间距比例。"
n1_param_continuous bool false control=switch label="Continuous" label[zh-Hans]="无级" description="When on, the grid transitions smoothly between density levels as you zoom; when off, the spacing stays fixed." description[zh-Hans]="开启后，网格随缩放在不同疏密层级间平滑过渡；关闭时使用固定间距。"
*/
const BASE_SPACING: f32 = 0.1;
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

fn fixed_grid_coverage(world_position: vec2f, pixel_world_size: f32) -> f32 {
    let major_spacing = BASE_SPACING;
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
    return max(
        minor_coverage * minor_lod * MINOR_ALPHA,
        major_coverage * major_lod,
    );
}

fn adaptive_grid_coverage(world_position: vec2f, pixel_world_size: f32) -> f32 {
    let subdivisions = f32(n1_param_subdivisions());
    // Without subdivision, all levels coincide with the base grid.
    if (subdivisions == 1.0) {
        return fixed_grid_coverage(world_position, pixel_world_size);
    }
    // Select a middle level spanning 16 to 16 * subdivisions screen pixels.
    let level = ceil(log2(16.0 * pixel_world_size / BASE_SPACING) / log2(subdivisions));
    let spacing = BASE_SPACING * pow(subdivisions, level);
    let progress = log2(spacing / (16.0 * pixel_world_size)) / log2(subdivisions);
    let transition = smoothstep(0.0, 1.0, progress);
    let minor_alpha = MINOR_ALPHA;

    // The fine level enters as a minor grid; suppress lines too dense to resolve.
    let fine_spacing = spacing / subdivisions;
    let fine_lod = smoothstep(4.0, 8.0, fine_spacing / pixel_world_size);
    let fine_coverage = line_coverage(
        grid_distance(world_position, fine_spacing), pixel_world_size, MINOR_WIDTH_PX,
    ) * minor_alpha * transition * fine_lod;

    // The middle level grows from minor to major while the coarse level stays emphasized.
    let middle_coverage = line_coverage(
        grid_distance(world_position, spacing), pixel_world_size,
        mix(MINOR_WIDTH_PX, MAJOR_WIDTH_PX, transition),
    ) * mix(minor_alpha, 1.0, transition);
    let coarse_coverage = line_coverage(
        grid_distance(world_position, spacing * subdivisions), pixel_world_size, MAJOR_WIDTH_PX,
    );

    // At the switch, the middle grid fully replaces its overlapping coarse grid.
    // Shared lines take maximum coverage so overlapping levels never stack opacity.
    return max(fine_coverage, max(middle_coverage, coarse_coverage));
}

@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let resolution = n1_resolution();
    let viewer = n1_viewer();
    let view_position = position.xy / vec2f(resolution.x, -resolution.x);
    let world_position = view_position / viewer.zoom + vec2f(viewer.x, viewer.y);
    let pixel_world_size = 1.0 / (resolution.x * viewer.zoom);

    var grid_alpha: f32;
    if (n1_param_continuous()) {
        grid_alpha = adaptive_grid_coverage(world_position, pixel_world_size);
    } else {
        grid_alpha = fixed_grid_coverage(world_position, pixel_world_size);
    }

    // Only grid lines contribute; the space between them preserves the previous image.
    let color = n1_param_color();
    let source_alpha = color.a * grid_alpha;
    let previous = n1_previous_color(position.xy);
    return vec4f(color.rgb * source_alpha, source_alpha) + previous * (1.0 - source_alpha);
}
