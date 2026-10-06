[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Shader API v7

Shader module 必须实现 `n1_fragment_main`；runtime 使用内部 fullscreen vertex stage 和 4-vertex triangle strip 为每个 Layer 产生完整累计图像。自定义的旧 `n1_vertex_main` 可以保留，但不再参与 pipeline。每个 Layer 收到前一个 Layer 的累计图像并返回完整累计颜色，而不是独立 Layer 颜色；Layer 0 的 previous image 来自透明 base texture。previous image 和返回的完整累计颜色均为预乘 alpha RGBA。v7 的 Point 只提供最终几何信息；旧 v4 Shader 若读取被删除的字段，需要自行迁移。导入文件中声明的 Shader API 版本不匹配时会提示 warning，并仍按当前 v7 尝试编译，失败则使用默认 Material。旧 Shader 源码不自动迁移，能编译但画面变化是可接受的；旧 PAPER 的隐式白底外观不保证保留。

坐标和 bounds 使用 world unit。公开数据和 accessor 如下：

```wgsl
struct N1Point { position: vec2f, radius: f32 }
struct N1Bounds { min: vec2f, max: vec2f }
struct N1Stroke { index: u32 }
struct N1Viewer { x: f32, y: f32, zoom: f32 }

fn n1_point(index: u32) -> N1Point;
fn n1_stroke_count() -> u32;
fn n1_stroke(index: u32) -> N1Stroke;
fn n1_stroke_point_begin(stroke: N1Stroke) -> u32;
fn n1_stroke_point_count(stroke: N1Stroke) -> u32;
fn n1_stroke_bounds(stroke: N1Stroke) -> N1Bounds;
fn n1_stroke_created_at(stroke: N1Stroke) -> u32;
fn n1_stroke_erased_at(stroke: N1Stroke) -> u32;
fn n1_timeline_position() -> u32;
fn n1_draw_bounds() -> N1Bounds;
fn n1_resolution() -> vec2f;
fn n1_time() -> vec2<u32>;
fn n1_viewer() -> N1Viewer;
fn n1_layer_color() -> vec4f;
fn n1_layer_index() -> u32;
fn n1_previous_color(pixel_position: vec2f) -> vec4f;
fn n1_sample_previous(uv: vec2f) -> vec4f;
```

`n1_previous_color()` 接受 fragment pixel position，使用 `textureLoad` 读取并 clamp 到输入纹理范围；`n1_sample_previous()` 按 UV 使用 linear clamp sampler 在 mip level 0 采样。两者在 Layer 0 也读取透明 base texture，之后读取前一物理 Layer 的累计纹理。Layer shader 必须返回预乘 alpha 的完整累计颜色；默认 Stroke shader 对当前笔触执行 src-over 合成，自定义 shader 可直接变换或替换 previous image。新 Paper 默认创建一层，使用默认 Stroke shader；`N1Paper.create()` 与 `newPaper()` 都可携带层描述（层数、每层的 Shader 源与颜色）与激活层序号，不传时即为这一层默认层。背景纸层是普通可移动、可删除的 Layer，其背景外观（如网格纸）由宿主以层描述提供，SDK 不内建任何纸张外观。

`position` 是采样点的 world-space 坐标；`radius` 是调用方输入的最终 world-space 半径。App 当前根据画笔基础宽度、采样压力和 viewport 速度计算该值；SDK 不根据这些原始属性重新计算。单点默认 SDF 为 `length(world_position - point.position) - point.radius`；线段默认 SDF 使用 Exact Uneven Capsule：圆心沿两端点连线移动、半径线性变化的圆盘扫掠，边界由两端圆弧与公共外切线组成，连接处连续相切。等半径时等价标准 capsule；当端点间距 `h <= 1e-6`，或 `abs(r0 - r1) >= h`（较小圆盘被较大圆盘包含）时，退化为较大半径端点圆，半径相等时选择起点。压力、倾角、方向、采样时间、采样速度和 Point Color 不再保存在 Point 中，也不能从 Shader 访问。App 可用采样时间计算速度，但 SDK 的绘制 Point 输入只有 `x`、`y`、`radius`；只有最终半径随笔迹保存。

上述 segment 几何描述适用于当前内置默认 Stroke shader。PAPER 保存完整的 Layer shader 源码，导入时继续使用保存的源码；更新内置默认 shader 不会替换旧 PAPER 中的 shader，保存旧默认源码的 PAPER 仍保持原来的 segment 几何，不做自动迁移。

CPU/WASM eraser 使用 Point 的 world-space 位置与最终半径作为 reference geometry：单 Point Stroke 保留 point-to-eraser-segment 判定；多 Point Stroke 按相邻 Point 的连续 Exact Uneven Capsule 判定，与当前内置默认 Stroke shader 的几何及退化规则一致。Eraser movement 是固定 world-space 半径的 capsule，边界接触计为命中；任意一个 Segment 命中即将整条 Stroke 标记为擦除，不进行局部切割。命中范围不包含随视图变化的 AA coverage fringe，也不根据 Layer shader 源码推导几何。旧 PAPER 和自定义 Shader 的视觉范围允许与该 reference geometry 不一致：可见像素可能超出命中范围，命中位置也可能没有可见 coverage；这是预期边界，不做自动 Shader 迁移或视觉命中适配。当前 eraser 尚未使用 stroke / segment BVH，性能评估待办见 [橡皮擦空间查询成本](../../../docs/hardening/eraser-spatial-query-cost.md)。

`n1_layer_index()` 返回当前 pipeline 顺序中的零基 Layer index，不是稳定 Layer ID。`n1_layer_color()` 返回当前 Layer 存储的非预乘 RGBA，范围 `[0, 1]`；即使 alpha 为 0，RGB 仍保留原色。与预乘的 previous image 合成之前，Shader 需要自行预乘 source：默认 Stroke shader 以 `source_alpha = color.a * coverage`、`source_rgb = color.rgb * source_alpha` 做 src-over；自定义背景 shader 可用 `color.rgb` 控制线条颜色、`color.a` 缩放整体透明度，按自身 coverage 预乘后与 previous image 做 src-over，不绘制底色。未覆盖的像素与网格完全渐隐时透传 previous image，Layer 0 对应透明输出。自定义 Shader 的 previous image 和返回值仍须使用预乘 alpha。旧 Layer descriptor 缺少颜色时按不透明黑色处理。

`n1_stroke_count()` 返回当前 draw 可访问的 Stroke 数量，每个 Stroke 有连续的 Point range；index 不代表 GPU 地址。当前 Layer 级 full-rebuild 路径下，该 draw 在静态时包含 history，绘制时包含 history 与 active stroke（仍由生命周期字段决定哪些 Stroke 有效）。`n1_stroke_bounds()`、`n1_draw_bounds()` 是 Host 按 Point 半径计算的参考 bounds；Layer 的 render bounds 静态时取 history AABB，绘制时取 history AABB ∪ active stroke AABB。每个 Layer 都由 fullscreen stage 输出完整累计图像；默认 Stroke Shader 只在参考 bounds 外扩两个像素的区域内评估 BVH/SDF，以保留 gradient `fwidth(min_distance)` 的 derivative guard；在参考 bounds 外扩一个像素的可见范围之外，计算 derivative 后透传 previous image。实现依据见 [fragment bounds 内的 gradient AA](../../../docs/adr/gradient-aa-with-fragment-bounds.md)。自定义 Shader 可自行决定如何使用 bounds；Host 不裁剪 fragment，因此 bounds 外的 image-space 效果可以输出。局部效果若超出 Stroke 几何边界，需由 Shader 自行处理计算范围；自动推导范围的 material `influence` 尚未实现。渲染架构决策见 [完整 Layer 输入与 full-rebuild](../../../docs/adr/full-layer-rebuild.md)。

`n1_stroke_erased_at()` 返回渲染用的有效擦除时间：待擦除时返回当前 timeline position，否则返回正式 `erased_at`。因此已有生命周期过滤会自动隐藏擦除预览，取消关闭 preview 后恢复；正式历史仅在正常结束时提交。preview 有独立的有效 Stroke 数量：数量为零时关闭，范围外使用正式 `erased_at`；上传 Stroke metadata 不改变 preview。`n1_draw_bounds()` 在擦除预览期间保持手势前的正式整体边界，允许比当前可见内容偏大；提交后重新计算，单笔画几何边界不受影响。

`n1_stroke_created_at()` / `n1_stroke_erased_at()` 与 `n1_timeline_position()` 用于判断可见性：`created <= position && position < erased`。`n1_resolution()` 为 render target 像素尺寸；`n1_time()` 默认是当前 render frame 的 Unix epoch microsecond，编码为低/高 `u32`；Host 可通过 `paper.animation.setTime()` 设置 shader 时间，通过 `paper.animation.pause()` / `paper.animation.resume()` 冻结或推进时间；`paper.animation.getTime()` 读取动画时钟，`frame.timeUs` 表示成功输出时间；这些操作不会改变 shader ABI 或 scheduler 的 FPS 时钟；`n1_viewer()` 返回 world-space origin 和 zoom，world Y 正向映射到 view Y 负向。动画需要在 Shader 文件头声明 `// @n1paper animation on`，否则不会持续调度帧。

`N1*` 和 `n1_*` 为保留命名空间；不要依赖 `n1_internal_*` 或自行声明 GPU binding。PNTS v4 每点按小端序保存三个 `f32`（x、y、radius），固定 12 bytes；旧 PNTS v3 文件目前按不兼容拒绝，未自动迁移。旧 Shader API v4 源码若访问移除字段会编译失败，而非自动恢复这些数据。
