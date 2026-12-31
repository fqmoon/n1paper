// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

// 打砖块：固定竖屏场地叠在纸面上，触摸拖动球拍，抬手发球，五行砖块、三条命。
// 整局状态放在层持久内存里，只有 (0,0) 像素推进模拟，其余像素只读上一帧状态绘制，
// 因此画面永远比模拟晚一帧。场地按 CSS 像素等比缩放到画布内并留 8% 外边距，
// 逻辑尺寸、速度与判定都在 300x400 的逻辑单位里，与设备、视口、文稿缩放无关。
// 未激活图层时模拟冻结，只把状态原样写回；动画暂停或帧率 0 时没有重绘，游戏随之冻结。
// 图层照常接受笔画，落笔才能拿到接触点；每拖动一次会留下一条不渲染的真实笔画。
// 球初始停在球拍上不动，一次接触结束（抬手）即发球，所以上一帧的输入动作要存进状态。
// 球拍不瞬移贴着接触点，而是按最大速度与加速度追随目标位置，按帧时长推进。
// 丢一命后球回到球拍上、球拍不回中；三条命用完或砖块清空都整盘重置。
/* @n1paper meta
title name="Breakout" name[zh-Hans]="打砖块" description="A small breakout on a fixed portrait field: touch and drag to move the paddle, lift your finger to launch the ball; five rows of bricks and three lives, and the board resets when the bricks or the lives run out." description[zh-Hans]="固定竖屏场地上的小号打砖块：触摸拖动移动球拍，抬手发出球；五行砖块、三条命，砖块清空或命数用完就重置一盘。"
n1_animation_continuous bool true
n1_persist_memory vec4u 4
*/

const FIELD_W: f32 = 300.0;
const FIELD_H: f32 = 400.0;
const FIELD_MARGIN: f32 = 0.08;

const BRICK_COLS: u32 = 8u;
const BRICK_ROWS: u32 = 5u;
const BRICK_COUNT: u32 = 40u;
const BRICK_LEFT: f32 = 14.0;
const BRICK_TOP: f32 = 44.0;
const BRICK_GAP: f32 = 4.0;
const BRICK_HEIGHT: f32 = 14.0;
// (300 - 2 * 14 - 7 * 4) / 8
const BRICK_WIDTH: f32 = 30.5;
const BRICK_ROUNDING: f32 = 3.0;

const LIVES_START: u32 = 3u;
const LIVES_X: f32 = 21.0;
const LIVES_Y: f32 = 22.0;
const LIVES_STEP: f32 = 14.0;
const LIVES_RADIUS: f32 = 4.5;

const PADDLE_Y: f32 = 372.0;
const PADDLE_HALF_W: f32 = 26.0;
const PADDLE_HALF_H: f32 = 4.0;
const PADDLE_TOP: f32 = PADDLE_Y - PADDLE_HALF_H;
// 命中偏移线性映射到 ±60 度。
const PADDLE_ANGLE_LIMIT: f32 = 1.0471976;
// 追随目标位置的速度与加速度上限，逻辑单位每秒、每秒平方；只影响手感。
const PADDLE_MAX_SPEED: f32 = 900.0;
const PADDLE_ACCEL: f32 = 6000.0;

const BALL_RADIUS: f32 = 5.0;
const BALL_SPEED: f32 = 260.0;
const LAUNCH_COS: f32 = 0.70710678;

// 超过这个间隔按停顿处理：整帧丢弃且锚点照常前移，避免切后台回来球瞬移。
// 上限要容得下最低可播档 15 fps 的一帧（约 67 毫秒），否则每帧都被判成停顿。
const FRAME_LIMIT_US: u32 = 200000u;
const STATE_PROTOCOL: u32 = 1u;
const FLAG_ATTACHED: u32 = 1u;
const FLAG_LAUNCH_RIGHT: u32 = 2u;

// 内存表：0 协议/时刻/命数/标志，1 球拍位置/上一帧动作/球拍速度，2 球位置与速度，3 砖块位图。
struct GameState {
    protocol: u32,
    lastTimeLow: u32,
    lives: u32,
    flags: u32,
    paddleX: f32,
    paddleVx: f32,
    prevAction: u32,
    ballX: f32,
    ballY: f32,
    ballVx: f32,
    ballVy: f32,
    bricksLo: u32,
    bricksHi: u32,
};

