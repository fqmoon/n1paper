// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)
//
// 层持久缓冲 · 原地模式：康奈尔盒的渐进式路径追踪。
// 每个像素用画布同尺寸的 vec4f 单元保存当前平均辐射亮度（rgb），每帧采样一条随机路径，
// 以 1/(frame+1) 的权重并入平均值，收敛后画面不再变化。
// 路径追踪只读取本像素自己的单元，因此用缺省的原地模式即可，不需要 ping-pong。
// 盒子嵌在纸面下面：纸面就是房间的敞口平面，视点永远停在纸面外侧，只能透过洞口看进房间。
// 相机挂在视口上：纸面与成像平面平行，洞口的投影因此严格等于纸张映射——平移带着盒子走，
// 缩放带着盒子变，视点相对洞口的偏移带来视差。视点离纸面的高度只由缩放和视角决定。
// 洞口以外的像素直接铺灰色，不进入路径追踪，也不读写持久缓冲。
// 累积推进依赖持续动画：暂停后冻结、恢复后从冻结处继续；参数、源码或视图变化会清空
// 缓冲并把帧号归零，画面从噪声重新开始收敛。
// 直接光用光源采样（NEE），只有相机射线直接命中光源时才累加自发光，避免重复计算。
// 房间只接受从内侧命中的墙面；洞口只放进盒内的射线，所以外表面永远不会露出来。

/* @n1paper meta
title name="康奈尔盒路径追踪" description="在纸面下嵌一个康奈尔盒，用层持久缓冲逐像素累积采样，渐进收敛出全局光照。"
n1_layer_accept_strokes bool false
n1_animation_continuous bool true
n1_persist_elements vec4f canvas
n1_param_exposure f32 1.0 min=0.2 max=4.0 label="曝光"
n1_param_light f32 20.0 min=0.0 max=60.0 label="灯光强度"
n1_param_bounces i32 4 min=1 max=8 label="反弹次数"
n1_param_fov f32 55 min=20 max=110 label="视角" description="水平视场角，单位为度；数值越小，视点离纸面越远，透视越平缓。"
*/

const N1_PI: f32 = 3.14159265;
// 次级射线起点沿法线的偏移，避开自相交。
const N1_RAY_EPS: f32 = 1.0e-3;
// 未命中时的占位距离；与任何真实交点距离都不可混淆，所以直接用 t 判断是否命中。
const N1_RAY_MISS: f32 = 1.0e9;

// 洞口在纸面上的位置与大小：房间敞口就是这个矩形，盒子因此像是嵌在纸面下面。
// 模板库预览是 4:3，默认视图（原点 0,0、zoom 1）的可见世界高 0.75（宽 1 除以宽高比），
// 所以洞口取 0.525 见方（预览高度的七成），中心落在 4:3 的视野中心 (0.5, −0.375)，
// 预览卡里正好居中。16:9 画布的可见高度只有 0.5625，默认视图下洞口下缘会出画约一成半。
const N1_BOX_CENTER: vec2f = vec2f(0.5, -0.375);
const N1_BOX_HALF: f32 = 0.2625;
// 纸面与房间敞口重合：房间内部在 z < 1 一侧，视点永远停在纸面外侧。
const N1_PAGE_Z: f32 = 1.0;
// 洞口以外的像素直接铺灰色，不进入路径追踪，也不读写持久缓冲。
const N1_OUTSIDE: vec4f = vec4f(0.22, 0.22, 0.22, 1.0);
// 裁剪边向内缩这么多像素：抖动样本最多偏半个像素的对角线，内缩后所有采样仍落在洞口内，
// 不会打到盒子外面拿回黑色。多出来的一像素灰色边框和洞口的暗边几乎看不出来。
const N1_EDGE_INSET_PX: f32 = 1.5;

// 房间内壁范围：x/y/z 都在 [-1, 1]，z = 1 正面敞开。
const N1_ROOM_HALF: f32 = 1.0;
// 天花板上的方形灯，位于 y = 1 平面上，居中放置。
const N1_LIGHT_CENTER: vec2f = vec2f(0.0, 0.0);
const N1_LIGHT_HALF: vec2f = vec2f(0.32, 0.32);

