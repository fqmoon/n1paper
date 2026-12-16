// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

// Each leaf is a normalized-view particle stored in the layer persistent buffer.
// Pan and zoom move the document only. A leaf keeps its screen position, and its
// size and speed stay in CSS pixels. The table is not a stroke query: new leaves
// spawn from the live pointer and keep falling until their own lifetime ends,
// including after the button goes up.
// Pointer dependency is omitted on purpose, because a pointer change would clear this table.
// The owner pixel also writes each leaf's color and shape for the frame into
// separate tables, because both depend on the leaf's seed and age rather than on
// the pixel. Leaves wilt from the start color to the end color along their
// lifetime, and each one is one of three silhouettes with its own midrib bend.
/* @n1paper meta
title name="Falling Leaves" name[zh-Hans]="落叶特效" description="Leaves fly out of the pen tip while you write; each leaf picks one of three shapes and bends on its own, gets a random initial speed and a direction uniform around the circle, withers from the start color to the end color while alive, and fades out after its lifetime. Leaves already in flight keep flying until they fade after the pen is lifted; they do not stay along the stroke." description[zh-Hans]="书写时从笔尖飞出落叶，叶形在三种之间随机并各自弯折，初速度大小随机、方向在整圈上均匀，活着的时间里从起始色枯萎到终止色，活到生存时间后淡出。抬笔后已经飞出的叶子继续活到淡出，不沿笔迹保留。"
n1_layer_accept_strokes bool false
n1_animation_continuous bool true
n1_persist_memory vec4f 73
n1_param_start color #6FA83CFF label="Start Color" label[zh-Hans]="起始色" description="Color and opacity of a new leaf, used as the center of the distribution. Each leaf's hue, saturation and lightness vary around it, with hue within about plus or minus 20 degrees." description[zh-Hans]="新叶的颜色与不透明度，作为分布中心。每片叶子的色相、饱和度与明度都围绕它随机，色相在约正负 20 度内。"
n1_param_end color #C8792AFF label="End Color" label[zh-Hans]="终止色" description="Color and opacity of a leaf withered at the end of its life, used as the center of the distribution. Default yellow-orange; the variation covers red-orange to yellow. Each leaf's hue, saturation and lightness vary around it." description[zh-Hans]="叶子枯萎到生命末尾时的颜色与不透明度，作为分布中心。默认黄橙，随机后覆盖红橙到黄。每片叶子的色相、饱和度与明度都围绕它随机。"
n1_param_shade f32 0.8 min=0 max=1 label="Shade" label[zh-Hans]="明暗" description="Center of the lightness distribution. 1 is the color itself, 0 is fully black. Each leaf varies around it, never darker than 56% of the center." description[zh-Hans]="明暗的分布中心。1 是颜色本身，0 是全黑。每片叶子在此附近随机，最暗不低于中心的 56%。"
n1_param_count i32 12 min=1 max=24 label="Count" label[zh-Hans]="数量" description="Maximum number of leaves alive at once. Beyond it, a new leaf replaces the oldest one." description[zh-Hans]="同时存活的落叶上限。超过后，新叶子替换最老的一片。"
n1_param_size f32 20 min=4 max=96 label="Size" label[zh-Hans]="大小" description="Center of the leaf length distribution in CSS pixels from stem to tip. Each leaf varies around it. Leaves follow the screen: panning and zooming the paper does not move or resize them." description[zh-Hans]="叶子长度的分布中心，按 CSS 像素计，从叶柄到叶尖。每片叶子在此附近随机。落叶跟随屏幕，文稿平移和缩放不改变它的位置和大小。"
n1_param_speed f32 62 min=0 max=240 label="Initial Speed" label[zh-Hans]="初速度" description="Center of the initial speed distribution in CSS pixels per second. Each leaf varies around it and does not speed up with paper zoom. The direction is not controlled by this knob and is uniform around the circle." description[zh-Hans]="初速度大小的分布中心，按 CSS 像素每秒计。每片叶子在此附近随机，不随文稿缩放变快。方向不由旋钮决定，在整圈上均匀分布。"
n1_param_roll f32 1 min=0 max=4 label="Spin Rate" label[zh-Hans]="转速" description="Center of the spins-per-second distribution. Each leaf varies around it and keeps spinning while alive." description[zh-Hans]="每秒翻滚圈数的分布中心。每片叶子在此附近随机，活着就一直转。"
n1_param_life f32 1 min=0.3 max=12 label="Lifetime" label[zh-Hans]="生存时间" description="Center of the lifetime distribution in seconds. Each leaf varies around it and fades out when its own time is up. Time does not advance while animation is paused or the frame rate is 0." description[zh-Hans]="生存时间的分布中心，单位是秒。每片叶子在此附近随机，到自己的时间后淡出。动画暂停或帧率为 0 时时间不走。"
*/