fn read_state() -> GameState {
    let a = n1_persist_memory_read(0u);
    let b = n1_persist_memory_read(1u);
    let c = n1_persist_memory_read(2u);
    let d = n1_persist_memory_read(3u);
    var state: GameState;
    state.protocol = a.x;
    state.lastTimeLow = a.y;
    state.lives = a.z;
    state.flags = a.w;
    state.paddleX = bitcast<f32>(b.x);
    state.prevAction = b.y;
    state.paddleVx = bitcast<f32>(b.z);
    state.ballX = bitcast<f32>(c.x);
    state.ballY = bitcast<f32>(c.y);
    state.ballVx = bitcast<f32>(c.z);
    state.ballVy = bitcast<f32>(c.w);
    state.bricksLo = d.x;
    state.bricksHi = d.y;
    return state;
}

fn write_state(state: GameState) {
    n1_persist_memory_write(0u, vec4u(state.protocol, state.lastTimeLow, state.lives, state.flags));
    n1_persist_memory_write(1u, vec4u(
        bitcast<u32>(state.paddleX),
        state.prevAction,
        bitcast<u32>(state.paddleVx),
        0u,
    ));
    n1_persist_memory_write(2u, vec4u(
        bitcast<u32>(state.ballX),
        bitcast<u32>(state.ballY),
        bitcast<u32>(state.ballVx),
        bitcast<u32>(state.ballVy),
    ));
    n1_persist_memory_write(3u, vec4u(state.bricksLo, state.bricksHi, 0u, 0u));
}

fn rest_y() -> f32 {
    return PADDLE_TOP - BALL_RADIUS;
}

fn fresh_state(lastTimeLow: u32, prevAction: u32) -> GameState {
    var state: GameState;
    state.protocol = STATE_PROTOCOL;
    state.lastTimeLow = lastTimeLow;
    state.lives = LIVES_START;
    // 停在球拍上，第一次发球朝左。
    state.flags = FLAG_ATTACHED;
    state.paddleX = FIELD_W * 0.5;
    state.paddleVx = 0.0;
    state.prevAction = prevAction;
    state.ballX = state.paddleX;
    state.ballY = rest_y();
    state.ballVx = 0.0;
    state.ballVy = 0.0;
    state.bricksLo = 0xFFFFFFFFu;
    state.bricksHi = 0xFFu;
    return state;
}

fn brick_half() -> vec2f {
    return vec2f(BRICK_WIDTH * 0.5, BRICK_HEIGHT * 0.5);
}

fn brick_center(index: u32) -> vec2f {
    let col = index % BRICK_COLS;
    let row = index / BRICK_COLS;
    return vec2f(
        BRICK_LEFT + f32(col) * (BRICK_WIDTH + BRICK_GAP) + BRICK_WIDTH * 0.5,
        BRICK_TOP + f32(row) * (BRICK_HEIGHT + BRICK_GAP) + BRICK_HEIGHT * 0.5,
    );
}

fn brick_active(state: GameState, index: u32) -> bool {
    if (index < 32u) {
        return ((state.bricksLo >> index) & 1u) != 0u;
    }
    return ((state.bricksHi >> (index - 32u)) & 1u) != 0u;
}

fn clear_brick(state: ptr<function, GameState>, index: u32) {
    if (index < 32u) {
        (*state).bricksLo = (*state).bricksLo & ~(1u << index);
    } else {
        (*state).bricksHi = (*state).bricksHi & ~(1u << (index - 32u));
    }
}

// 圆与轴对齐矩形的接触：法线指向球心一侧，推出点把球放到刚好相切的位置。
struct Contact {
    hit: bool,
    normal: vec2f,
    depth: f32,
    pushed: vec2f,
};

