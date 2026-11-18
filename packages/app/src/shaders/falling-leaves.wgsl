// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

// Each leaf is a normalized-view particle stored in the layer persistent buffer.
// Pan and zoom move the document only. A leaf keeps its screen position, and its
// size and speed stay in CSS pixels. The table is not a stroke query: new leaves
// spawn from the live pointer and keep falling until their own lifetime ends,
// including after the button goes up.
// Pointer dependency is omitted on purpose, because a pointer change would clear this table.
/* @n1paper meta
title name="落叶笔" description="书写时从笔尖飞出落叶，以随机的初速度下落并翻滚，各自活到生存时间后淡出。抬笔后已经飞出的叶子继续活到淡出，不沿笔迹保留。"
n1_layer_accept_strokes bool false
n1_animation_continuous bool true
n1_persist_memory vec4f 25
n1_param_color color #D4652FFF label="颜色" description="落叶的颜色与不透明度。"
n1_param_shade f32 0.8 min=0 max=1 label="明暗" description="明暗的分布中心。1 是颜色本身，0 是全黑。每片叶子在此附近随机。"
n1_param_count i32 12 min=1 max=24 label="数量" description="同时存活的落叶上限。超过后，新叶子替换最老的一片。"
n1_param_size f32 16 min=4 max=48 label="大小" description="叶子长度的分布中心，按 CSS 像素计。每片叶子在此附近随机。落叶跟随屏幕，文稿平移和缩放不改变它的位置和大小。"
n1_param_speed f32 62 min=0 max=240 label="初速度" description="初速度大小的分布中心，按 CSS 像素每秒计。每片叶子在此附近随机，不随文稿缩放变快。"
n1_param_direction f32 0 min=-180 max=180 label="方向" description="初速度方向的分布中心，单位是度。0 朝下，正值偏向右侧。"
n1_param_roll f32 1 min=0 max=4 label="转速" description="每秒翻滚圈数的分布中心。每片叶子在此附近随机，活着就一直转。"
n1_param_life f32 1 min=0.3 max=12 label="生存时间" description="生存时间的分布中心，单位是秒。每片叶子在此附近随机，到自己的时间后淡出。动画暂停或帧率为 0 时时间不走。"
*/

const LEAF_SLOTS: u32 = 24u;
const LEAF_TIME_WINDOW_US: u32 = 60000000u;
// Spreads around the parameter centers. Direction 0 is down. Size and lifetime spreads scale with the center.
const LEAF_GRAVITY_CSS_PER_SEC2: f32 = 36.0;
const LEAF_LAUNCH_SIGMA_CSS_PER_SEC: f32 = 18.0;
const LEAF_DIR_SIGMA_RAD: f32 = 0.7;
const LEAF_ROLL_SIGMA: f32 = 0.35;
const LEAF_SIZE_SIGMA: f32 = 0.15;
const LEAF_SHADE_SIGMA: f32 = 0.12;
const LEAF_LIFE_SIGMA_SCALE: f32 = 0.25;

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

fn view_css_length(css_px: f32) -> f32 {
    let css_resolution = max(n1_css_resolution(), vec2f(1.0));
    return max(css_px, 0.0) / css_resolution.x;
}

// Normalized view coordinates: viewport width is 1, Y points up, and the
// document view is not applied. A render pixel therefore stays put when the
// document pans or zooms.
fn pixel_to_view(pixel: vec2f) -> vec2f {
    let resolution = max(n1_resolution(), vec2f(1.0));
    return pixel / vec2f(resolution.x, -resolution.x);
}

fn view_pixel_size() -> f32 {
    return 1.0 / max(n1_resolution().x, 1.0);
}

fn leaf_gaussian(bits: u32, salt: u32) -> f32 {
    let u1 = max(leaf_hash(bits ^ salt), 1e-6);
    let u2 = leaf_hash(bits ^ (salt * 1664525u + 1013904223u));
    return sqrt(-2.0 * log(u1)) * cos(u2 * 6.2831853);
}

fn launch_velocity(seed: f32) -> vec2f {
    let bits = bitcast<u32>(seed);
    let speed = max(n1_param_speed() + leaf_gaussian(bits, 2654435769u) * LEAF_LAUNCH_SIGMA_CSS_PER_SEC, 0.0);
    let angle = -1.5707963 + n1_param_direction() * 0.017453292 + leaf_gaussian(bits, 2246822519u) * LEAF_DIR_SIGMA_RAD;
    return vec2f(cos(angle), sin(angle)) * view_css_length(speed);
}

fn roll_turns_per_sec(seed: f32) -> f32 {
    let bits = bitcast<u32>(seed);
    return max(n1_param_roll() + leaf_gaussian(bits, 3266489917u) * LEAF_ROLL_SIGMA, 0.0);
}