const LEAF_SLOTS: u32 = 24u;
// Slot 0 holds the spawn anchor and the clock; leaves occupy 1..24; colors and
// shapes follow them.
const LEAF_COLOR_BASE: u32 = LEAF_SLOTS + 1u;
const LEAF_SHAPE_BASE: u32 = LEAF_COLOR_BASE + LEAF_SLOTS;
const LEAF_TIME_WINDOW_US: u32 = 60000000u;
// One standard deviation is half the parameter center. Launch direction is uniform over the full circle.
const LEAF_GRAVITY_CSS_PER_SEC2: f32 = 36.0;
const LEAF_RELATIVE_SIGMA: f32 = 0.5;
// Hue is circular, so it jitters by a fixed slice of a full turn instead of a
// share of its center. Chroma keeps the relative sigma, which keeps a gray end
// color gray.
const LEAF_HUE_SIGMA: f32 = 0.055;
const LEAF_CHROMA_RELATIVE_SIGMA: f32 = 0.22;
// Shade multiplies the encoded color. Two standard deviations down is 56% of
// the center, and the tail stops there, so a leaf stays colored unless the
// center itself is black. Speed, size and lifetime keep the wider sigma.
const LEAF_SHADE_RELATIVE_SIGMA: f32 = 0.22;
const LEAF_SHADE_MIN_RATIO: f32 = 1.0 - 2.0 * LEAF_SHADE_RELATIVE_SIGMA;
// The wilt completes before the fade out begins, so the end color stays visible.
const LEAF_COLOR_SPAN: f32 = 0.78;
const LEAF_SPECIES_COUNT: u32 = 3u;
// Profile peaks of the three species range from 1.00 to 1.48, so the bounding
// circle can stay one constant without knowing which species a leaf is.
const LEAF_PEAK_MAX: f32 = 1.5;
// Standard deviation of the midrib bend and its clamp, in units of the leaf length.
const LEAF_BEND_SIGMA: f32 = 0.12;
const LEAF_BEND_LIMIT: f32 = 0.30;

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
    let center = max(n1_param_speed(), 0.0);
    let speed = max(center + leaf_gaussian(bits, 2654435769u) * center * LEAF_RELATIVE_SIGMA, 0.0);
    let angle = leaf_hash(bits ^ 2246822519u) * 6.2831853;
    return vec2f(cos(angle), sin(angle)) * view_css_length(speed);
}

fn roll_turns_per_sec(seed: f32) -> f32 {
    let bits = bitcast<u32>(seed);
    let center = max(n1_param_roll(), 0.0);
    return max(center + leaf_gaussian(bits, 3266489917u) * center * LEAF_RELATIVE_SIGMA, 0.0);
}

fn leaf_size_scale(seed: f32) -> f32 {
    let bits = bitcast<u32>(seed);
    return max(1.0 + leaf_gaussian(bits, 668265263u) * LEAF_RELATIVE_SIGMA, 0.05);
}

