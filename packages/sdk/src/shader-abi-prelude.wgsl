// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

// n1paper Shader API runtime prelude. Everything named n1_internal_ is private.
struct N1Bounds {
    min: vec2f,
    max: vec2f,
};

struct N1Point {
    position: vec2f,
    // Final default-material radius, also used by Host bounds and CPU eraser.
    // Custom Materials may still produce coverage beyond it.
    radius: f32,
};

struct N1Stroke {
    index: u32,
};

const N1_TOOL_NONE: u32 = 0u;
const N1_TOOL_BRUSH: u32 = 1u;
const N1_TOOL_ERASER: u32 = 2u;

// Transient pointer snapshot. position.xy is in render pixels,
// with the origin at the top-left, and may leave the canvas during pointer capture.
struct N1Pointer {
    position: vec2f,
    // Device: N1_DEVICE_UNKNOWN / MOUSE / PEN / TOUCH.
    device: u32,
    // What the host reports this pointer as doing: N1_ACTION_NONE / HOVER /
    // CONTACT / VIEW. Never derived from device events by the runtime.
    action: u32,
    // Tool this pointer intends to use. A property of the pointer, not a second
    // input: there is no tool to read when no pointer is trackable.
    // N1_TOOL_NONE means there is no tool, not that the host failed to report one.
    tool_type: u32,
    // World-space radius, locked for the duration of a gesture. Meaningless when
    // tool_type is N1_TOOL_NONE: read it as 0 and never derive "is there a tool"
    // from it.
    tool_size: f32,
};
const N1_DEVICE_UNKNOWN: u32 = 0u;
const N1_DEVICE_MOUSE: u32 = 1u;
const N1_DEVICE_PEN: u32 = 2u;
const N1_DEVICE_TOUCH: u32 = 3u;

// N1Pointer.action values. NONE covers both "no pointer" and "not reported".
// Writing and erasing share CONTACT; tool_type tells them apart.
const N1_ACTION_NONE: u32 = 0u;
const N1_ACTION_HOVER: u32 = 1u;
const N1_ACTION_CONTACT: u32 = 2u;
const N1_ACTION_VIEW: u32 = 3u;

struct N1Viewer {
    x: f32,
    y: f32,
    zoom: f32,
};

struct N1InternalSceneUniforms {
    resolution: vec2f,
    // Canvas CSS display size in CSS px; equals resolution when no layout size is available.
    css_resolution: vec2f,
    real_time: vec2<u32>,
    animation_time: vec2<u32>,
    animation_rate: f32,
    _padding: u32,
};

struct N1InternalStageUniforms {
    layer_index: u32,
    is_active: u32,
    state_changed_at: vec2u,
    animation_continuous: u32,
    animation_layer_switch_time: f32,
    // 像素缓冲自己的帧计数。清除像素缓冲时只归零这一份。
    persist_pixel_frame: u32,
    // 读半区下标（0 或 1）。只给内存缓冲的 ping-pong 用，不是帧号。不要挪去当帧号。
    persist_half: u32,
    // 内存缓冲自己的帧计数。清除像素缓冲时不得归零这一份。
    persist_memory_frame: u32,
};

struct N1InternalViewer {
    x: f32,
    y: f32,
    zoom: f32,
};

struct N1InternalParameterUniforms {
    values: array<vec4u, 256>,
};

// 32-byte allocation; bytes 0..24 carry the pointer and tool snapshots.
struct N1InternalInputUniforms {
    position: vec2f,
    device: u32,
    action: u32,
    tool_type: u32,
    tool_size: f32,
};

