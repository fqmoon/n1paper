// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)
//
// 层持久缓冲：康奈尔盒的渐进式路径追踪，盒内有一颗发光球。
// 每个像素用画布同尺寸的 vec4f 单元保存当前平均辐射亮度（rgb）和自己的样本计数（a 的位型）。
// 每帧采样一条随机路径，以 1/(count+1) 的权重并入平均值，收敛后画面不再变化。
// 像素缓冲原地读写。采样条件记在内存缓冲里，用 ping-pong 让所有像素读到上一份条件。
// 盒子嵌在纸面下面：纸面就是房间的敞口平面，视点永远停在纸面外侧，只能透过洞口看进房间。
// 相机挂在视口上：纸面与成像平面平行，洞口的投影因此严格等于纸张映射——平移带着盒子走，
// 缩放带着盒子变，视点相对洞口的偏移带来视差。视点离纸面的高度只由缩放和视角决定。
// 洞口以外的像素直接铺灰色，不进入路径追踪，也不读写持久缓冲。
// 累积推进依赖持续动画：暂停后冻结、恢复后从冻结处继续。
// 视口、视角、反弹、灯光或球变了，条件对不上，本像素按权重 1 重写；曝光只影响显示，不写入条件。
// 画布尺寸变化后像素缓冲是零，计数为 0，同样按权重 1 重算，不会把零值当成已有大量样本。
// 直接光用光源采样（NEE），只有相机射线直接命中光源时才累加自发光，避免重复计算。
// 房间只接受从内侧命中的墙面；洞口只放进盒内的射线，所以外表面永远不会露出来。
// 显示时先按最亮通道把亮度压回可显示区间，再按归一化后的比值还原色相，所以亮度压缩
// 不会改色：高亮处的颜色只会变亮、不会向白漂。
// 球的位置来自笔画：只认时间线上最后一条可见笔画的最后一个 Point，其余点一律忽略，
// 所以笔画本身不画出来，纯粹是位置输入；没有可见笔画时球停在房间中心。进行中的笔画
// 也在笔画缓冲的末尾，因此落笔拖动时球实时跟手。
// 球心始终被夹在房间内壁以内，所以球最多一半埋进墙里；两个盒子不做避让，球可以整个
// 陷进盒子里，因为盒子本来就是房间里的摆设。
// 球是第二盏灯：它参与光源采样，把自身的颜色打进房间，同时遮挡天花板灯；球面不反光，
// 命中它的路径直接结束。两盏灯共用同一个「灯光强度」参数，球的颜色由「球体颜色」参数给出。
// 球的位置或颜色写进失效条件。对不上时本像素丢掉旧平均，从这一条样本重新累积。

