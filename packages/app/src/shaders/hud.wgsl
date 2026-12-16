// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/* @n1paper meta
title name="HUD" description="Draws a hover ring and halo for the pointer; shows a window on finger touch so you can see the point the finger covers. The window is fixed to the top right corner by default and can be set to follow the contact point." description[zh-Hans]="指针悬停时绘制光圈与光晕；手指触摸时显示视窗，查看被手指遮住的落点。视窗默认固定在右上角，可以改为跟随触点。"
n1_layer_accept_strokes bool false
n1_animation_pointer bool true
n1_param_draw_color color #1AC7FFB3 control=color_picker label="Drawing Color" label[zh-Hans]="书写颜色" description="Sets the color and opacity of the hover ring and halo for the drawing tool, and of the window frame and crosshair while drawing." description[zh-Hans]="设置画笔意图下的悬停光圈与光晕，以及书写时视窗边框与准星的颜色和不透明度。"
n1_param_erase_color color #FF4D4DB3 control=color_picker label="Erasing Color" label[zh-Hans]="擦除颜色" description="Sets the color and opacity of the hover ring and halo for the eraser tool, and of the window frame and crosshair while erasing." description[zh-Hans]="设置橡皮意图下的悬停光圈与光晕，以及擦除时视窗边框与准星的颜色和不透明度。"
n1_param_hover bool true control=switch label="Hover Ring" label[zh-Hans]="悬停光圈" description="When on, shows a ring when a mouse or pen hovers over the canvas." description[zh-Hans]="开启后，鼠标或手写笔悬停在画布上时显示光圈。"
n1_param_hover_radius f32 20 min=8 max=100 label="Hover Radius" label[zh-Hans]="悬停半径" description="Sets the radius of the hover ring in CSS pixels; it does not change with canvas zoom." description[zh-Hans]="设置悬停光圈的半径，单位为 CSS 像素，不随画布缩放改变。"
n1_param_window bool true control=switch label="Touch Window" label[zh-Hans]="触摸视窗" description="When on, shows a window while a finger touches the canvas and hides it on lift; the window always shows the point covered by the finger." description[zh-Hans]="开启后手指触摸画布时显示视窗，抬起即消失；视窗始终显示被手指遮住的落点。"
n1_param_window_follow bool false control=switch label="Follow Contact" label[zh-Hans]="跟随触点" description="When on, the window sits above the contact point and follows the finger; when off, it stays fixed at the top right corner of the canvas." description[zh-Hans]="开启后视窗停在触点上方并随手指移动，关闭时固定在画布右上角。"
n1_param_window_size f32 150 min=80 max=280 label="Window Size" label[zh-Hans]="视窗尺寸" description="Sets the side length of the window in CSS pixels." description[zh-Hans]="设置视窗的边长，单位为 CSS 像素。"
n1_param_window_gap f32 8 min=0 max=40 label="Lift Gap" label[zh-Hans]="离手间隙" description="Sets the gap between the bottom edge of the window and the area covered by the finger when following the contact point, in CSS pixels; not used when fixed at the top right corner." description[zh-Hans]="设置跟随触点时视窗底边与手指遮挡范围之间的间隙，单位为 CSS 像素；固定在右上角时不使用。"
*/

// Finger occlusion radius in CSS px. A following window never draws inside it,
// so its border stays visible above the finger instead of hiding under it.
const FINGER_OCCLUSION_CSS: f32 = 46.0;

fn hud_over(previous: vec4f, color: vec3f, alpha: f32) -> vec4f {
    return vec4f(color * alpha, alpha) + previous * (1.0 - alpha);
}

// Hover follows the tool the host reports, not the action: the eraser color is
// right even though a hovering pointer is not erasing anything yet. A host that
// publishes no tool (N1_TOOL_NONE) keeps the brush color.
fn hud_hover_color() -> vec4f {
    return select(n1_param_draw_color(), n1_param_erase_color(), n1_pointer().tool_type == N1_TOOL_ERASER);
}