fn leaf_size_scale(seed: f32) -> f32 {
    let bits = bitcast<u32>(seed);
    return max(1.0 + leaf_gaussian(bits, 668265263u) * LEAF_SIZE_SIGMA, 0.05);
}

fn leaf_shade(seed: f32) -> f32 {
    let bits = bitcast<u32>(seed);
    return clamp(n1_param_shade() + leaf_gaussian(bits, 374761393u) * LEAF_SHADE_SIGMA, 0.0, 1.0);
}

fn leaf_lifetime(seed: f32) -> f32 {
    let bits = bitcast<u32>(seed);
    let center = max(n1_param_life(), 0.05);
    return max(center + leaf_gaussian(bits, 1442695041u) * center * LEAF_LIFE_SIGMA_SCALE, 0.05);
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

fn leaf_coverage(view_position: vec2f, center: vec2f, rotation: f32, length_view: f32, pixel_size: f32, width_scale: f32) -> f32 {
    let local = view_position - center;
    let cosine = cos(rotation);
    let sine = sin(rotation);
    let point = vec2f(
        cosine * local.x - sine * local.y,
        sine * local.x + cosine * local.y,
    );
    let beyond = abs(point.y) - length_view;
    var distance = 0.0;
    if (beyond >= 0.0) {
        distance = length(vec2f(point.x, beyond));
    } else {
        let slim = pixel_size / max(length_view * LEAF_HALF_MAX, pixel_size);
        let half = leaf_half_factor(point.y / length_view) * length_view * max(width_scale, slim);
        distance = abs(point.x) - half;
    }
    return 1.0 - smoothstep(0.0, max(pixel_size, length_view * 0.04), distance);
}

fn update_leaves(pen: vec2f, drawing: bool, now: f32) {
    let header = n1_persist_memory_read(0u);
    var last_spawn = header.yz;
    var dt = now - header.w;
    if (!(header.w > 0.0) || !(dt > 0.0) || dt > 0.5) { dt = 0.0; }

    let count = min(LEAF_SLOTS, u32(max(n1_param_count(), 1)));
    let spacing = max(view_css_length(max(n1_param_size(), 1.0)) * 0.65, 1e-5);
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
            let life = leaf_lifetime(particle.w);
            if (particle.z < life) {
                let launch = launch_velocity(particle.w);
                let gravity = view_css_length(LEAF_GRAVITY_CSS_PER_SEC2) * particle.z;
                particle.x += launch.x * dt;
                particle.y += (launch.y - gravity) * dt;
                particle.z += dt;
                if (particle.z >= life) { particle = vec4f(0.0); }
            } else {
                particle = vec4f(0.0);
            }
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
        update_leaves(pixel_to_view(pointer.position), (pointer.buttons & 1u) != 0u, now);
    }

    var result = n1_previous_color(position.xy);
    let view_position = pixel_to_view(position.xy);
    let pixel_size = view_pixel_size();
    let count = min(LEAF_SLOTS, u32(max(n1_param_count(), 1)));
    let ink = n1_param_color();

    for (var index = 0u; index < LEAF_SLOTS; index++) {
        if (index >= count) { break; }
        let particle = n1_persist_memory_read(index + 1u);
        if (!(particle.w > 0.0)) { continue; }
        let life = leaf_lifetime(particle.w);
        if (particle.z >= life) { continue; }
        let along = particle.z / life;
        let center = particle.xy;
        let length_view = max(view_css_length(n1_param_size()) * leaf_size_scale(particle.w), pixel_size);
        // Circle around the axis-aligned leaf, plus the coverage ramp, so the fringe is not clipped.
        let edge = max(pixel_size, length_view * 0.04);
        let reach_x = length_view * (LEAF_HALF_MAX + 0.02) + edge;
        let reach_y = length_view + edge;
        let offset = view_position - center;
        if (dot(offset, offset) > reach_x * reach_x + reach_y * reach_y) { continue; }
        let rotation = (particle.w - 0.5) * 1.4 + sin(now * 1.7 + particle.w * 4.0) * 0.35;
        let phase = fract(leaf_hash(bitcast<u32>(particle.w) + index * 17u + 3u) + f32(index) * 0.38196601125);
        let roll = (phase + particle.z * roll_turns_per_sec(particle.w)) * 6.2831853;
        let width_scale = abs(cos(roll));
        let coverage = leaf_coverage(view_position, center, rotation, length_view, pixel_size, width_scale);
        let fade_in = smoothstep(0.0, 0.08, along);
        let fade_out = 1.0 - smoothstep(0.72, 1.0, along);
        let fade = fade_in * fade_out;
        let shade = leaf_shade(particle.w);
        let alpha = ink.a * coverage * fade;
        if (alpha > 0.0) {
            result = source_over(vec4f(ink.rgb * shade * alpha, alpha), result);
        }
    }
    return result;
}