const N1_WALL: vec3f = vec3f(0.72);
const N1_WALL_LEFT: vec3f = vec3f(0.16, 0.55, 0.16);
const N1_WALL_RIGHT: vec3f = vec3f(0.62, 0.14, 0.12);
const N1_BOX_WHITE: vec3f = vec3f(0.73);

// 两个盒子绕 Y 轴的旋转量预先算成 cos/sin 字面量，避免在 const 中调用内建函数。
const N1_TALL_COS: f32 = 0.93969262; // cos(20°)
const N1_TALL_SIN: f32 = 0.34202014; // sin(20°)
const N1_SHORT_COS: f32 = 0.95105652; // cos(-18°)
const N1_SHORT_SIN: f32 = -0.30901699; // sin(-18°)

const N1_TALL_CENTER: vec3f = vec3f(-0.45, -0.40, -0.30);
const N1_TALL_HALF: vec3f = vec3f(0.27, 0.60, 0.27);
const N1_SHORT_CENTER: vec3f = vec3f(0.42, -0.62, 0.32);
const N1_SHORT_HALF: vec3f = vec3f(0.27, 0.38, 0.27);

struct N1Hit {
    // 交点距离；等于 N1_RAY_MISS 表示没有命中。
    t: f32,
    position: vec3f,
    normal: vec3f,
    albedo: vec3f,
    emission: vec3f,
};

struct N1Basis {
    tangent: vec3f,
    bitangent: vec3f,
};

fn n1_miss() -> N1Hit {
    return N1Hit(N1_RAY_MISS, vec3f(0.0), vec3f(0.0), vec3f(0.0), vec3f(0.0));
}

// 用整数哈希把像素坐标与帧号打散成随机数状态，同一帧同一个像素的结果可复现。
fn n1_hash(value: u32) -> u32 {
    var v = value * 747796405u + 2891336453u;
    v = ((v >> ((v >> 28u) + 4u)) ^ v) * 277803737u;
    return (v >> 22u) ^ v;
}

fn n1_random(state: ptr<function, u32>) -> f32 {
    *state = *state * 747796405u + 2891336453u;
    return f32(n1_hash(*state) >> 8u) * (1.0 / 16777216.0);
}

fn n1_random2(state: ptr<function, u32>) -> vec2f {
    return vec2f(n1_random(state), n1_random(state));
}

// 只接受比已有交点更近、且大于偏移量的候选面。
fn n1_consider(hit: ptr<function, N1Hit>, t: f32, position: vec3f, normal: vec3f,
    albedo: vec3f, emission: vec3f) {
    // 写成取反形式，NaN 也会被拒绝。
    if (!(t > N1_RAY_EPS) || !(t < (*hit).t)) { return; }
    *hit = N1Hit(t, position, normal, albedo, emission);
}

// axis：垂直该墙面的坐标轴；plane：该轴的常数坐标。
fn n1_room_plane(hit: ptr<function, N1Hit>, origin: vec3f, direction: vec3f,
    axis: u32, plane: f32, normal: vec3f, albedo: vec3f, emission: vec3f) {
    // 只接受从房间内侧命中的面：相机退到敞口外以后，从外侧穿过的射线不能把墙面当成内部面。
    if (!(dot(direction, normal) < 0.0)) { return; }
    var along = direction.z;
    var start = origin.z;
    if (axis == 0u) { along = direction.x; start = origin.x; }
    if (axis == 1u) { along = direction.y; start = origin.y; }
    if (along == 0.0) { return; }
    let t = (plane - start) / along;
    if (!(t > N1_RAY_EPS) || !(t < (*hit).t)) { return; }
    let point = origin + direction * t;
    // 每个面只覆盖房间内的那段矩形，超出范围的部分属于敞口或墙外侧，直接跳过。
    var spread_u = point.y;
    var spread_v = point.x;
    if (axis == 0u) { spread_u = point.z; spread_v = point.y; }
    if (axis == 1u) { spread_u = point.x; spread_v = point.z; }
    if (abs(spread_u) > N1_ROOM_HALF || abs(spread_v) > N1_ROOM_HALF) { return; }
    // 天花板上的方形灯是唯一的自发光面，其余位置都是普通白墙。
    var emitted = vec3f(0.0);
    if (axis == 1u && plane > 0.0
        && abs(point.x - N1_LIGHT_CENTER.x) <= N1_LIGHT_HALF.x
        && abs(point.z - N1_LIGHT_CENTER.y) <= N1_LIGHT_HALF.y) {
        emitted = emission;
    }
    n1_consider(hit, t, point, normal, albedo, emitted);
}

