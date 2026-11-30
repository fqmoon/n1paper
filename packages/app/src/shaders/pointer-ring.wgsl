// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/* @n1paper meta
title name="指针光圈" description="在指针悬停时绘制光圈与光晕。"
n1_layer_accept_strokes bool false
n1_animation_pointer bool true
n1_param_pointer bool true control=switch label="指针" description="开启后，在鼠标或手写笔悬停于画布时显示光圈。"
n1_param_pointer_radius f32 20 min=8 max=100 label="半径" description="设置指针光圈的半径，单位为 CSS 像素，不随画布缩放改变。"
n1_param_pointer_color color #1AC7FFB3 control=color_picker label="颜色" description="设置指针光圈与光晕的颜色和不透明度。"
*/

fn ring_over(previous: vec4f, color: vec3f, alpha: f32) -> vec4f {
    return vec4f(color * alpha, alpha) + previous * (1.0 - alpha);
}

@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    var result = n1_previous_color(position.xy);
    let pointer = n1_pointer();
    let hovering = (pointer.flags & N1_POINTER_HOVER) != 0u;

    if (n1_param_pointer() && hovering) {
        // Radius, ring coverage and glow are all measured in CSS px.
        let radius = n1_param_pointer_radius();
        let delta_css = (position.xy - pointer.position)
            * n1_css_resolution() / n1_resolution();
        let distance = length(delta_css);
        let color = n1_param_pointer_color();
        let glow = exp(-distance * distance / (radius * radius * 0.85));
        result = ring_over(result, color.rgb, color.a * glow * 0.30);

        let ring = 1.0 - smoothstep(1.0, 2.5, abs(distance - radius));
        result = ring_over(result, color.rgb, color.a * ring * 0.95);
    }

    return result;
}
