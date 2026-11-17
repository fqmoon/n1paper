// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

// Each leaf is a world-space position stored in the layer persistent buffer.
// The table is not a stroke query: new leaves spawn from the live pointer, then
// stay on the paper after the button goes up. Pointer dependency is omitted on
// purpose, because a pointer change would clear this table.
/* @n1paper meta
title name="落叶笔" description="书写时从笔尖飞出落叶，飞行中绕叶片长轴翻滚，落到纸面上后停住并轻轻摇晃。抬笔后叶子留在原处，不沿笔迹保留。"
n1_layer_accept_strokes bool false
n1_animation_continuous bool true
n1_persist_memory vec4f 25
n1_param_color color #D4652FFF label="颜色" description="落叶的颜色与不透明度。噪声会让每片叶子稍深或稍浅。"
n1_param_count i32 12 min=1 max=24 label="数量" description="同时停在纸面上的落叶上限。超过后，新叶子替换最老的一片。"
n1_param_size f32 16 min=4 max=48 label="大小" description="叶子长度，按缩放为 1 时的 CSS 像素计，贴在纸面上，缩放时一起变大变小。"
n1_param_drift f32 72 min=8 max=240 label="飘落距离" description="叶子从出生点飞出的纸面距离，按缩放为 1 时的 CSS 像素计。"
n1_param_flight f32 1.4 min=0.4 max=4 label="飞行时间" description="从飞出到停住所用的秒数。动画暂停或帧率为 0 时时间不走。"
n1_param_sway f32 10 min=0 max=40 label="摇晃" description="停住前后左右摆动的幅度，按缩放为 1 时的 CSS 像素计。0 表示不摇。"
n1_param_roll f32 1 min=0 max=2 label="翻滚" description="飞行过程中绕叶片长轴转的圈数。0 表示保持正视图不翻。停住后保持飞完时的宽窄。"
*/

const LEAF_SLOTS: u32 = 24u;
const LEAF_TIME_WINDOW_US: u32 = 60000000u;

fn leaf_hash(seed: u32) -> f32 {
    var x = seed * 747796405u + 2891336453u;
    let shift = (x >> 28u) + 4u;
    x = ((x >> shift) ^ x) * 277803737u;
    x = (x >> 22u) ^ x;
    return f32(x) * (1.0 / 4294967296.0);
}

fn animation_seconds() -> f32 {
    return f32(n1_animation_time().x % LEAF_TIME_WINDOW_US) * 0.000001;
}

fn paper_css_length(css_px: f32) -> f32 {
    let css_resolution = max(n1_css_resolution(), vec2f(1.0));
    return max(css_px, 0.0) / css_resolution.x;
}

fn pixel_to_world(pixel: vec2f) -> vec2f {
    let resolution = n1_resolution();
    let viewer = n1_viewer();
    return pixel / vec2f(resolution.x, -resolution.x) / viewer.zoom + vec2f(viewer.x, viewer.y);
}

fn leaf_direction(seed: f32) -> vec2f {
    let spread = (leaf_hash(bitcast<u32>(seed)) - 0.5) * 1.7;
    return vec2f(sin(spread), -cos(spread));
}

fn is_table_owner(pixel: vec4f) -> bool {
    return u32(pixel.x) == 0u && u32(pixel.y) == 0u;
}

fn source_over(source: vec4f, destination: vec4f) -> vec4f {
    return source + destination * (1.0 - source.a);
}

const LEAF_HALF_MAX: f32 = 0.34;

// Half-width in units of L. +1 is the tip, -1 is the base, widest near the middle.
// The base exponent is higher, so that end narrows sooner than the tip.
fn leaf_half_factor(t: f32) -> f32 {
    let tip = max(1.0 - t, 0.0);
    let base = max(1.0 + t, 0.0);
    if (tip == 0.0 || base == 0.0) { return 0.0; }
    return 0.3398 * pow(tip, 1.15) * pow(base, 1.20);
}

fn leaf_coverage(world_position: vec2f, center: vec2f, rotation: f32, length_world: f32, pixel_size: f32, width_scale: f32) -> f32 {
    let local = world_position - center;
    let cosine = cos(rotation);
    let sine = sin(rotation);
    let point = vec2f(
        cosine * local.x - sine * local.y,
        sine * local.x + cosine * local.y,
    );
    let beyond = abs(point.y) - length_world;
    var distance = 0.0;
    if (beyond >= 0.0) {
        distance = length(vec2f(point.x, beyond));
    } else {
        let slim = pixel_size / max(length_world * LEAF_HALF_MAX, pixel_size);
        let half = leaf_half_factor(point.y / length_world) * length_world * max(width_scale, slim);
        distance = abs(point.x) - half;
    }
    return 1.0 - smoothstep(0.0, max(pixel_size, length_world * 0.04), distance);
}