fn n1_intersect_room(origin: vec3f, direction: vec3f, hit: ptr<function, N1Hit>) {
    let light = vec3f(n1_param_light());
    // 后墙、左右墙、地面、天花板；z = 1 是敞口，不参与求交。
    n1_room_plane(hit, origin, direction, 2u, -1.0, vec3f(0.0, 0.0, 1.0), N1_WALL, vec3f(0.0));
    n1_room_plane(hit, origin, direction, 0u, -1.0, vec3f(1.0, 0.0, 0.0), N1_WALL_LEFT, vec3f(0.0));
    n1_room_plane(hit, origin, direction, 0u, 1.0, vec3f(-1.0, 0.0, 0.0), N1_WALL_RIGHT, vec3f(0.0));
    n1_room_plane(hit, origin, direction, 1u, -1.0, vec3f(0.0, 1.0, 0.0), N1_WALL, vec3f(0.0));
    n1_room_plane(hit, origin, direction, 1u, 1.0, vec3f(0.0, -1.0, 0.0), N1_WALL, light);
}

fn n1_rotate_to_local(v: vec3f, cosine: f32, sine: f32) -> vec3f {
    return vec3f(cosine * v.x - sine * v.z, v.y, sine * v.x + cosine * v.z);
}

fn n1_rotate_to_world(v: vec3f, cosine: f32, sine: f32) -> vec3f {
    return vec3f(cosine * v.x + sine * v.z, v.y, -sine * v.x + cosine * v.z);
}

// 绕 Y 轴旋转的长方体：把射线旋进盒子局部空间再做 slab 求交。
fn n1_intersect_box(origin: vec3f, direction: vec3f, center: vec3f, half: vec3f,
    cosine: f32, sine: f32, albedo: vec3f, hit: ptr<function, N1Hit>) {
    let local_origin = n1_rotate_to_local(origin - center, cosine, sine);
    let local_direction = n1_rotate_to_local(direction, cosine, sine);
    let inverse = vec3f(1.0) / local_direction;
    let near = (-half - local_origin) * inverse;
    let far = (half - local_origin) * inverse;
    let outer_near = max(near, far);
    let inner_near = min(near, far);
    let enter = max(max(inner_near.x, inner_near.y), inner_near.z);
    let exit = min(min(outer_near.x, outer_near.y), outer_near.z);
    if (!(enter > N1_RAY_EPS) || !(enter < exit) || !(enter < (*hit).t)) { return; }

    let local_hit = local_origin + local_direction * enter;
    // 入口面就是归一化坐标里最接近 1 的那个轴。
    let ratio = abs(local_hit) / half;
    var local_normal = vec3f(0.0, 0.0, sign(local_hit.z));
    if (ratio.x >= ratio.y && ratio.x >= ratio.z) {
        local_normal = vec3f(sign(local_hit.x), 0.0, 0.0);
    } else if (ratio.y >= ratio.z) {
        local_normal = vec3f(0.0, sign(local_hit.y), 0.0);
    }
    n1_consider(hit, enter, origin + direction * enter,
        n1_rotate_to_world(local_normal, cosine, sine), albedo, vec3f(0.0));
}

fn n1_intersect_scene(origin: vec3f, direction: vec3f) -> N1Hit {
    var hit = n1_miss();
    n1_intersect_room(origin, direction, &hit);
    n1_intersect_box(origin, direction, N1_TALL_CENTER, N1_TALL_HALF,
        N1_TALL_COS, N1_TALL_SIN, N1_BOX_WHITE, &hit);
    n1_intersect_box(origin, direction, N1_SHORT_CENTER, N1_SHORT_HALF,
        N1_SHORT_COS, N1_SHORT_SIN, N1_BOX_WHITE, &hit);
    return hit;
}

