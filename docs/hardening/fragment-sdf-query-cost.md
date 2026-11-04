[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Fragment SDF 查询成本候选

## 当前行为

默认 material 的片元查询链路为 `n1_fragment_main` → `stroke_sdf()` → `stroke_distance()` → `point_sample` / `segment_sample` → `coverage`，实现集中在 `packages/sdk/src/rollerball-pen.wgsl`。以下事实来自读代码的静态核对，没有 profiling 或 benchmark 支撑，不作为已确认的交互性能问题：

- 渲染 pass 用 triangle-strip 绘制 4 个顶点（`n1_internal_fullscreen_vertex_main`，`draw(4)`）。仓库内没有 `setScissorRect` 或等价的脏矩形。每个 Layer 都对整幅目标执行片元着色，这是 [笔画 AA 与亚像素覆盖](../adr/stroke-antialiasing.md) 的既有决定：用 fullscreen stage 和 previous image 生成完整累计图像，不限制自定义 Shader 的绘制范围。
- 昂贵查询已经按内容范围裁过，不是整屏都做遍历。`stroke_distance()` 在 `n1_draw_bounds()` 的 L∞ 距离大于 `padding` 时返回有限正距离，不进入 BVH。`padding = min_radius + 2 * pixel_size`，按最小半像素半径计为 2.5px，与反走样决定中的 evaluation bounds 一致。范围内的已索引笔画走会裁剪的 BVH，未索引后缀和 active stroke 走线性路径；线性路径有笔画级 AABB 裁剪，没有线段级裁剪。这不是访问每一条线段。
- `n1_draw_bounds()` 是已提交、且按 timeline 可见的笔画 AABB 的并集，已含保存半径；它不是一次改动的影响范围。擦除预览在 flush 之前不收缩该范围。绘制过程中上传的是历史范围与 active stroke 范围的并集。空的可见集合是无效盒子（min 大于 max），片元会走范围外早退。
- 写入路径是 `StrokeContext_recompute_aabb()` → `sd_get_aabb()` → `layer.ts` 的历史上传或活动笔迹并集 → `StrokesGpuObject.writeAabb()` → group 0 binding 3 的 `n1_internal_draw_bounds`。撤销、重做和擦除 flush 会按当前可见笔画重算。该范围只供默认 Shader 跳过远处查询，不限制 Shader 输出位置。
- `stroke_sdf()` 在 `stroke_distance()` 汇合之后执行 `fwidth(distance)`。范围外返回的是 fallback 距离，不是 `discard`，也不是提前离开片元入口。导数在发散控制流中无定义，因此不能在这次调用之前按片元位置 `return` 或 `discard`。
- BVH 节点在弹出时用中心线盒子距离减去 `max(node.max_radius, min_radius)` 裁剪。线段叶子最多 16 条，笔画叶子最多 4 条。线段叶子在精确采样前用点到有限中心线的距离减去这一节两端渲染半径的较大者做保守下界；下界已经不可能小于当前 `min_distance` 时跳过这一节。单点叶子、未索引后缀和 active stroke 的线性路径仍逐节调用精确采样，线性路径没有线段级裁剪。两端渲染半径恰好相等时按普通胶囊返回，不再计算公共切线；其余仍走完整公式。
- 压入 stroke 与 segment 子节点时，下界已经无法改善 `min_distance` 的子节点不会入栈；两个都还可能改善时仍按近端后压。`node_can_improve()` 在弹出时保留，因为近端子节点可能先收紧 `min_distance`。比较使用与弹出判定相同的 `<=`。两个待压子节点都放不下时仍然一个都不压；这是容量回退，不是这处裁剪的依据，也不能代替 [BVH 遍历与性能验证](bvh-traversal-and-benchmark.md) 要求的“栈满不得静默丢弃子树”。
- stroke 与 segment 遍历各有一个 `array<u32, 16>` 函数内栈，处理线段叶子时两者同时存活。这只说明私有数组存在；是否溢出到私有内存并影响 occupancy，没有测量。栈容量不足时跳过子树是另一份记录。

## 已完成

- [x] **压栈裁剪。** 下界已经无法改善 `min_distance` 的子节点不再入栈；两个都还可能改善时仍近端后压，弹出时的 `node_can_improve()` 仍保留。省下的只是不再写入、弹出和重读当时已经失败的孩子，不是少做叶子采样。既有像素一致性测试通过，没有单独的耗时测量，因此不把这项记成已确认的性能收益。两个待压子节点都放不下时仍然一个都不压；这是容量回退，不能代替 [BVH 遍历与性能验证](bvh-traversal-and-benchmark.md) 要求的“栈满不得静默丢弃子树”。
- [x] **栈长度。** 两份遍历栈都是 16 项。正常对半建树的深度小于这个长度，不改变正常输入的遍历结果。没有占用率测量，不把缩短记成已确认的性能收益。
- [x] **等半径快路径。** 两端渲染半径恰好相等时按普通胶囊返回，不再计算 `sqrt(1)`。结果与原公式相同，不是近似。半径接近但不相等的情况没有改。没有耗时测量，不把它记成已确认的性能收益。
- [x] **叶子内保守下界早退。** 只在 BVH 线段叶子里、调用精确 `segment_sample()` 之前，用点到有限中心线的距离减去这一节两端渲染半径的较大者做下界。渲染半径已经抬到 `min_radius`。`min_distance + R <= 0` 时直接跳过；否则只在中心线距离的平方大于 `(min_distance + R)` 的平方时跳过，相等仍采样。更新仍是严格 `<`，所以跳过不改变 `min_distance`。不用 `d² - R²` 去和线性 `min_distance` 比。单点叶子、未索引后缀和 active stroke 不走这条早退。像素一致性由 BVH 与全量线性查询的对照覆盖。没有单独的耗时测量，因此不把这项记成已确认的性能收益。

## Hardening 目标

在不改变像素结果、timeline visibility、AA 契约与擦除参考几何一致性的前提下，评估下列候选的实际收益。收益必须以代表性文档规模与视图条件下的测量为准，不以结构推理代替测量，也不以“已有 BVH”作为必须实施的理由。全屏合成本身不是待修复的疏忽。

## 待评估事项

1. **脏区渲染。** 视图不动且只有局部几何变化时，内容盒子内部的片元仍会重新查询。评估仅在这种情况下用 scissor 限制绘制范围，或用已有 persist buffer 缓存查询结果、只重算受影响区域。scissor 作用于最终颜色，缓存若只保存距离，二者的失效条件不同，必须分开列举。自定义 Shader 和整幅累计图像的合成不能被默认 material 的范围裁掉。

## 约束与验收

- 不得在 `fwidth(distance)` 之前按片元位置 `return` 或 `discard`。范围外可以返回有限正距离，但所有片元必须在汇合之后求宽。AA 边缘不得被绘制范围或缓存边界裁剪。
- 候选 1 的 scissor 在这些情况下必须覆盖全部受影响像素，或退回整屏：视图平移缩放、颜色与不透明度参数、图层切换动画、擦除预览、Undo/Redo、清空、导入，以及新几何的最小线宽与 AA 外扩。距离缓存还要在 active stroke 追加、timeline 可见性变化、`pixel_size` 改变最小渲染半径，以及索引重建导致的前缀边界变化时失效；颜色和不透明度本身不改变距离。
- 已完成的叶子内保守下界只作用于 BVH 线段叶子。未索引后缀与 active stroke 的线性路径裁剪属于 [Linear Stroke 查询裁剪](linear-path-stroke-pruning.md)，两者的收益需分别测量。下界使用抬到 `min_radius` 之后的渲染半径，且必须保守：不得用中心线距离平方减去 `R` 平方去和线性 `min_distance` 比较。
- 半径差很小但非零时，不得把它当成相等。那是近似，需要误差上界，并说明其对擦除命中一致性的含义：CPU/WASM eraser 与内置默认 Shader 的 Exact Uneven Capsule 参考几何当前一致，见 [橡皮擦空间查询成本](eraser-spatial-query-cost.md)。半径恰好相等的快路径不是近似。
- 任一实施都应通过像素结果与线性精确查询参考的一致性验证，覆盖单点 Stroke、可变 radius、包含与相切退化、timeline visibility，以及 indexed prefix + committed suffix + active stroke 的组合。
- 分别报告片元查询成本与端到端交互耗时；渲染之外还存在 `requestRender()` 合并、活动 Layer 及其后合成结果的重建，见 [滑窗口笔画回填成本](sliding-window-stroke-backfill-cost.md)。

## 验证基础与未覆盖范围

静态核对覆盖 `rollerball-pen.wgsl`、`webgpu-renderer.ts`、`layer.ts`、`strokes-gpu-object.ts`、`sd.c` 与 `stroke_context.c`，并对照了反走样决定中的 fullscreen stage 与 evaluation bounds。压栈裁剪、等半径快路径和叶子内保守下界早退已实现。像素一致性由 BVH 与全量线性查询的对照覆盖，没有单独测量省下的耗时。现有 BVH benchmark 的方法学限制见 [BVH 遍历与性能验证](bvh-traversal-and-benchmark.md)，因此本文不提供收益量级估计。
