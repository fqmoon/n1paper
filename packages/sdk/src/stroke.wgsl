// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

struct SceneUniforms {
    resolution: vec2f, // 画布的宽和高
};

struct Viewer {
    x: f32,
    y: f32,
    zoom: f32,
};

fn worldToView(pos: vec2f, viewer: Viewer) -> vec2f {
  let offset = vec2f(viewer.x, viewer.y);
  return (pos - offset) * viewer.zoom;
}

fn viewToWorld(pos: vec2f, viewer: Viewer) -> vec2f {
  let offset = vec2f(viewer.x, viewer.y);
  return pos / viewer.zoom + offset;
}

fn pixelWorldSize() -> f32 {
  return 1.0 / (scene.resolution.x * viewer.zoom);
}

// view space: origin at top-left, range is x=[0, 1] y=[0, -n]
fn viewToProj(pos: vec2f, aspect: f32) -> vec2f {
  return pos * vec2f(2f, 2f * aspect) + vec2f(-1f, 1f);
}

@group(1) @binding(0) var<uniform> scene: SceneUniforms;
@group(1) @binding(1) var<uniform> viewer: Viewer;
@group(0) @binding(0) var<storage, read> points: array<StrokePoint>;
@group(0) @binding(1) var<storage, read> strokes: array<Stroke>;
@group(0) @binding(2) var<uniform> stroke_cnt: u32;
@group(0) @binding(3) var<uniform> stroke_aabb: vec4f;
@group(0) @binding(4) var<uniform> timeline_pos: u32;

struct StrokePoint {
    x: f32,
    y: f32,
    z: f32,
    width: f32,
    color: u32,
    pressure: f32,
    tilt: f32,
    ori: f32,
    time: vec2<u32>,
};

struct Stroke {
    point_idx: u32,
    point_count: u32,
    aabb_min: vec2f,
    aabb_max: vec2f,
    created_at: u32,
    erased_at: u32,
};

fn nearestK(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let ap = p - a;
  let ab = b - a;

  let k = clamp(dot(ap, ab) / dot(ab, ab), 0.0, 1.0);
  return k;
}

fn getEllipticalRadius(d_dir: vec2f, w: f32, tilt: f32, ori: f32) -> f32 {
    if (tilt < 0.0 || ori < 0.0) {
        return w; // Circular brush fallback
    }

    // Calculate ellipse axes
    let w_major = w;
    // As tilt (altitudeAngle in radians) goes from 0 to pi/2, scale minor axis from 0.3 * w to w
    let w_minor = w * (0.3 + 0.7 * sin(tilt));

    let u = vec2f(cos(ori), sin(ori));
    let v = vec2f(-sin(ori), cos(ori));

    let cos_theta = dot(d_dir, u);
    let sin_theta = dot(d_dir, v);

    let invR2 = (cos_theta * cos_theta) / (w_major * w_major) + (sin_theta * sin_theta) / (w_minor * w_minor);
    return 1.0 / sqrt(invR2);
}

fn getVertex(aabb: vec4f, index: u32) -> vec2f {
    if (index == 0u) { return aabb.xy; }
    else if (index == 1u) { return aabb.zy; }
    else if (index == 2u) { return aabb.xw; }
    else if (index == 3u) { return aabb.zw; }
    else { return aabb.xy; }
}

@vertex
fn vs_main(@builtin(vertex_index) vertexIndex: u32) -> @builtin(position) vec4f {
    let aa = 0.5 * pixelWorldSize();
    let expandedAabb = stroke_aabb + vec4f(-aa, -aa, aa, aa);
    let worldPos = getVertex(expandedAabb, vertexIndex);
    let viewPos = worldToView(worldPos, viewer);
    let aspect = scene.resolution.x / scene.resolution.y;
    let projPos = viewToProj(viewPos, aspect);
    return vec4f(projPos, 0.0, 1.0);
}