// 只保留反弹光线可用的遮挡测试：房间是凸的，从室内任一点到天花板灯的路上只有两个盒子可能挡住。
fn n1_occluded(origin: vec3f, direction: vec3f, max_distance: f32) -> bool {
    var hit = n1_miss();
    n1_intersect_box(origin, direction, N1_TALL_CENTER, N1_TALL_HALF,
        N1_TALL_COS, N1_TALL_SIN, vec3f(0.0), &hit);
    n1_intersect_box(origin, direction, N1_SHORT_CENTER, N1_SHORT_HALF,
        N1_SHORT_COS, N1_SHORT_SIN, vec3f(0.0), &hit);
    return hit.t < max_distance;
}

// 光源采样：在灯面上取均匀点，返回该方向带来的辐射亮度（已含面积测度的换算）。
fn n1_sample_light(position: vec3f, normal: vec3f, state: ptr<function, u32>) -> vec3f {
    let u = n1_random2(state);
    let light_point = vec3f(N1_LIGHT_CENTER.x + (u.x * 2.0 - 1.0) * N1_LIGHT_HALF.x, N1_ROOM_HALF,
        N1_LIGHT_CENTER.y + (u.y * 2.0 - 1.0) * N1_LIGHT_HALF.y);
    let delta = light_point - position;
    let distance2 = dot(delta, delta);
    if (!(distance2 > 1.0e-6)) { return vec3f(0.0); }
    let distance = sqrt(distance2);
    let direction = delta / distance;
    let cos_surface = dot(normal, direction);
    // 灯面法线朝下，与「指向着色点」的方向点乘后正好是方向向量的 y 分量。
    let cos_light = direction.y;
    if (!(cos_surface > 0.0) || !(cos_light > 0.0)) { return vec3f(0.0); }
    if (n1_occluded(position + normal * N1_RAY_EPS, direction, distance - N1_RAY_EPS)) {
        return vec3f(0.0);
    }
    let area = 4.0 * N1_LIGHT_HALF.x * N1_LIGHT_HALF.y;
    return vec3f(n1_param_light() * area * cos_surface * cos_light / distance2);
}

fn n1_orthonormal_basis(normal: vec3f) -> N1Basis {
    // Duff 等人的无分支构造，任意法线上都稳定。
    let s = select(-1.0, 1.0, normal.z >= 0.0);
    let a = -1.0 / (s + normal.z);
    let b = normal.x * normal.y * a;
    return N1Basis(
        vec3f(1.0 + s * normal.x * normal.x * a, s * b, -s * normal.x),
        vec3f(b, s + normal.y * normal.y * a, -normal.y),
    );
}

// 余弦加权的半球采样：pdf = cos / π，因此后续吞吐量只需要乘以反照率。
fn n1_cosine_hemisphere(normal: vec3f, u: vec2f) -> vec3f {
    let radius = sqrt(u.x);
    let phi = 2.0 * N1_PI * u.y;
    let local = vec3f(radius * cos(phi), radius * sin(phi), sqrt(max(0.0, 1.0 - u.x)));
    let basis = n1_orthonormal_basis(normal);
    return normalize(basis.tangent * local.x + basis.bitangent * local.y + normal * local.z);
}

fn n1_trace(origin: vec3f, direction: vec3f, max_bounces: u32, state: ptr<function, u32>) -> vec3f {
    var radiance = vec3f(0.0);
    var throughput = vec3f(1.0);
    var ray_origin = origin;
    var ray_direction = direction;
    for (var bounce = 0u; bounce < max_bounces; bounce++) {
        let hit = n1_intersect_scene(ray_origin, ray_direction);
        if (hit.t >= N1_RAY_MISS) {
            // 洞口只放进盒内的射线；边界漏网的射线与反弹出洞都按全黑处理。
            break;
        }
        // 只有相机射线直接看到灯面时才算自发光；之后的漫反射反弹交给光源采样，避免重复计一次。
        if (bounce == 0u) { radiance += throughput * hit.emission; }
        radiance += throughput * hit.albedo / N1_PI * n1_sample_light(hit.position, hit.normal, state);
        if (bounce + 1u >= max_bounces) { break; }
        ray_direction = n1_cosine_hemisphere(hit.normal, n1_random2(state));
        throughput *= hit.albedo;
        ray_origin = hit.position + hit.normal * N1_RAY_EPS;
    }
    return radiance;
}