fn circle_box_contact(point: vec2f, center: vec2f, half: vec2f, radius: f32) -> Contact {
    var contact: Contact;
    contact.hit = false;
    contact.normal = vec2f(0.0, 0.0);
    contact.depth = 0.0;
    contact.pushed = point;

    let nearest = clamp(point, center - half, center + half);
    let delta = point - nearest;
    let distance2 = dot(delta, delta);
    if (distance2 >= radius * radius) { return contact; }

    contact.hit = true;
    if (distance2 > 1e-6) {
        let distance = sqrt(distance2);
        contact.normal = delta / distance;
        contact.depth = radius - distance;
        contact.pushed = nearest + contact.normal * radius;
    } else {
        // 球心已经落进矩形内部：按最浅的一条边往外推。
        let dx = point.x - center.x;
        let dy = point.y - center.y;
        if (half.x - abs(dx) < half.y - abs(dy)) {
            contact.normal = vec2f(select(-1.0, 1.0, dx > 0.0), 0.0);
            contact.depth = radius + half.x - abs(dx);
            contact.pushed = vec2f(center.x + contact.normal.x * (half.x + radius), point.y);
        } else {
            contact.normal = vec2f(0.0, select(-1.0, 1.0, dy > 0.0));
            contact.depth = radius + half.y - abs(dy);
            contact.pushed = vec2f(point.x, center.y + contact.normal.y * (half.y + radius));
        }
    }
    return contact;
}

fn reflect_speed(velocity: vec2f, normal: vec2f) -> vec2f {
    let incoming = velocity - 2.0 * dot(velocity, normal) * normal;
    return incoming / max(length(incoming), 1e-4) * BALL_SPEED;
}

// 球拍按速度与加速度追随接触点，按帧时长推进；抬手即停。
fn update_paddle(state: ptr<function, GameState>, dt: f32, contact: bool, targetX: f32) {
    if (dt <= 0.0) { return; }
    if (!contact) {
        (*state).paddleVx = 0.0;
        return;
    }
    let minX = PADDLE_HALF_W;
    let maxX = FIELD_W - PADDLE_HALF_W;
    let goalX = clamp(targetX, minX, maxX);
    let dx = goalX - (*state).paddleX;
    var desired = 0.0;
    if (dx != 0.0) {
        // 按制动距离减速，避免在目标附近来回抖动。
        let speed = min(PADDLE_MAX_SPEED, sqrt(2.0 * PADDLE_ACCEL * abs(dx)));
        desired = select(-speed, speed, dx > 0.0);
    }
    let maxDelta = PADDLE_ACCEL * dt;
    var velocity = (*state).paddleVx + clamp(desired - (*state).paddleVx, -maxDelta, maxDelta);
    var x = (*state).paddleX + velocity * dt;
    if (dx == 0.0 || (dx > 0.0 && x >= goalX) || (dx < 0.0 && x <= goalX)) {
        x = goalX;
        velocity = 0.0;
    }
    if (x < minX) { x = minX; velocity = max(velocity, 0.0); }
    if (x > maxX) { x = maxX; velocity = min(velocity, 0.0); }
    (*state).paddleX = x;
    (*state).paddleVx = velocity;
}