fn leaf_shade(seed: f32) -> f32 {
    let bits = bitcast<u32>(seed);
    let center = max(n1_param_shade(), 0.0);
    let shade = center + leaf_gaussian(bits, 374761393u) * center * LEAF_SHADE_RELATIVE_SIGMA;
    return clamp(shade, center * LEAF_SHADE_MIN_RATIO, 1.0);
}

fn leaf_lifetime(seed: f32) -> f32 {
    let bits = bitcast<u32>(seed);
    let center = max(n1_param_life(), 0.05);
    return max(center + leaf_gaussian(bits, 1442695041u) * center * LEAF_RELATIVE_SIGMA, 0.05);
}

fn rgb_to_hsv(color: vec3f) -> vec3f {
    let high = max(color.r, max(color.g, color.b));
    let low = min(color.r, min(color.g, color.b));
    let delta = high - low;
    var hue = 0.0;
    if (delta > 1e-6) {
        if (high == color.r) {
            hue = (color.g - color.b) / delta;
        } else if (high == color.g) {
            hue = (color.b - color.r) / delta + 2.0;
        } else {
            hue = (color.r - color.g) / delta + 4.0;
        }
        hue = fract(hue / 6.0);
    }
    return vec3f(hue, select(0.0, delta / high, high > 1e-6), high);
}

fn hsv_to_rgb(hsv: vec3f) -> vec3f {
    let sextant = fract(hsv.x) * 6.0;
    let index = floor(sextant);
    let fraction = sextant - index;
    let p = hsv.z * (1.0 - hsv.y);
    let q = hsv.z * (1.0 - hsv.y * fraction);
    let t = hsv.z * (1.0 - hsv.y * (1.0 - fraction));
    switch (u32(index) % 6u) {
        case 0u: { return vec3f(hsv.z, t, p); }
        case 1u: { return vec3f(q, hsv.z, p); }
        case 2u: { return vec3f(p, hsv.z, t); }
        case 3u: { return vec3f(p, q, hsv.z); }
        case 4u: { return vec3f(t, p, hsv.z); }
        default: { return vec3f(hsv.z, p, q); }
    }
}

// Hue stays on the short arc, so a jittered end color that crosses 0 never sweeps
// the leaf through cyan.
fn hue_mix(begin: f32, finish: f32, amount: f32) -> f32 {
    let shortest = fract(finish - begin + 0.5) - 0.5;
    return fract(begin + shortest * amount);
}

fn leaf_hue_center(color: vec4f, salt: u32, seed: f32) -> vec4f {
    let hsv = rgb_to_hsv(color.rgb);
    let bits = bitcast<u32>(seed);
    let hue = fract(hsv.x + leaf_gaussian(bits, salt) * LEAF_HUE_SIGMA);
    let saturation = clamp(hsv.y + leaf_gaussian(bits, salt + 1u) * hsv.y * LEAF_CHROMA_RELATIVE_SIGMA, 0.0, 1.0);
    let value = clamp(hsv.z + leaf_gaussian(bits, salt + 2u) * hsv.z * LEAF_CHROMA_RELATIVE_SIGMA, 0.0, 1.0);
    return vec4f(hsv_to_rgb(vec3f(hue, saturation, value)), color.a);
}

// Non-premultiplied color of one leaf at the given fraction of its lifetime.
fn leaf_ink(seed: f32, along: f32) -> vec4f {
    let start = leaf_hue_center(n1_param_start(), 1289146699u, seed);
    let end = leaf_hue_center(n1_param_end(), 3170382925u, seed);
    let amount = smoothstep(0.0, LEAF_COLOR_SPAN, along);
    let start_hsv = rgb_to_hsv(start.rgb);
    let end_hsv = rgb_to_hsv(end.rgb);
    let hsv = vec3f(
        hue_mix(start_hsv.x, end_hsv.x, amount),
        mix(start_hsv.y, end_hsv.y, amount),
        mix(start_hsv.z, end_hsv.z, amount),
    );
    return vec4f(hsv_to_rgb(hsv), mix(start.a, end.a, amount));
}

fn is_table_owner(pixel: vec4f) -> bool {
    return u32(pixel.x) == 0u && u32(pixel.y) == 0u;
}

