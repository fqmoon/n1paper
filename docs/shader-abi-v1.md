[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Shader ABI v1

Shader ABI v1 是 BrushMaterial WGSL module 与 n1paper renderer 间受支持的接口。Material 提供含 `n1_vertex_main` 与 `n1_fragment_main` 的完整 WGSL module；编译时 n1paper 会在其前导 WGSL directive 之后插入私有 runtime。

## Pipeline 契约

renderer 以 `triangle-strip` topology 调用 `draw(4, 1)`。module 必须定义：

```wgsl
@vertex fn n1_vertex_main(...)
@fragment fn n1_fragment_main(...)
```

shader 自行控制 vertex-to-fragment varying、raster bounds、stroke 解释、SDF、anti-aliasing、discard 和最终像素输出。它不能选择 topology、vertex count、compute work、texture、Layer 输入、previous-frame 输入，也不能使用受支持的额外 bind group。

组合器保留前导 WGSL directive，并将组合后 module 的 compiler diagnostic 映射回用户源码行。来自注入 runtime 的 diagnostic 会标记为 Shader ABI runtime diagnostic。

## 公共声明

```wgsl
struct N1Bounds { min: vec2f, max: vec2f }
struct N1Point {
  position: vec3f, width: f32, pressure: f32, tilt: f32,
  orientation: f32, color: vec4f, time: vec2<u32>,
}
struct N1Stroke { index: u32 }
struct N1Viewer { x: f32, y: f32, zoom: f32 }

fn n1_point_count() -> u32;
fn n1_point(index: u32) -> N1Point;
fn n1_stroke_count() -> u32;
fn n1_stroke(index: u32) -> N1Stroke;
fn n1_stroke_point_begin(stroke: N1Stroke) -> u32;
fn n1_stroke_point_count(stroke: N1Stroke) -> u32;
fn n1_stroke_bounds(stroke: N1Stroke) -> N1Bounds;
fn n1_stroke_created_at(stroke: N1Stroke) -> u32;
fn n1_stroke_erased_at(stroke: N1Stroke) -> u32;
fn n1_draw_bounds() -> N1Bounds;
fn n1_timeline_position() -> u32;
fn n1_resolution() -> vec2f;
fn n1_viewer() -> N1Viewer;
```

accessor 的 index 仅在各自 count 的范围内有效。传给 stroke accessor 的 `N1Stroke` 必须来自有效的 `n1_stroke(index)` 调用。范围外访问不具有 ABI 定义的行为。

## 数据与拓扑语义

坐标和 bounds 使用 world unit。`position.z` 保留 point 数据，但 v1 未赋予 renderer 语义。`width` 是 world unit 中的 brush radius。`pressure` 是宿主输入压力，常规范围为 0 至 1；负值表示设备未提供 pressure。`tilt` 与 `orientation` 使用 radian；负值表示未提供，内置 shader 会使用 circular-brush fallback。

`color` 是非 premultiplied RGBA，使用归一化至 0 至 1 的 sRGB 分量。`time.x` 为无符号 64-bit sample timestamp 的低 32 bit，`time.y` 为高 32 bit；timestamp 的单位为宿主提供的 millisecond。

Stroke 与 Point index 在逻辑上连续。每个 Stroke 对应一个连续 Point range，range 内 Point 顺序与采样顺序一致。逻辑 index 不承诺 GPU byte address 或 storage layout。

Timeline 值表示有序逻辑历史位置。每一个有限 timeline position 都小于 runtime 的无限时间表示。无限的 created time 表示该 Stroke 在当前逻辑历史中尚未创建；无限的 erased time 表示其不会被擦除。因此用户无需识别 sentinel，即可实现通常的 visibility：

```wgsl
let visible = n1_stroke_created_at(stroke) <= n1_timeline_position()
  && n1_timeline_position() < n1_stroke_erased_at(stroke);
```

`n1_stroke_bounds` 表示该 Stroke 的 Point bounds。`n1_draw_bounds` 是当前 draw 的宿主建议 bounds，只用于 rasterization 建议，不构成 clipping；shader 可忽略或扩展它。空 draw 的 bounds 为 `(0, 0)` 至 `(0, 0)`。

`n1_resolution` 是 render target 的像素尺寸。`n1_viewer` 返回 viewer 的 world-space 原点 `x`、`y` 及 `zoom`。View space 原点在左上；正 world Y 映射到负 view Y。Material 可结合这些数据自行计算 world、view 与 WebGPU clip coordinate 之间的转换，以及一个水平 render-target pixel 对应的 world unit 大小。

## 兼容性边界

仅以上声明属于受支持 ABI。bind group、binding、storage variable、uniform、packing、alignment、viewer 的 GPU 存储表示与 lifecycle 编码均为私有实现细节。

私有 runtime 使用 `n1_internal_*` namespace。WGSL 禁止以两个 `_` 开头的 identifier，因此原先设想的 `__n1_*` 不能出现在合法 WGSL module 中。WGSL 只有一个 module scope，这不是安全边界：用户可以主动依赖私有声明或自行声明 raw binding，但这些 source 不受支持，并可能在任何版本停止编译或改变行为。runtime 会对用户源码中的 `n1_internal_*`、`__n1_*`、`@group`、`@binding` 输出非阻断 warning，且忽略 comment。

`N1*`、`n1_*` 与 `n1_internal_*` 是 ABI 与 runtime 保留命名空间。

## 持久化

使用 v1 ABI 的 Material 持久化为：

```ts
{ type: 'wgsl', version: 2, shaderApiVersion: 1, shaderSource: string }
```

`version` 是 Material file schema version；`shaderApiVersion` 是 WGSL ABI version。Material schema v1 因保存了没有 ABI version 的 raw-binding WGSL，现被有意拒绝导入。