// Signed distance to a rounded box centred on the origin, in CSS px.
fn rounded_box_distance(point: vec2f, extent: vec2f, radius: f32) -> f32 {
    let q = abs(point) - extent + vec2f(radius);
    return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - radius;
}

// A one-pixel-antialiased band just inside the edge of a shape whose signed
// distance is `d`, `width` CSS px thick.
fn edge_band(d: f32, width: f32) -> f32 {
    return smoothstep(-width - 0.5, -width + 0.5, d) * (1.0 - smoothstep(-0.5, 0.5, d));
}

// Cover of a plus sign centred on the origin.
fn cross_coverage(point: vec2f, arm: f32, thickness: f32) -> f32 {
    let horizontal = 1.0 - smoothstep(-0.5, 0.5, rounded_box_distance(point, vec2f(arm, thickness), 0.0));
    let vertical = 1.0 - smoothstep(-0.5, 0.5, rounded_box_distance(point, vec2f(thickness, arm), 0.0));
    return max(horizontal, vertical);
}

@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    var result = n1_previous_color(position.xy);
    let resolution = n1_resolution();
    let css_resolution = n1_css_resolution();
    let pointer = n1_pointer();
    let erasing = pointer.tool_type == N1_TOOL_ERASER;

    // Hover ring: pen and mouse only. Touch never reports hover.
    if (n1_param_hover() && pointer.action == N1_ACTION_HOVER) {
        // Radius, ring coverage and glow are all measured in CSS px.
        let radius = n1_param_hover_radius();
        let delta_css = (position.xy - pointer.position)
            * n1_css_resolution() / n1_resolution();
        let distance = length(delta_css);
        let color = hud_hover_color();
        let glow = exp(-distance * distance / (radius * radius * 0.85));
        result = hud_over(result, color.rgb, color.a * glow * 0.30);

        let ring = 1.0 - smoothstep(1.0, 2.5, abs(distance - radius));
        result = hud_over(result, color.rgb, color.a * ring * 0.95);
    }

    // Touch window: a same-scale view of the area under the finger. It samples the
    // already composited layers below, which keeps this layer stateless. By default
    // it sits in the top-right corner, out of the way of the finger; following moves
    // it to a fixed offset above the contact, so no connector line is needed.
    let producing = pointer.action == N1_ACTION_CONTACT;
    let touching = pointer.device == N1_DEVICE_TOUCH && producing;
    if (n1_param_window() && touching) {
        let contact = pointer.position * css_resolution / resolution;
        let on_canvas = contact.x >= 0.0 && contact.y >= 0.0
            && contact.x <= css_resolution.x && contact.y <= css_resolution.y;
        if (on_canvas) {
            let size = n1_param_window_size();
            let half = vec2f(size * 0.5);
            let margin = 6.0;
            // Clamping only moves the body; the centre still maps to the contact.
            let low = half + vec2f(margin);
            let high = max(low, css_resolution - half - vec2f(margin));
            // Corner anchor reuses the same inset as the clamp, so a fixed window
            // stays as far from the edge as a following one would be pushed to.
            var center = vec2f(high.x, low.y);
            if (n1_param_window_follow()) {
                let offset = FINGER_OCCLUSION_CSS + half.y + n1_param_window_gap();
                center = clamp(vec2f(contact.x, contact.y - offset), low, high);
            }
            let corner = min(size * 0.12, 20.0);
            let pointer_css = position.xy * css_resolution / resolution;
            let local = pointer_css - center;
            let box_distance = rounded_box_distance(local, half, corner);
            let inside = 1.0 - smoothstep(-0.5, 0.5, box_distance);

            // Same-scale copy, no zoom: the window centre always shows the contact,
            // whether it follows the finger or sits in the corner.
            let view = n1_sample_previous((pointer_css + contact - center) / css_resolution);
            result = mix(result, view, inside);

            let color = select(n1_param_draw_color(), n1_param_erase_color(), erasing);
            result = hud_over(result, color.rgb, color.a * edge_band(box_distance, 1.6) * 0.90);
            result = hud_over(result, color.rgb, color.a * cross_coverage(local, 7.0, 0.8) * 0.85);
        }
    }

    return result;
}