fn unpackColor(color: u32) -> vec4f {
    let r = f32((color >> 24u) & 0xFFu) / 255.0;
    let g = f32((color >> 16u) & 0xFFu) / 255.0;
    let b = f32((color >> 8u) & 0xFFu) / 255.0;
    let a = f32(color & 0xFFu) / 255.0;
    return vec4f(r, g, b, a);
}

@fragment
fn fs_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let viewPos = position.xy / vec2f(scene.resolution.x, -scene.resolution.x);
  let worldPos = viewToWorld(viewPos, viewer);
  let aa = 0.5 * pixelWorldSize();
  
  var minDis = 9999999.0f;
  var finalColor = vec4f(1.0, 1.0, 1.0, 1.0);

  for(var s = stroke_cnt; s > 0u; s-=1){
    // 早期退出：如果像素已经确认在某个笔画内部，直接终止笔画遍历
    if (minDis <= -aa) {
        break;
    }
    
    let stroke = strokes[s - 1u];
    if (stroke.created_at == 0xFFFFFFFFu || stroke.created_at > timeline_pos || stroke.erased_at <= timeline_pos) {
        continue;
    }
    
    let p_min = stroke.aabb_min;
    let p_max = stroke.aabb_max;
    if (worldPos.x < p_min.x - aa || worldPos.x > p_max.x + aa || worldPos.y < p_min.y - aa || worldPos.y > p_max.y + aa) {
        continue;
    }

    if (stroke.point_count == 1u){ // point distance
        let point = points[stroke.point_idx];
        let q = vec2f(point.x, point.y);
        let dis = length(worldPos - q);
        var dis_rel = dis - point.width;
        
        if (point.tilt >= 0.0 && point.ori >= 0.0 && dis > 1e-6) {
            let d_dir = (worldPos - q) / dis;
            let R = getEllipticalRadius(d_dir, point.width, point.tilt, point.ori);
            dis_rel = dis - R;
        }
        
        if (dis_rel < minDis) {
            minDis = dis_rel;
            finalColor = unpackColor(point.color);
        }
    } else { // line distance
        let end_idx = stroke.point_idx + stroke.point_count - 1u;
        for(var i = stroke.point_idx; i < end_idx; i+=1){
            let p1 = vec2f(points[i].x, points[i].y);
            let p2 = vec2f(points[i+1].x, points[i+1].y);
            let w1 = points[i].width;
            let w2 = points[i+1].width;
            let max_w = max(w1, w2);
            
            // 加强局部剔除：线段级 AABB 筛除
            let seg_min = min(p1, p2) - vec2f(max_w + aa);
            let seg_max = max(p1, p2) + vec2f(max_w + aa);
            if (worldPos.x < seg_min.x || worldPos.x > seg_max.x || worldPos.y < seg_min.y || worldPos.y > seg_max.y) {
                continue;
            }
            
            let k = nearestK(worldPos, p1, p2);
            let q = mix(p1, p2, k);
            let w = mix(w1, w2, k);
            
            let dis = length(worldPos - q);
            var dis_rel = dis - w;
            
            let tilt = mix(points[i].tilt, points[i+1].tilt, k);
            let ori = mix(points[i].ori, points[i+1].ori, k);
            if (tilt >= 0.0 && ori >= 0.0 && dis > 1e-6) {
                let d_dir = (worldPos - q) / dis;
                let R = getEllipticalRadius(d_dir, w, tilt, ori);
                dis_rel = dis - R;
            }
            
            if (dis_rel < minDis) {
                minDis = dis_rel;
                let c1 = unpackColor(points[i].color);
                let c2 = unpackColor(points[i+1].color);
                finalColor = mix(c1, c2, k);
            }
            
            // 早期退出：如果该像素已在线段内部，停止当前笔画的其他线段遍历
            if (minDis <= -aa) {
                break;
            }
        }
    }
  }

  let coverage = 1.0 - smoothstep(-aa, aa, minDis);
  if (coverage <= 0.0) {
      discard;
  }
  return vec4f(finalColor.rgb, finalColor.a * coverage);
}
