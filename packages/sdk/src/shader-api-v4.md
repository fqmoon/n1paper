[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Shader API v4

Shader API v4 是编写 n1paper BrushMaterial WGSL 的公开接口。Shader module 必须提供 `n1_vertex_main` vertex entry point 和 `n1_fragment_main` fragment entry point。v4 不承诺与旧 Shader API source 兼容；旧 Material schema 会被拒绝导入。文件中声明的 `shaderApiVersion` 与 runtime v4 不一致时，导入会报告 warning，并仍按 v4 尝试编译 source；这不构成 source 自动迁移或 ABI 兼容承诺。

所有坐标与 bounds 均使用 world unit。API 中的 index 仅在相应 `count` 返回的范围内有效。

## Entry points

```wgsl
@vertex fn n1_vertex_main(...)
@fragment fn n1_fragment_main(...)
```

- `n1_vertex_main`：每次 stroke draw 的 vertex entry point。负责计算 raster bounds、vertex-to-fragment varying 与 clip coordinate。
- `n1_fragment_main`：对应的 fragment entry point。负责 stroke 解释、SDF、anti-aliasing、discard 和最终像素输出。

两者的参数、返回类型和 varying 由 Shader 自行定义，但必须符合 WGSL 的 vertex 与 fragment stage 规则。

## 数据类型

```wgsl
struct N1Bounds { min: vec2f, max: vec2f }
```

- `min`：bounds 的最小 world coordinate。
- `max`：bounds 的最大 world coordinate。

```wgsl
struct N1Point {
  position: vec2f, referenceRadius: f32, pressure: f32, tilt: f32,
  orientation: f32, color: vec4f, time: vec2<u32>, viewportSpeed: f32,
}
```

- `position`：采样点的二维 world position。
- `referenceRadius`：输入时由 Host 计算好的默认圆形几何最终半径，单位为 world unit；同时用于 Stroke bounds 与 CPU eraser 的参考半径。自定义 Material 仍可渲染到该半径之外。
- `pressure`：原始宿主输入压力。有效值必须是有限 `[0, 1]` 数；`-1` 表示未提供。公共 API 与 Layer 输入边界拒绝 NaN、无穷值、大于 `1` 或除 `-1` 外的负数。该字段仍通过 ABI 提供给自定义 Shader。
- `tilt`、`orientation`：原样保存的方向输入，单位为 radian；缺失值为负数。默认几何忽略它们且始终使用圆形截面；自定义 Shader 仍可读取。
- `color`：non-premultiplied RGBA，分量为 `0` 至 `1` 的 sRGB 值。该数据仍随 Point 持久化并暴露给自定义 Shader；当前默认与内置 Shader 不再以它决定显示颜色。
- `time`：无符号 64-bit sample timestamp 的低、高 32 bit；其语义为 Unix epoch 起的整数 microsecond。
- `viewportSpeed`：该 Point 相对于前一个 Point 的入段速度，单位为 viewport-width / second。它是采样时存储的原始值，不得由 Shader 使用当前 Viewer、world position 或 timestamp 重新推导；默认几何不读取该字段，但自定义 Shader 仍可读取。直接 WASM 输入可能包含非有限值。第一个 Point 没有前一点，其 `viewportSpeed` 为 `0`。

```wgsl
struct N1Stroke { index: u32 }
```

- `index`：Stroke 的逻辑 index。只应使用 `n1_stroke` 返回的值调用接受 `N1Stroke` 的 accessor。

```wgsl
struct N1Viewer { x: f32, y: f32, zoom: f32 }
```

- `x`、`y`：viewer 的 world-space origin。
- `zoom`：viewer zoom。

View space 的原点在左上，正 world Y 映射至负 view Y。

## 默认 Material 的宽度规则

默认圆形几何的最终半径在 Host 写入 Point 时计算，并保存在 `referenceRadius`。默认 Material 对单点使用 `length(world_position - point.position) - point.referenceRadius`；对线段先求中心线最近参数 `k`，再线性插值中心与端点 `referenceRadius`，并计算 `length(world_position - center) - radius`。默认几何完全忽略 `pressure`、`viewportSpeed`、`tilt` 与 `orientation`。自定义 Material 仍可读取这些原始字段并选择独立解释方式。

Host 使用 `radius = baseWidth × pressureFactor × speedFactor`：缺失 pressure（`-1`）的因子为 `1`，有效 pressure 的因子为 `0.4 + 0.6 × pressure`。计算时速度规范化为 `[0, 7]`：NaN、`-Infinity` 和负值映射为 `0`；`+Infinity` 和大于 `7` 的值映射为 `7`。`speedFactor = max(0.3, 1 - normalizedViewportSpeed × 0.1)`。原始 `viewportSpeed` 仍原样保存在 Point 中，ABI 不变。

## 临时兼容债务

此次语义调整不升级 PNTS 数据版本或 Shader API 版本，也不改变 Point 的 48-byte stride、codec layout 或 Shader ABI 字段布局。旧 PNTS 文件中按旧含义保存的 base/reference radius，以及旧 Shader API v4 源码，都会被新运行时静默按新的最终 `referenceRadius` 语义解释；旧 Shader 可能因此重复应用 pressure/speed 因子。没有迁移或旧 Shader 兼容保证，这是已接受的临时债务，后续需单独决定如何处理。

## Point 与 Stroke

```wgsl
fn n1_point(index: u32) -> N1Point;
fn n1_stroke_count() -> u32;
fn n1_stroke(index: u32) -> N1Stroke;
```

- `n1_point`：返回指定逻辑 index 的 Point。
- `n1_stroke_count`：返回可访问 Stroke 数量。
- `n1_stroke`：返回指定逻辑 index 的 Stroke handle。

Stroke 与 Point index 在逻辑上连续。每个 Stroke 对应一个连续 Point range，range 内 Point 顺序与采样顺序一致。逻辑 index 不代表 GPU byte address 或 storage layout。

```wgsl
fn n1_stroke_point_begin(stroke: N1Stroke) -> u32;
fn n1_stroke_point_count(stroke: N1Stroke) -> u32;
fn n1_stroke_bounds(stroke: N1Stroke) -> N1Bounds;
```

- `n1_stroke_point_begin`：返回 Stroke 的连续 Point range 起点。
- `n1_stroke_point_count`：返回 Stroke 的连续 Point 数量。
- `n1_stroke_bounds`：返回宿主按各 Point 最终 `referenceRadius` 建立的 reference bounds。默认 Material 可用它作 early culling。自定义 Material 若会渲染到该 bounds 之外，必须自行扩张或避免该 culling，并在 vertex stage 扩张 raster bounds。

## Layer Color

```wgsl
fn n1_layer_color() -> vec4f;
```

返回当前 Layer 的 non-premultiplied RGBA 颜色，分量为 `[0, 1]` 的 sRGB 值。默认与内置 Shader 使用该颜色作为最终笔迹颜色；它独立于 `N1Point.color`。内部 GPU binding 不属于公开 ABI，Shader 必须通过此函数读取。

旧 Layer descriptor 缺少 Layer Color 时按不透明黑色处理；因此旧文件中的 Point Color 仍可由自定义 Shader 读取，但使用默认或内置 Shader 时可能呈现为黑色。

## Timeline

```wgsl
fn n1_stroke_created_at(stroke: N1Stroke) -> u32;
fn n1_stroke_erased_at(stroke: N1Stroke) -> u32;
fn n1_timeline_position() -> u32;
```

- `n1_stroke_created_at`：返回 Stroke 的创建时间。
- `n1_stroke_erased_at`：返回 Stroke 的擦除时间。
- `n1_timeline_position`：返回当前逻辑历史位置。

每个有限 timeline position 都小于 runtime 的无限时间表示。无需识别 sentinel，通常以以下条件判断 Stroke 是否可见：

```wgsl
let visible = n1_stroke_created_at(stroke) <= n1_timeline_position()
  && n1_timeline_position() < n1_stroke_erased_at(stroke);
```

## 当前 draw 与 Viewer

```wgsl
fn n1_draw_bounds() -> N1Bounds;
fn n1_resolution() -> vec2f;
fn n1_time() -> vec2<u32>;
fn n1_viewer() -> N1Viewer;
```

- `n1_draw_bounds`：当前 draw 的宿主 reference raster bounds，不构成 clipping；Shader 可以忽略或扩展它。vertex stage 必须为所有可能产生 coverage 的像素生成相应的 raster geometry。若 Material 在 Point `referenceRadius` 之外绘制，必须在此处自行扩张，并负责其 GPU bounds 与 culling 正确性。CPU eraser 仍仅按 `referenceRadius` 命中，因此自定义 Material 的视觉范围可以与 eraser 命中范围不一致。空 draw 的 bounds 为 `(0, 0)` 至 `(0, 0)`。
- `n1_resolution`：render target 的像素尺寸。
- `n1_time`：当前实际 render frame 的 Unix epoch 整数 microsecond，编码为 low/high `u32`。vertex 与 fragment entry point 均可调用；它不保持 RAF，动画必须通过文件头 directive 请求。
- `n1_viewer`：返回当前 viewer。Shader 负责结合 viewer 与 resolution 计算 world、view 和 WebGPU clip coordinate 之间的转换，以及一个水平 render-target pixel 对应的 world unit 大小。

## 使用限制

`N1*` 与 `n1_*` 是保留命名空间。不要声明额外 GPU binding，也不要依赖未列在本文档中的 runtime declaration；它们不属于 Shader API v4，兼容性不受保证。公开 accessor 包含上文列出的 `n1_*` 函数。

## 动画声明

动画是 host 调度 metadata，而非 WGSL runtime API。仅在文件开头连续的 `// @n1paper ...` directive 区块中识别：

```wgsl
// @n1paper animation on
```

`on` 请求动画，`off` 或缺失时关闭。遇到任意非 directive 行即停止扫描；同一 directive 区块中重复 `animation` 是无效配置。