fn update_leaves(pen: vec2f, drawing: bool, now: f32) {
    let header = n1_persist_memory_read(0u);
    var last_spawn = header.yz;
    var dt = now - header.w;
    if (!(header.w > 0.0) || !(dt > 0.0) || dt > 0.5) { dt = 0.0; }

    let duration = max(n1_param_flight(), 0.05);
    let count = min(LEAF_SLOTS, u32(max(n1_param_count(), 1)));
    let speed = paper_css_length(max(n1_param_drift(), 0.0)) / duration;
    let spacing = max(paper_css_length(max(n1_param_size(), 1.0)) * 0.65, 1e-5);
    var spawn = drawing && length(pen - last_spawn) >= spacing;
    if (spawn) { last_spawn = pen; }

    var slot = 0u;
    var found_free = false;
    var oldest_index = 0u;
    var oldest_age = -1.0;
    for (var index = 0u; index < LEAF_SLOTS; index++) {
        if (index >= count) { break; }
        let particle = n1_persist_memory_read(index + 1u);
        if (!(particle.w > 0.0)) {
            slot = index;
            found_free = true;
            break;
        }
        if (particle.z >= oldest_age) {
            oldest_age = particle.z;
            oldest_index = index;
        }
    }
    if (!found_free) { slot = oldest_index; }

    for (var index = 0u; index < LEAF_SLOTS; index++) {
        if (index >= count) {
            n1_persist_memory_write(index + 1u, vec4f(0.0));
            continue;
        }
        var particle = n1_persist_memory_read(index + 1u);
        if (spawn && index == slot) {
            let seed = max(leaf_hash(n1_persist_memory_frame() * 17u + index + 1u), 0.01);
            particle = vec4f(pen, 0.0, seed);
        } else if (particle.w > 0.0) {
            let direction = leaf_direction(particle.w);
            if (particle.z < duration) {
                particle.x += direction.x * speed * dt;
                particle.y += direction.y * speed * dt;
            }
            particle.z += dt;
        } else {
            particle = vec4f(0.0);
        }
        n1_persist_memory_write(index + 1u, particle);
    }
    n1_persist_memory_write(0u, vec4f(0.0, last_spawn, now));
}

@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let pointer = n1_pointer();
    let now = animation_seconds();
    if (is_table_owner(position)) {
        update_leaves(pixel_to_world(pointer.position), (pointer.buttons & 1u) != 0u, now);
    }

    var result = n1_previous_color(position.xy);
    let world_position = pixel_to_world(position.xy);
    let resolution = n1_resolution();
    let viewer = n1_viewer();
    let pixel_size = 1.0 / (resolution.x * max(viewer.zoom, 1e-6));
    let length_world = max(paper_css_length(n1_param_size()), pixel_size);
    let sway_world = paper_css_length(n1_param_sway());
    let arch_world = paper_css_length(n1_param_drift()) * 0.35;
    let duration = max(n1_param_flight(), 0.05);
    let count = min(LEAF_SLOTS, u32(max(n1_param_count(), 1)));
    let ink = n1_param_color();

    for (var index = 0u; index < LEAF_SLOTS; index++) {
        if (index >= count) { break; }
        let particle = n1_persist_memory_read(index + 1u);
        if (!(particle.w > 0.0)) { continue; }
        let direction = leaf_direction(particle.w);
        let along = clamp(particle.z / duration, 0.0, 1.0);
        let side = vec2f(-direction.y, direction.x);
        let arch = sin(along * 3.14159265) * arch_world;
        let flutter = sin(now * 2.6 + particle.w * 6.2831853) * sway_world * smoothstep(0.15, 0.75, along);
        let center = particle.xy + side * (arch + flutter);
        let rotation = (particle.w - 0.5) * 1.4 + sin(now * 1.7 + particle.w * 4.0) * 0.35;
        let turns = max(n1_param_roll(), 0.0);
        let phase = fract(leaf_hash(bitcast<u32>(particle.w) + index * 17u + 3u) + f32(index) * 0.38196601125);
        let roll = (phase + along * turns) * 6.2831853;
        var width_scale = abs(cos(roll));
        if (turns == 0.0) { width_scale = 1.0; }
        let coverage = leaf_coverage(world_position, center, rotation, length_world, pixel_size, width_scale);
        let fade = smoothstep(0.0, 0.08, along);
        let shade = 0.62 + 0.38 * particle.w;
        let alpha = ink.a * coverage * fade;
        if (alpha > 0.0) {
            result = source_over(vec4f(ink.rgb * shade * alpha, alpha), result);
        }
    }
    return result;
}