// 一帧只由 (0,0) 像素推进；子步内依次处理墙、球拍、砖块与出界。
fn advance_ball(state: ptr<function, GameState>, dt: f32) {
    let speed = max(length(vec2f((*state).ballVx, (*state).ballVy)), 1.0);
    let steps = clamp(u32(ceil(speed * dt / (BALL_RADIUS * 0.5))), 1u, 64u);
    let h = dt / f32(steps);
    let half = brick_half();
    let paddleHalf = vec2f(PADDLE_HALF_W, PADDLE_HALF_H);
    for (var step = 0u; step < steps; step++) {
        var x = (*state).ballX + (*state).ballVx * h;
        var y = (*state).ballY + (*state).ballVy * h;
        var vx = (*state).ballVx;
        var vy = (*state).ballVy;

        if (x - BALL_RADIUS < 0.0) { x = BALL_RADIUS; vx = abs(vx); }
        if (x + BALL_RADIUS > FIELD_W) { x = FIELD_W - BALL_RADIUS; vx = -abs(vx); }
        if (y - BALL_RADIUS < 0.0) { y = BALL_RADIUS; vy = abs(vy); }

        let paddleCenter = vec2f((*state).paddleX, PADDLE_Y);
        let paddleHit = circle_box_contact(vec2f(x, y), paddleCenter, paddleHalf, BALL_RADIUS);
        if (paddleHit.hit) {
            let incoming = vec2f(vx, vy);
            if (dot(incoming, paddleHit.normal) < 0.0) {
                if (paddleHit.normal.y < -0.5) {
                    // 顶面：按命中偏移映射出射角。
                    let offset = clamp((x - (*state).paddleX) / PADDLE_HALF_W, -1.0, 1.0);
                    let angle = offset * PADDLE_ANGLE_LIMIT;
                    vx = BALL_SPEED * sin(angle);
                    vy = -BALL_SPEED * cos(angle);
                } else {
                    let scaled = reflect_speed(incoming, paddleHit.normal);
                    vx = scaled.x;
                    vy = scaled.y;
                }
            }
            x = paddleHit.pushed.x;
            y = paddleHit.pushed.y;
        }

        // 一个子步可能同时贴到相邻几块砖：都消去，只按最深的一处反射一次。
        var hitBrick = false;
        var hitDepth = 0.0;
        var hitNormal = vec2f(0.0, 1.0);
        var hitPush = vec2f(x, y);
        for (var index = 0u; index < BRICK_COUNT; index++) {
            if (!brick_active(*state, index)) { continue; }
            let contact = circle_box_contact(vec2f(x, y), brick_center(index), half, BALL_RADIUS);
            if (!contact.hit) { continue; }
            clear_brick(state, index);
            if (!hitBrick || contact.depth > hitDepth) {
                hitBrick = true;
                hitDepth = contact.depth;
                hitNormal = contact.normal;
                hitPush = contact.pushed;
            }
        }
        if (hitBrick) {
            let incoming = vec2f(vx, vy);
            if (dot(incoming, hitNormal) < 0.0) {
                let scaled = reflect_speed(incoming, hitNormal);
                vx = scaled.x;
                vy = scaled.y;
            }
            x = hitPush.x;
            y = hitPush.y;
        }

        if (y - BALL_RADIUS > FIELD_H) {
            (*state).ballVx = 0.0;
            (*state).ballVy = 0.0;
            (*state).lives -= 1u;
            if ((*state).lives == 0u) {
                *state = fresh_state((*state).lastTimeLow, (*state).prevAction);
            } else {
                // 球回到球拍上，球拍停在原地等下一次抬手发球。
                (*state).flags = (*state).flags | FLAG_ATTACHED;
                (*state).ballX = (*state).paddleX;
                (*state).ballY = rest_y();
            }
            return;
        }

        (*state).ballX = x;
        (*state).ballY = y;
        (*state).ballVx = vx;
        (*state).ballVy = vy;

        if (((*state).bricksLo | (*state).bricksHi) == 0u) {
            *state = fresh_state((*state).lastTimeLow, (*state).prevAction);
            return;
        }
    }
}

fn update_state(pointer: N1Pointer, nowLow: u32, layerActive: bool, logicalPointer: vec2f) {
    var state = read_state();
    if (state.protocol != STATE_PROTOCOL) {
        write_state(fresh_state(nowLow, pointer.action));
        return;
    }
    if (!layerActive) {
        // 冻结：状态原样写回，只让时刻跟着走，恢复后帧时长落进上限规则。
        state.lastTimeLow = nowLow;
        write_state(state);
        return;
    }

    let elapsed = nowLow - state.lastTimeLow;
    var dt = 0.0;
    if (elapsed <= FRAME_LIMIT_US) { dt = f32(elapsed) * 1e-6; }
    state.lastTimeLow = nowLow;

    let action = pointer.action;
    update_paddle(&state, dt, action == N1_ACTION_CONTACT, logicalPointer.x);

    let attached = (state.flags & FLAG_ATTACHED) != 0u;
    if (attached) {
        state.ballX = state.paddleX;
        state.ballY = rest_y();
        if (state.prevAction == N1_ACTION_CONTACT && action != N1_ACTION_CONTACT) {
            let right = (state.flags & FLAG_LAUNCH_RIGHT) != 0u;
            let direction = select(-1.0, 1.0, right);
            state.ballVx = direction * BALL_SPEED * LAUNCH_COS;
            state.ballVy = -BALL_SPEED * LAUNCH_COS;
            // 脱手并把下一次发球方向翻转。
            state.flags = (state.flags & FLAG_LAUNCH_RIGHT) ^ FLAG_LAUNCH_RIGHT;
        }
    }

    if ((state.flags & FLAG_ATTACHED) == 0u && dt > 0.0) {
        advance_ball(&state, dt);
    }

    state.prevAction = action;
    write_state(state);
}