fn source_over(source: vec4f, destination: vec4f) -> vec4f {
    return source + destination * (1.0 - source.a);
}

// Species silhouettes: (a, b, width coefficient). +1 is the tip, -1 is the base.
// The profile is sampled over t = y / length_view, and length_view is HALF the leaf
// length, so the leaf spans 2 * length_view while its widest half-width is
// width * peak * length_view. Therefore width / length = width * peak, and the
// coefficient below is (w / L) / peak. Reading length_view as the full length
// halves every leaf, which is exactly how the earlier values went wrong.
fn leaf_species(index: u32) -> vec3f {
    switch (index % LEAF_SPECIES_COUNT) {
        case 0u: { return vec3f(1.15, 1.20, 0.59968); } // ovate, 0.60
        case 1u: { return vec3f(0.50, 1.80, 0.54165); } // obovate, 0.80
        default: { return vec3f(1.00, 2.50, 0.14349); } // lanceolate, 0.20
    }
}

// Half-width profile in units of L before the width coefficient is applied.
// The base exponent is usually higher, so that end narrows sooner than the tip.
fn leaf_profile(t: f32, a: f32, b: f32) -> f32 {
    let tip = max(1.0 - t, 0.0);
    let base = max(1.0 + t, 0.0);
    if (tip == 0.0 || base == 0.0) { return 0.0; }
    return pow(tip, a) * pow(base, b);
}

// Per-leaf shape: (a, b, width coefficient, midrib bend). Species are equally
// likely, and the bend is the only continuous shape freedom. Everything here is
// seed derived, so it is resolved once and cached instead of per pixel.
fn leaf_shape(seed: f32) -> vec4f {
    let bits = bitcast<u32>(seed);
    let pick = u32(leaf_hash(bits ^ 3911253989u) * f32(LEAF_SPECIES_COUNT));
    let bend = leaf_gaussian(bits, 2352718317u) * LEAF_BEND_SIGMA;
    return vec4f(leaf_species(min(pick, LEAF_SPECIES_COUNT - 1u)), clamp(bend, -LEAF_BEND_LIMIT, LEAF_BEND_LIMIT));
}

fn leaf_coverage(view_position: vec2f, center: vec2f, rotation: f32, length_view: f32, pixel_size: f32, width_scale: f32, shape: vec4f) -> f32 {
    let local = view_position - center;
    let cosine = cos(rotation);
    let sine = sin(rotation);
    let point = vec2f(
        cosine * local.x - sine * local.y,
        sine * local.x + cosine * local.y,
    );
    let t = point.y / length_view;
    let beyond = abs(point.y) - length_view;
    var distance = 0.0;
    if (beyond >= 0.0) {
        // Both ends sit on the axis, so the bend does not shift the cap.
        distance = length(vec2f(point.x, beyond));
    } else {
        let peak_half = length_view * shape.z;
        let slim = pixel_size / max(peak_half, pixel_size);
        let half = leaf_profile(t, shape.x, shape.y) * peak_half * max(width_scale, slim);
        // Each row is shifted sideways by the bend, which reads as a bent leaf
        // once it is rolled and tilted.
        let axis = shape.w * (1.0 - t * t) * length_view;
        distance = abs(point.x - axis) - half;
    }
    return 1.0 - smoothstep(0.0, max(pixel_size, length_view * 0.04), distance);
}