// 球体颜色只是色相与饱和度：显示时按最亮通道归一化后再压缩亮度，所以取色器里选什么色
// 就显示什么色，亮度交给「灯光强度」；默认用一个常见的中蓝。
/* @n1paper meta
title name="Cornell Box Path Tracer" name[zh-Hans]="康奈尔盒路径追踪" description="Embeds a Cornell box under the paper; the glowing ball inside follows the last point of the stroke, accumulating samples per pixel in layer persistent buffers to converge progressively to global illumination." description[zh-Hans]="在纸面下嵌一个康奈尔盒，盒里的发光球跟着笔画的最后一个点走，用层持久缓冲逐像素累积采样，渐进收敛出全局光照。"
n1_animation_continuous bool true
n1_persist_pixel vec4f canvas
n1_persist_memory vec4f 3
n1_param_exposure f32 1.0 min=0.2 max=4.0 label="Exposure" label[zh-Hans]="曝光"
n1_param_light f32 20.0 min=0.0 max=60.0 label="Light Intensity" label[zh-Hans]="灯光强度"
n1_param_ball_color color #0058FFFF control=color_picker label="Ball Color" label[zh-Hans]="球体颜色" description="Color of the glowing ball, which sets its hue and saturation; brightness shares Light Intensity with the ceiling light, and opacity takes no part." description[zh-Hans]="发光球的颜色，决定它的色相与饱和度；亮度与天花板灯共用「灯光强度」，不透明度不参与计算。"
n1_param_bounces i32 4 min=1 max=8 label="Bounces" label[zh-Hans]="反弹次数"
n1_param_fov f32 55 min=20 max=110 label="Field of View" label[zh-Hans]="视角" description="Horizontal field of view in degrees; smaller values move the eye farther from the paper and flatten the perspective." description[zh-Hans]="水平视场角，单位为度；数值越小，视点离纸面越远，透视越平缓。"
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

// 发光球缺省停在房间中心；半径取房间半宽的 15%，比长条盒子到中心的距离（约 0.173）小一点。
const N1_BALL_RADIUS: f32 = 0.15;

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

// 笔画只用来取位置：倒着找时间线上最后一条可见笔画，用它的最后一个 Point 当作球心。
// 笔画按写入顺序排列，进行中的笔画排在末尾，所以这个顺序天然就是“最后一个点”。
// 落点用洞口映射换算成房间坐标，球心夹在房间里（球本身允许一半埋进墙），缺省落在房间中心。
fn n1_ball_center() -> vec3f {
    let timeline = n1_timeline_position();
    var remaining = n1_stroke_count();
    loop {
        if (remaining == 0u) { break; }
        remaining -= 1u;
        let stroke = n1_stroke(remaining);
        let points = n1_stroke_point_count(stroke);
        if (points == 0u) { continue; }
        // 撤销与擦除通过时间线隐藏笔画，被隐藏的笔画不能决定球的位置。
        if (n1_stroke_created_at(stroke) > timeline) { continue; }
        if (n1_stroke_erased_at(stroke) <= timeline) { continue; }
        let last = n1_point(n1_stroke_point_begin(stroke) + points - 1u);
        let room = (last.position - N1_BOX_CENTER) / N1_BOX_HALF;
        // 只要求球心在房间里：落到墙外就夹到内壁，球可以一半埋进墙。
        let limit = vec2f(N1_ROOM_HALF);
        return vec3f(clamp(room, -limit, limit), 0.0);
    }
    return vec3f(0.0);
}

// 球的自发光颜色由参数给出，亮度跟着「灯光强度」走，所以两盏灯一起变强变弱。
fn n1_ball_emission() -> vec3f {
    return n1_param_ball_color().rgb * n1_param_light();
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

// 射线与球求交：只处理从球外命中，起点落在球内的射线不算命中。
fn n1_intersect_ball(origin: vec3f, direction: vec3f, center: vec3f, hit: ptr<function, N1Hit>) {
    let offset = origin - center;
    let half_b = dot(offset, direction);
    let radius2 = N1_BALL_RADIUS * N1_BALL_RADIUS;
    let discriminant = half_b * half_b - (dot(offset, offset) - radius2);
    if (!(discriminant > 0.0)) { return; }
    let t = -half_b - sqrt(discriminant);
    if (!(t > N1_RAY_EPS)) { return; }
    let point = origin + direction * t;
    // 球面不反光：反照率留空，自发光交给相机射线那一步累加。
    n1_consider(hit, t, point, (point - center) / N1_BALL_RADIUS, vec3f(0.0), n1_ball_emission());
}

fn n1_intersect_scene(origin: vec3f, direction: vec3f, center: vec3f) -> N1Hit {
    var hit = n1_miss();
    n1_intersect_room(origin, direction, &hit);
    n1_intersect_box(origin, direction, N1_TALL_CENTER, N1_TALL_HALF,
        N1_TALL_COS, N1_TALL_SIN, N1_BOX_WHITE, &hit);
    n1_intersect_box(origin, direction, N1_SHORT_CENTER, N1_SHORT_HALF,
        N1_SHORT_COS, N1_SHORT_SIN, N1_BOX_WHITE, &hit);
    n1_intersect_ball(origin, direction, center, &hit);
    return hit;
}

// 只保留反弹光线可用的遮挡测试：房间是凸的，从室内任一点到天花板灯的路上只有两个盒子可能挡住。
fn n1_occluded_boxes(origin: vec3f, direction: vec3f, max_distance: f32) -> bool {
    var hit = n1_miss();
    n1_intersect_box(origin, direction, N1_TALL_CENTER, N1_TALL_HALF,
        N1_TALL_COS, N1_TALL_SIN, vec3f(0.0), &hit);
    n1_intersect_box(origin, direction, N1_SHORT_CENTER, N1_SHORT_HALF,
        N1_SHORT_COS, N1_SHORT_SIN, vec3f(0.0), &hit);
    return hit.t < max_distance;
}

// 天花板灯的遮挡还要算上球：球挡光。
fn n1_occluded_ceiling_light(origin: vec3f, direction: vec3f, max_distance: f32,
    center: vec3f) -> bool {
    if (n1_occluded_boxes(origin, direction, max_distance)) { return true; }
    var hit = n1_miss();
    n1_intersect_ball(origin, direction, center, &hit);
    return hit.t < max_distance;
}

// 球可以被拖到内壁上，所以指向球的一段仍可能穿墙：贴墙时球有一半在墙里，
// 那一半不能把光投进房间。这里判断射线在 max_distance 之前是否穿过了房间的一面墙。
fn n1_occluded_wall(origin: vec3f, direction: vec3f, axis: u32, plane: f32,
    max_distance: f32) -> bool {
    var along = direction.z;
    var start = origin.z;
    if (axis == 0u) { along = direction.x; start = origin.x; }
    if (axis == 1u) { along = direction.y; start = origin.y; }
    if (along == 0.0) { return false; }
    let t = (plane - start) / along;
    if (!(t > N1_RAY_EPS) || !(t < max_distance)) { return false; }
    let point = origin + direction * t;
    var spread_u = point.y;
    var spread_v = point.x;
    if (axis == 0u) { spread_u = point.z; spread_v = point.y; }
    if (axis == 1u) { spread_u = point.x; spread_v = point.z; }
    return abs(spread_u) <= N1_ROOM_HALF && abs(spread_v) <= N1_ROOM_HALF;
}

// 球的光照遮挡：两个盒子与房间墙面。采样点就在球面上，不需要再测球自己；
// 球被拖出房间时靠墙面这一层挡住蓝光。
fn n1_occluded_ball_light(origin: vec3f, direction: vec3f, max_distance: f32) -> bool {
    if (n1_occluded_boxes(origin, direction, max_distance)) { return true; }
    return n1_occluded_wall(origin, direction, 0u, -N1_ROOM_HALF, max_distance)
        || n1_occluded_wall(origin, direction, 0u, N1_ROOM_HALF, max_distance)
        || n1_occluded_wall(origin, direction, 1u, -N1_ROOM_HALF, max_distance)
        || n1_occluded_wall(origin, direction, 1u, N1_ROOM_HALF, max_distance)
        || n1_occluded_wall(origin, direction, 2u, -N1_ROOM_HALF, max_distance);
}

// 光源采样：在灯面上取均匀点，返回该方向带来的辐射亮度（已含面积测度的换算）。
fn n1_sample_ceiling_light(position: vec3f, normal: vec3f, center: vec3f,
    state: ptr<function, u32>) -> vec3f {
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
    // 球也挡光，所以遮挡测试要算上它。
    if (n1_occluded_ceiling_light(position + normal * N1_RAY_EPS, direction, distance - N1_RAY_EPS, center)) {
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

// 球面光源采样：在着色点看到的整个圆锥内均匀取方向，对均匀发光的球没有方差。
fn n1_sample_ball_light(position: vec3f, normal: vec3f, center: vec3f,
    state: ptr<function, u32>) -> vec3f {
    let delta = center - position;
    let distance2 = dot(delta, delta);
    let radius2 = N1_BALL_RADIUS * N1_BALL_RADIUS;
    if (!(distance2 > radius2)) { return vec3f(0.0); }
    let distance = sqrt(distance2);
    let axis = delta / distance;
    let cos_max = sqrt(1.0 - radius2 / distance2);
    let u = n1_random2(state);
    let cos_theta = 1.0 - u.x * (1.0 - cos_max);
    let sin_theta = sqrt(max(0.0, 1.0 - cos_theta * cos_theta));
    let phi = 2.0 * N1_PI * u.y;
    let basis = n1_orthonormal_basis(axis);
    let direction = basis.tangent * (sin_theta * cos(phi))
        + basis.bitangent * (sin_theta * sin(phi)) + axis * cos_theta;
    let cos_surface = dot(normal, direction);
    // 背对着色点的方向拿不到能量，直接丢弃（采样 pdf 已包含在所有方向里，仍然无偏）。
    if (!(cos_surface > 0.0)) { return vec3f(0.0); }
    // 沿该方向最先碰到的是球面上的哪一点；盒子比它更近就挡住了球。
    let along_ball = distance * cos_theta - sqrt(max(0.0, radius2 - distance2 * sin_theta * sin_theta));
    if (n1_occluded_ball_light(position + normal * N1_RAY_EPS, direction, along_ball - N1_RAY_EPS)) {
        return vec3f(0.0);
    }
    // 均匀圆锥采样的 pdf 是 1/(2π(1 − cos_max))，与漫反射的 1/π 相消后只剩立体角。
    return n1_ball_emission() * (2.0 * N1_PI * (1.0 - cos_max)) * cos_surface;
}

// 余弦加权的半球采样：pdf = cos / π，因此后续吞吐量只需要乘以反照率。
fn n1_cosine_hemisphere(normal: vec3f, u: vec2f) -> vec3f {
    let radius = sqrt(u.x);
    let phi = 2.0 * N1_PI * u.y;
    let local = vec3f(radius * cos(phi), radius * sin(phi), sqrt(max(0.0, 1.0 - u.x)));
    let basis = n1_orthonormal_basis(normal);
    return normalize(basis.tangent * local.x + basis.bitangent * local.y + normal * local.z);
}

fn n1_trace(origin: vec3f, direction: vec3f, center: vec3f, max_bounces: u32,
    state: ptr<function, u32>) -> vec3f {
    var radiance = vec3f(0.0);
    var throughput = vec3f(1.0);
    var ray_origin = origin;
    var ray_direction = direction;
    for (var bounce = 0u; bounce < max_bounces; bounce++) {
        let hit = n1_intersect_scene(ray_origin, ray_direction, center);
        if (hit.t >= N1_RAY_MISS) {
            // 洞口只放进盒内的射线；边界漏网的射线与反弹出洞都按全黑处理。
            break;
        }
        // 只有相机射线直接看到灯面时才算自发光；之后的漫反射反弹交给光源采样，避免重复计一次。
        if (bounce == 0u) { radiance += throughput * hit.emission; }
        // 球面不反光：命中它就结束这条路径，不必再为非零反照率的表面采样。
        if (!any(hit.albedo > vec3f(0.0))) { break; }
        radiance += throughput * hit.albedo / N1_PI * (n1_sample_ceiling_light(hit.position, hit.normal, center, state)
            + n1_sample_ball_light(hit.position, hit.normal, center, state));
        if (bounce + 1u >= max_bounces) { break; }
        ray_direction = n1_cosine_hemisphere(hit.normal, n1_random2(state));
        throughput *= hit.albedo;
        ray_origin = hit.position + hit.normal * N1_RAY_EPS;
    }
    return radiance;
}

fn n1_display(radiance: vec3f) -> vec3f {
    let exposed = radiance * n1_param_exposure();
    // 亮度与色相分开压缩：只拿最亮的通道去走色调曲线得到幅度，逐通道的比值原样保留。
    // 若逐通道各自压缩再截断，主通道一过顶就把比值抹平，颜色会在浅色区瞬间变白。
    let peak = max(max(exposed.r, exposed.g), exposed.b);
    if (!(peak > 0.0)) { return vec3f(0.0); }
    // ACES 近似曲线，把高动态范围压回可显示区间。
    let mapped = (peak * (2.51 * peak + 0.03)) / (peak * (2.43 * peak + 0.59) + 0.14);
    let hue = exposed / peak;
    return pow(clamp(hue * clamp(mapped, 0.0, 1.0), vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2));
}

@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let resolution = n1_resolution();
    let viewer = n1_viewer();
    let aspect = resolution.x / max(resolution.y, 1.0);

    // 相机挂在视口上：视口中心的世界坐标就是视点的横向位置，
    // 离纸面的高度只由缩放与视角决定，于是洞口投影严格等于纸张映射。
    let fov = clamp(n1_param_fov(), 20.0, 110.0);
    let half_tan = tan(radians(fov) * 0.5);
    let view_center = vec2f(viewer.x + 0.5 / viewer.zoom, viewer.y - 0.5 / (aspect * viewer.zoom));
    let max_bounces = u32(clamp(n1_param_bounces(), 1, 8));
    let ball_center = n1_ball_center();
    let ball_color = n1_param_ball_color().rgb;
    // 会改变样本的输入。曝光不在这里：它只压缩显示，不改变路径。
    let condition0 = vec4f(viewer.x, viewer.y, viewer.zoom, fov);
    let condition1 = vec4f(n1_param_light(), f32(max_bounces), ball_center.x, ball_center.y);
    let condition2 = vec4f(ball_center.z, ball_color);
    // 只有左上角这一个调用写下一份条件，而且必须写在洞口外提前返回之前。
    // 内存缓冲是 ping-pong：这一写进下一半，本帧其余调用读到的仍是上一半。
    if (u32(position.x) == 0u && u32(position.y) == 0u) {
        n1_persist_memory_write(0u, condition0);
        n1_persist_memory_write(1u, condition1);
        n1_persist_memory_write(2u, condition2);
    }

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

    let index = n1_persist_pixel_index(position.xy);
    let stored = n1_persist_pixel_read(index);
    let count = bitcast<u32>(stored.a);
    let matches = all(n1_persist_memory_read(0u) == condition0)
        && all(n1_persist_memory_read(1u) == condition1)
        && all(n1_persist_memory_read(2u) == condition2);
    // 计数为 0 包括新分配的零缓冲。条件对不上则丢掉旧平均，不能把零辐射当成大量样本。
    let restart = count == 0u || !matches;
    let sample_index = select(count, 0u, restart);
    // 每帧给像素内位置一点抖动，累积起来相当于对像素做抗锯齿与软阴影采样。
    var state = n1_hash(u32(position.x) * 1973u + u32(position.y) * 9277u + sample_index * 26699u);
    let jitter = n1_random2(&state);
    let uv = (position.xy + jitter - vec2f(0.5)) / resolution;
    let ndc = vec2f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);

    // 房间坐标里洞口半边就是 1，所以视点横向位置是文稿偏移除以洞口半边；
    // 高度 1/(2 × 半边 × 缩放 × 半视角正切) 正好让纸面平面按纸张比例投影。
    let eye = vec3f((view_center.x - N1_BOX_CENTER.x) / N1_BOX_HALF,
        (view_center.y - N1_BOX_CENTER.y) / N1_BOX_HALF,
        N1_PAGE_Z + 1.0 / (2.0 * N1_BOX_HALF * viewer.zoom * half_tan));
    let direction = normalize(vec3f(ndc.x * half_tan, ndc.y * half_tan / aspect, -1.0));
    let radiance_sample = n1_trace(eye, direction, ball_center, max_bounces, &state);

    let next = select(count + 1u, 1u, restart);
    let mean = select(mix(stored.rgb, radiance_sample, 1.0 / f32(next)), radiance_sample, restart);
    n1_persist_pixel_write(index, vec4f(mean, bitcast<f32>(next)));
    return mix(N1_OUTSIDE, vec4f(n1_display(mean), 1.0), coverage);
}