struct N1InternalStrokePoint {
    x: f32,
    y: f32,
    radius: f32,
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
    max_radius: f32,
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
// Stroke alignment inserts four bytes of padding between count and items.
struct N1InternalStrokeTable {
    count: u32,
    items: array<N1InternalStroke>,
};
@group(0) @binding(1) var<storage, read> n1_internal_strokes: N1InternalStrokeTable;
@group(0) @binding(3) var<uniform> n1_internal_draw_bounds: vec4f;
@group(0) @binding(4) var<uniform> n1_internal_timeline_position: u32;
// Effective stroke count followed by four uint8 flags per little-endian u32.
struct N1InternalErasePreview {
    count: u32,
    words: array<u32>,
};
@group(0) @binding(5) var<storage, read> n1_internal_stroke_flags: N1InternalErasePreview;
const n1_internal_stroke_flag_pending_erase: u32 = 1u;
@group(1) @binding(0) var<uniform> n1_internal_scene: N1InternalSceneUniforms;
@group(1) @binding(1) var<uniform> n1_internal_viewer: N1InternalViewer;
@group(1) @binding(2) var<uniform> n1_internal_parameters: N1InternalParameterUniforms;
@group(1) @binding(3) var<uniform> n1_internal_input: N1InternalInputUniforms;
@group(2) @binding(0) var<storage, read> n1_internal_segments: array<vec2u>;
@group(2) @binding(1) var<storage, read> n1_internal_stroke_bvh_nodes: array<N1InternalSpatialBvhNode>;
@group(2) @binding(2) var<storage, read> n1_internal_segment_bvh_nodes: array<N1InternalSpatialBvhNode>;
@group(2) @binding(3) var<storage, read> n1_internal_stroke_leaf_indices: array<u32>;
@group(2) @binding(4) var<storage, read> n1_internal_stroke_segment_roots: array<u32>;
@group(2) @binding(5) var<uniform> n1_internal_spatial: N1InternalSpatialMetadata;
@group(3) @binding(0) var n1_internal_previous_image: texture_2d<f32>;
@group(3) @binding(1) var n1_internal_previous_sampler: sampler;
@group(3) @binding(2) var<uniform> n1_internal_stage: N1InternalStageUniforms;

@vertex
fn n1_internal_fullscreen_vertex_main(@builtin(vertex_index) vertex_index: u32) -> @builtin(position) vec4f {
    if (vertex_index == 0u) { return vec4f(-1.0, -1.0, 0.0, 1.0); }
    if (vertex_index == 1u) { return vec4f(1.0, -1.0, 0.0, 1.0); }
    if (vertex_index == 2u) { return vec4f(-1.0, 1.0, 0.0, 1.0); }
    return vec4f(1.0, 1.0, 0.0, 1.0);
}

fn n1_layer_is_active() -> bool { return n1_internal_stage.is_active != 0u; }
fn n1_layer_state_changed_at() -> vec2u { return n1_internal_stage.state_changed_at; }
fn n1_animation_continuous() -> bool { return n1_internal_stage.animation_continuous != 0u; }
fn n1_animation_layer_switch_time() -> f32 { return n1_internal_stage.animation_layer_switch_time; }
fn n1_animation_rate() -> f32 { return n1_internal_scene.animation_rate; }

fn n1_layer_index() -> u32 { return n1_internal_stage.layer_index; }

fn n1_previous_color(pixel_position: vec2f) -> vec4f {
    let dimensions = textureDimensions(n1_internal_previous_image);
    let pixel = clamp(vec2i(pixel_position), vec2i(0), vec2i(dimensions) - vec2i(1));
    return textureLoad(n1_internal_previous_image, pixel, 0);
}

fn n1_sample_previous(uv: vec2f) -> vec4f {
    return textureSampleLevel(n1_internal_previous_image, n1_internal_previous_sampler, uv, 0.0);
}

fn n1_point(index: u32) -> N1Point {
    let point = n1_internal_points[index];
    return N1Point(vec2f(point.x, point.y), point.radius);
}
fn n1_stroke_count() -> u32 { return n1_internal_strokes.count; }
fn n1_stroke(index: u32) -> N1Stroke { return N1Stroke(index); }
fn n1_stroke_point_begin(stroke: N1Stroke) -> u32 { return n1_internal_strokes.items[stroke.index].point_index; }
fn n1_stroke_point_count(stroke: N1Stroke) -> u32 { return n1_internal_strokes.items[stroke.index].point_count; }
fn n1_stroke_bounds(stroke: N1Stroke) -> N1Bounds {
    let value = n1_internal_strokes.items[stroke.index];
    return N1Bounds(value.bounds_min, value.bounds_max);
}
fn n1_stroke_created_at(stroke: N1Stroke) -> u32 { return n1_internal_strokes.items[stroke.index].created_at; }
fn n1_internal_stroke_flags_value(stroke: N1Stroke) -> u32 {
    if (stroke.index >= n1_internal_stroke_flags.count) { return 0u; }
    let word_index = stroke.index / 4u;
    if (word_index >= arrayLength(&n1_internal_stroke_flags.words)) { return 0u; }
    let word = n1_internal_stroke_flags.words[word_index];
    return (word >> ((stroke.index % 4u) * 8u)) & 255u;
}
fn n1_stroke_erased_at(stroke: N1Stroke) -> u32 {
    if ((n1_internal_stroke_flags_value(stroke) & n1_internal_stroke_flag_pending_erase) != 0u) {
        return n1_internal_timeline_position;
    }
    return n1_internal_strokes.items[stroke.index].erased_at;
}
fn n1_draw_bounds() -> N1Bounds { return N1Bounds(n1_internal_draw_bounds.xy, n1_internal_draw_bounds.zw); }
fn n1_timeline_position() -> u32 { return n1_internal_timeline_position; }
fn n1_resolution() -> vec2f { return n1_internal_scene.resolution; }
fn n1_css_resolution() -> vec2f { return n1_internal_scene.css_resolution; }
fn n1_real_time() -> vec2<u32> { return n1_internal_scene.real_time; }
fn n1_animation_time() -> vec2<u32> { return n1_internal_scene.animation_time; }
fn n1_viewer() -> N1Viewer {
    return N1Viewer(n1_internal_viewer.x, n1_internal_viewer.y, n1_internal_viewer.zoom);
}
fn n1_pointer() -> N1Pointer {
    return N1Pointer(
        n1_internal_input.position,
        n1_internal_input.device,
        n1_internal_input.action,
        n1_internal_input.tool_type,
        n1_internal_input.tool_size,
    );
}