fn n1_display(radiance: vec3f) -> vec3f {
    let exposed = radiance * n1_param_exposure();
    // ACES 近似曲线，把高动态范围压回可显示区间。
    let mapped = (exposed * (2.51 * exposed + 0.03)) / (exposed * (2.43 * exposed + 0.59) + 0.14);
    return pow(clamp(mapped, vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2));
}

@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let resolution = n1_resolution();
    let viewer = n1_viewer();
    let aspect = resolution.x / max(resolution.y, 1.0);

    // 相机挂在视口上：视口中心的世界坐标就是视点的横向位置，
    // 离纸面的高度只由缩放与视角决定，于是洞口投影严格等于纸张映射。
    let half_tan = tan(radians(clamp(n1_param_fov(), 20.0, 110.0)) * 0.5);
    let view_center = vec2f(viewer.x + 0.5 / viewer.zoom, viewer.y - 0.5 / (aspect * viewer.zoom));

    let frame = n1_persist_frame();
    // 每帧给像素内位置一点抖动，累积起来相当于对像素做抗锯齿与软阴影采样。
    var state = n1_hash(u32(position.x) * 1973u + u32(position.y) * 9277u + frame * 26699u);
    let jitter = n1_random2(&state);
    let uv = (position.xy + jitter - vec2f(0.5)) / resolution;
    let ndc = vec2f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);

    // 裁剪掩码用像素中心算，不跟抖动走：覆盖率逐帧不变，边缘不会闪。
    let center_uv = position.xy / resolution;
    let center_ndc = vec2f(center_uv.x * 2.0 - 1.0, 1.0 - center_uv.y * 2.0);
    let page_center = view_center + vec2f(center_ndc.x, center_ndc.y / aspect) * (0.5 / viewer.zoom);
    let page_pixel = 1.0 / (resolution.x * viewer.zoom);
    let inside = (N1_BOX_HALF - N1_EDGE_INSET_PX * page_pixel)
        - max(abs(page_center.x - N1_BOX_CENTER.x), abs(page_center.y - N1_BOX_CENTER.y));
    // 只留一像素宽的静态过渡带，洞口边缘不至于硬成锯齿。
    let coverage = smoothstep(-0.5 * page_pixel, 0.5 * page_pixel, inside);
    if (!(coverage > 0.0)) { return N1_OUTSIDE; }

    // 房间坐标里洞口半边就是 1，所以视点横向位置是文稿偏移除以洞口半边；
    // 高度 1/(2 × 半边 × 缩放 × 半视角正切) 正好让纸面平面按纸张比例投影。
    let eye = vec3f((view_center.x - N1_BOX_CENTER.x) / N1_BOX_HALF,
        (view_center.y - N1_BOX_CENTER.y) / N1_BOX_HALF,
        N1_PAGE_Z + 1.0 / (2.0 * N1_BOX_HALF * viewer.zoom * half_tan));
    let direction = normalize(vec3f(ndc.x * half_tan, ndc.y * half_tan / aspect, -1.0));

    let max_bounces = u32(clamp(n1_param_bounces(), 1, 8));
    let radiance_sample = n1_trace(eye, direction, max_bounces, &state);

    // 原地模式：只读写本像素自己的单元，保存的是当前平均值而不是累加和。
    let index = n1_persist_index(position.xy);
    let previous = n1_persist_read(index).rgb;
    let mean = mix(previous, radiance_sample, 1.0 / f32(frame + 1u));
    n1_persist_write(index, vec4f(mean, 1.0));
    return mix(N1_OUTSIDE, vec4f(n1_display(mean), 1.0), coverage);
}
