// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

struct N1InternalVertexOutput {
    @builtin(position) position: vec4f,
    @location(0) uv: vec2f,
};

@vertex
fn n1_internal_vertex_main(@builtin(vertex_index) vertex_index: u32) -> N1InternalVertexOutput {
    var positions = array<vec2f, 4>(
        vec2f(-1.0, -1.0),
        vec2f( 1.0, -1.0),
        vec2f(-1.0,  1.0),
        vec2f( 1.0,  1.0)
    );
    var uvs = array<vec2f, 4>(
        vec2f(0.0, 1.0),
        vec2f(1.0, 1.0),
        vec2f(0.0, 0.0),
        vec2f(1.0, 0.0)
    );

    var output: N1InternalVertexOutput;
    output.position = vec4f(positions[vertex_index], 0.0, 1.0);
    output.uv = uvs[vertex_index];
    return output;
}

@group(0) @binding(0) var n1_internal_texture: texture_2d<f32>;
@group(0) @binding(1) var n1_internal_sampler: sampler;
@group(0) @binding(2) var<uniform> n1_internal_opacity: f32;

@fragment
fn n1_internal_fragment_main(@location(0) uv: vec2f) -> @location(0) vec4f {
    let texture_color = textureSample(n1_internal_texture, n1_internal_sampler, uv);
    return vec4f(texture_color.rgb, texture_color.a * n1_internal_opacity);
}
