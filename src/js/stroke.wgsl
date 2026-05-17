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
};

fn nearestK(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let ap = p - a;
  let ab = b - a;

  let k = clamp(dot(ap, ab) / dot(ab, ab), 0.0, 1.0);
  return k;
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
    let worldPos = getVertex(stroke_aabb, vertexIndex);
    let viewPos = worldToView(worldPos, viewer);
    let aspect = scene.resolution.x / scene.resolution.y;
    let projPos = viewToProj(viewPos, aspect);
    return vec4f(projPos, 0.0, 1.0);
}

@fragment
fn fs_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let viewPos = position.xy / vec2f(scene.resolution.x, -scene.resolution.x);
  let worldPos = viewToWorld(viewPos, viewer);
  
  var minDis = 9999999.0f;
  for(var s = 0u; s < stroke_cnt; s+=1){
    let stroke = strokes[s];
    
    let p_min = stroke.aabb_min;
    let p_max = stroke.aabb_max;
    if (worldPos.x < p_min.x || worldPos.x > p_max.x || worldPos.y < p_min.y || worldPos.y > p_max.y) {
        continue;
    }

    if (stroke.point_count == 1u){ // point distance
        let point = points[stroke.point_idx];
        let q = vec2f(point.x, point.y);
        minDis = min(minDis, length(q - worldPos));
    } else { // line distance
        let end_idx = stroke.point_idx + stroke.point_count - 1u;
        for(var i = stroke.point_idx; i < end_idx; i+=1){
            let p1 = vec2f(points[i].x, points[i].y);
            let p2 = vec2f(points[i+1].x, points[i+1].y);
            let k = nearestK(worldPos, p1, p2);
            let q = mix(p1, p2, k);
            let dis = length(q - worldPos);
            minDis = min(minDis, dis);
        }
    }
  }

  var color: f32;
  if(minDis < 0.01f) {color = 1.0f;}
  else {
    discard;
  }
  return vec4f(vec2f(color), 0f, 1f);
}