fn update_leaves(pen: vec2f, drawing: bool, now: f32) {
    let header = n1_persist_memory_read(0u);
    var last_spawn = header.yz;
    var dt = now - header.w;
    if (!(header.w > 0.0) || !(dt > 0.0) || dt > 0.5) { dt = 0.0; }

    let count = min(LEAF_SLOTS, u32(max(n1_param_count(), 1)));
    // Roughly a third of the leaf length, which is the spacing the leaves had
    // before the size parameter became the full length instead of half of it.
    let spacing = max(view_css_length(max(n1_param_size(), 1.0)) * 0.33, 1e-5);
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
            n1_persist_memory_write(LEAF_COLOR_BASE + index, vec4f(0.0));
            n1_persist_memory_write(LEAF_SHAPE_BASE + index, vec4f(0.0));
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

        // The wilted color depends on the age, not on the pixel, so it is resolved
        // once here and read back per pixel in the render pass.
        var ink = vec4f(0.0);
        if (particle.w > 0.0) {
            let life = leaf_lifetime(particle.w);
            if (particle.z < life) {
                ink = leaf_ink(particle.w, particle.z / life);
            }
        }
        n1_persist_memory_write(LEAF_COLOR_BASE + index, ink);

        // The shape is seed derived too, and the table is ping-ponged, so it is
        // rewritten every frame even though it never changes for a live leaf.
        var shape = vec4f(0.0);
        if (particle.w > 0.0) { shape = leaf_shape(particle.w); }
        n1_persist_memory_write(LEAF_SHAPE_BASE + index, shape);
    }
    n1_persist_memory_write(0u, vec4f(0.0, last_spawn, now));
}

@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let pointer = n1_pointer();
    let now = animation_seconds();
    if (is_table_owner(position)) {
        // Leaves fly out of the brush tip only: erasing rewrites existing ink, so
        // an eraser contact must not spawn anything.
        let writing = pointer.action == N1_ACTION_CONTACT && pointer.tool_type == N1_TOOL_BRUSH;
        update_leaves(pixel_to_view(pointer.position), writing, now);
    }

    var result = n1_previous_color(position.xy);
    let view_position = pixel_to_view(position.xy);
    let pixel_size = view_pixel_size();
    let count = min(LEAF_SLOTS, u32(max(n1_param_count(), 1)));

    for (var index = 0u; index < LEAF_SLOTS; index++) {
        if (index >= count) { break; }
        let particle = n1_persist_memory_read(index + 1u);
        if (!(particle.w > 0.0)) { continue; }
        let life = leaf_lifetime(particle.w);
        if (particle.z >= life) { continue; }
        let along = particle.z / life;
        let center = particle.xy;
        let shape = n1_persist_memory_read(LEAF_SHAPE_BASE + index);
        // The profile samples t = y / length_view over |t| <= 1, so length_view is
        // HALF the leaf length. Ask for the full length and halve it here; the other
        // way round draws every leaf at half its requested size.
        let length_view = max(view_css_length(n1_param_size()) * leaf_size_scale(particle.w) * 0.5, pixel_size);
        // Circle around the axis-aligned leaf, plus the coverage ramp, so the fringe is not clipped.
        let edge = max(pixel_size, length_view * 0.04);
        let reach_x = length_view * (shape.z * LEAF_PEAK_MAX + abs(shape.w)) + edge;
        let reach_y = length_view + edge;
        let offset = view_position - center;
        if (dot(offset, offset) > reach_x * reach_x + reach_y * reach_y) { continue; }
        let rotation = (particle.w - 0.5) * 1.4 + sin(now * 1.7 + particle.w * 4.0) * 0.35;
        let phase = fract(leaf_hash(bitcast<u32>(particle.w) + index * 17u + 3u) + f32(index) * 0.38196601125);
        let roll = (phase + particle.z * roll_turns_per_sec(particle.w)) * 6.2831853;
        let width_scale = abs(cos(roll));
        let coverage = leaf_coverage(view_position, center, rotation, length_view, pixel_size, width_scale, shape);
        let fade_in = smoothstep(0.0, 0.08, along);
        let fade_out = 1.0 - smoothstep(0.72, 1.0, along);
        let fade = fade_in * fade_out;
        let shade = leaf_shade(particle.w);
        let ink = n1_persist_memory_read(LEAF_COLOR_BASE + index);
        let alpha = ink.a * coverage * fade;
        if (alpha > 0.0) {
            result = source_over(vec4f(ink.rgb * shade * alpha, alpha), result);
        }
    }
    return result;
}