fn is_table_owner(pixel: vec4f) -> bool {
    return u32(pixel.x) == 0u && u32(pixel.y) == 0u;
}

fn sd_round_rect(point: vec2f, center: vec2f, half: vec2f, rounding: f32) -> f32 {
    let q = abs(point - center) - (half - vec2f(rounding, rounding));
    return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - rounding;
}

fn coverage_of(distance: f32, aa: f32) -> f32 {
    return clamp(0.5 - distance / max(aa, 1e-5), 0.0, 1.0);
}

fn paint(color: vec3f, alpha: f32, coverage: f32, destination: vec4f) -> vec4f {
    let a = clamp(alpha * coverage, 0.0, 1.0);
    return vec4f(color * a, a) + destination * (1.0 - a);
}

fn brick_color(row: u32) -> vec3f {
    switch (row) {
        case 0u: { return vec3f(0.886, 0.314, 0.235); }
        case 1u: { return vec3f(0.933, 0.541, 0.204); }
        case 2u: { return vec3f(0.910, 0.757, 0.282); }
        case 3u: { return vec3f(0.345, 0.745, 0.447); }
        default: { return vec3f(0.290, 0.647, 0.863); }
    }
}

@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let resolution = max(n1_resolution(), vec2f(1.0));
    let css_resolution = max(n1_css_resolution(), vec2f(1.0));
    let css_per_render = css_resolution / resolution;
    let field_scale = max(min(
        css_resolution.x * (1.0 - 2.0 * FIELD_MARGIN) / FIELD_W,
        css_resolution.y * (1.0 - 2.0 * FIELD_MARGIN) / FIELD_H,
    ), 1e-4);
    let origin_css = (css_resolution - vec2f(FIELD_W, FIELD_H) * field_scale) * 0.5;
    let point = (position.xy * css_per_render - origin_css) / field_scale;
    let aa = css_per_render.x / field_scale;

    let pointer = n1_pointer();
    let pointerPoint = (pointer.position * css_per_render - origin_css) / field_scale;
    if (is_table_owner(position)) {
        update_state(pointer, n1_animation_time().x, n1_layer_is_active(), pointerPoint);
    }

    var result = n1_previous_color(position.xy);

    let field_distance = sd_round_rect(
        point,
        vec2f(FIELD_W, FIELD_H) * 0.5,
        vec2f(FIELD_W, FIELD_H) * 0.5,
        0.0,
    );
    let field_coverage = coverage_of(field_distance, aa);
    if (field_coverage <= 0.0) { return result; }

    // 首次分配的这一帧读不到刚写下的状态，按初始局面绘制，模板卡与开场不会空白。
    var state = read_state();
    if (state.protocol != STATE_PROTOCOL) { state = fresh_state(0u, N1_ACTION_NONE); }
    result = paint(vec3f(0.086, 0.098, 0.129), 0.88, field_coverage, result);

    for (var life = 0u; life < LIVES_START; life++) {
        if (life >= state.lives) { break; }
        let center = vec2f(LIVES_X + f32(life) * LIVES_STEP, LIVES_Y);
        let distance = length(point - center) - LIVES_RADIUS;
        result = paint(vec3f(0.949, 0.957, 0.973), 0.92, coverage_of(distance, aa), result);
    }

    let half = brick_half();
    for (var index = 0u; index < BRICK_COUNT; index++) {
        if (!brick_active(state, index)) { continue; }
        let distance = sd_round_rect(point, brick_center(index), half, BRICK_ROUNDING);
        if (distance > aa) { continue; }
        result = paint(brick_color(index / BRICK_COLS), 1.0, coverage_of(distance, aa), result);
    }

    let paddle_distance = sd_round_rect(
        point,
        vec2f(state.paddleX, PADDLE_Y),
        vec2f(PADDLE_HALF_W, PADDLE_HALF_H),
        PADDLE_HALF_H,
    );
    result = paint(vec3f(0.906, 0.925, 0.953), 1.0, coverage_of(paddle_distance, aa), result);

    let ball_distance = length(point - vec2f(state.ballX, state.ballY)) - BALL_RADIUS;
    result = paint(vec3f(1.0, 0.976, 0.941), 1.0, coverage_of(ball_distance, aa), result);

    return result;
}
