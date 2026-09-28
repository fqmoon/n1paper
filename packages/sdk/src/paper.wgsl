// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let previous = n1_previous_color(position.xy);
    let color = n1_layer_color();
    return vec4f(color.rgb * color.a, color.a) + previous * (1.0 - color.a);
}
