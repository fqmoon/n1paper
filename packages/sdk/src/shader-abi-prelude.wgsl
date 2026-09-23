// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

// n1paper Shader API v4 runtime. Everything named n1_internal_ is private.
struct N1Bounds {
    min: vec2f,
    max: vec2f,
};

struct N1Point {
    position: vec2f,
    // Final default-material radius, also used by Host bounds and CPU eraser.
    // Custom Materials may still produce coverage beyond it.
    referenceRadius: f32,
    pressure: f32,
    tilt: f32,
    orientation: f32,
    color: vec4f,
    // Unix epoch timestamp in microseconds, encoded as low/high u32.
    time: vec2<u32>,
    // Viewport widths per second relative to the previous Point.
    viewportSpeed: f32,
};

struct N1Stroke {
    index: u32,
};

struct N1Viewer {
    x: f32,
    y: f32,
    zoom: f32,
};

struct N1InternalSceneUniforms {
    resolution: vec2f,
    time: vec2<u32>,
};

struct N1InternalViewer {
    x: f32,
    y: f32,
    zoom: f32,
};

struct N1InternalLayerUniforms {
    color: vec4f,
};

struct N1InternalStrokePoint {
    x: f32,
    y: f32,
    referenceRadius: f32,
    color: u32,
    pressure: f32,
    tilt: f32,
    orientation: f32,
    // Explicit padding keeps time 8-byte aligned and the point stride at 48 bytes.
    _padding: u32,
    // Unix epoch timestamp in microseconds, encoded as low/high u32.
    time: vec2<u32>,
    viewport_speed: f32,
    _tail_padding: u32,
};

struct N1InternalStroke {
    point_index: u32,
    point_count: u32,
    bounds_min: vec2f,
    bounds_max: vec2f,
    created_at: u32,
    erased_at: u32,
};

struct N1InternalSpatialBvhNode {
    bounds: vec4f,
    max_reference_radius: f32,
    left: u32,
    right: u32,
    begin: u32,
    count: u32,
    _padding0: u32,
    _padding1: u32,
    _padding2: u32,
};

struct N1InternalSpatialMetadata {
    stroke_bvh_root: u32,
    indexed_stroke_count: u32,
    available: u32,
    generation: u32,
};

@group(0) @binding(0) var<storage, read> n1_internal_points: array<N1InternalStrokePoint>;
@group(0) @binding(1) var<storage, read> n1_internal_strokes: array<N1InternalStroke>;
@group(0) @binding(2) var<uniform> n1_internal_stroke_count: u32;
@group(0) @binding(3) var<uniform> n1_internal_draw_bounds: vec4f;
@group(0) @binding(4) var<uniform> n1_internal_timeline_position: u32;
@group(1) @binding(0) var<uniform> n1_internal_scene: N1InternalSceneUniforms;
@group(1) @binding(1) var<uniform> n1_internal_viewer: N1InternalViewer;
@group(1) @binding(2) var<uniform> n1_internal_layer: N1InternalLayerUniforms;
@group(2) @binding(0) var<storage, read> n1_internal_segments: array<vec2u>;
@group(2) @binding(1) var<storage, read> n1_internal_stroke_bvh_nodes: array<N1InternalSpatialBvhNode>;
@group(2) @binding(2) var<storage, read> n1_internal_segment_bvh_nodes: array<N1InternalSpatialBvhNode>;
@group(2) @binding(3) var<storage, read> n1_internal_stroke_leaf_indices: array<u32>;
@group(2) @binding(4) var<storage, read> n1_internal_stroke_segment_roots: array<u32>;
@group(2) @binding(5) var<uniform> n1_internal_spatial: N1InternalSpatialMetadata;

fn n1_internal_unpack_color(color: u32) -> vec4f {
    return vec4f(
        f32((color >> 24u) & 0xFFu) / 255.0,
        f32((color >> 16u) & 0xFFu) / 255.0,
        f32((color >> 8u) & 0xFFu) / 255.0,
        f32(color & 0xFFu) / 255.0,
    );
}

fn n1_point(index: u32) -> N1Point {
    let point = n1_internal_points[index];
    return N1Point(
        vec2f(point.x, point.y), point.referenceRadius, point.pressure,
        point.tilt, point.orientation, n1_internal_unpack_color(point.color), point.time, point.viewport_speed,
    );
}
fn n1_stroke_count() -> u32 { return n1_internal_stroke_count; }
fn n1_stroke(index: u32) -> N1Stroke { return N1Stroke(index); }
fn n1_stroke_point_begin(stroke: N1Stroke) -> u32 { return n1_internal_strokes[stroke.index].point_index; }
fn n1_stroke_point_count(stroke: N1Stroke) -> u32 { return n1_internal_strokes[stroke.index].point_count; }
fn n1_stroke_bounds(stroke: N1Stroke) -> N1Bounds {
    let value = n1_internal_strokes[stroke.index];
    return N1Bounds(value.bounds_min, value.bounds_max);
}
fn n1_stroke_created_at(stroke: N1Stroke) -> u32 { return n1_internal_strokes[stroke.index].created_at; }
fn n1_stroke_erased_at(stroke: N1Stroke) -> u32 { return n1_internal_strokes[stroke.index].erased_at; }
fn n1_draw_bounds() -> N1Bounds { return N1Bounds(n1_internal_draw_bounds.xy, n1_internal_draw_bounds.zw); }
fn n1_timeline_position() -> u32 { return n1_internal_timeline_position; }
fn n1_resolution() -> vec2f { return n1_internal_scene.resolution; }
fn n1_time() -> vec2<u32> { return n1_internal_scene.time; }
fn n1_viewer() -> N1Viewer {
    return N1Viewer(n1_internal_viewer.x, n1_internal_viewer.y, n1_internal_viewer.zoom);
}
fn n1_layer_color() -> vec4f { return n1_internal_layer.color; }
