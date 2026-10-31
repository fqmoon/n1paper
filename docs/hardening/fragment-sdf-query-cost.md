[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Fragment SDF 查询成本候选

## 当前行为

默认 material 的片元查询链路为 `n1_fragment_main` → `stroke_sdf()` → `stroke_distance()` → `point_sample` / `segment_sample` → `coverage`，实现集中在 `packages/sdk/src/rollerball-pen.wgsl`。以下事实来自读代码的静态核对，没有 profiling 或 benchmark 支撑，不作为已确认的交互性能问题：

- 渲染 pass 绘制全屏三角形（`n1_internal_fullscreen_vertex_main`），`packages/sdk/src/webgpu-renderer.ts` 中未见 `setScissorRect` 调用或等价的脏矩形限制。只要片元落在 `n1_draw_bounds()` 外扩 `padding` 的范围内，该帧就会执行完整遍历；bounds 覆盖当前文档内容范围，而非单次改动的影响范围。
- `stroke_sdf()` 内使用 `fwidth(distance)` 求 AA 宽度。导数在发散分支中未定义，因此契约要求每个片元都执行到该调用之后，早退只能位于其后。
- BVH 叶子内每条被访问的线段都执行完整的 `uneven_capsule_sample()`：包含公共切线系数计算、`sqrt(1 - b * b)`、两段圆弧与侧边的三分支判定。当前没有在线段级使用更廉价的下界先行排除。
- 压入 stroke 与 segment 子节点时，实现已计算 `left_bound` / `right_bound` 用于排序，但仍无条件压栈，`node_can_improve()` 判定发生在弹出时。
- `n1_internal_draw_bounds` 在 `shader-abi-prelude.wgsl` 中声明并在默认 material 中读取，但本次静态检索未在 SDK 的 TS 与 C 源中定位到写入方。实施任何依赖该范围收缩的优化前，需先确认其写入路径与取值语义。

## Hardening 目标

在不改变像素结果、timeline visibility、AA 契约与擦除参考几何一致性的前提下，评估下列候选的实际收益。收益必须以代表性文档规模与视图条件下的测量为准，不以结构推理代替测量，也不以“已有 BVH”作为必须实施的理由。

## 待评估事项

1. **脏区渲染。** 一次提交只影响新增或修改笔画的 AABB 外扩最小屏幕宽度与 AA 边缘后的矩形。评估以 scissor 限制绘制范围，或利用 `shader-abi-prelude.wgsl` 已有的 persist buffer 缓存查询结果、仅重算受影响区域的可行性。缓存失效条件需要明确列举并覆盖。
2. **叶子内平方距离下界早退。** 在执行精确 `uneven_capsule_sample()` 前，用点到线段中心线的平方距离减去 `max(r0, r1)` 的平方作为下界，与 `min_distance` 比较；打不过时跳过精确计算。目标是省去 sqrt 与三分支，而非改变候选筛选语义。
3. **等半径快路径。** 相邻 Point 的半径差显著小于渲染尺度时，公共切线构造退化为标准等半径胶囊。评估按 `|r0 - r1|` 与像素尺寸的关系选择快路径与精确路径，并给出误差上界。
4. **压栈时剪枝。** `min_distance` 在遍历过程中单调不增，因此压入时下界已无法改善当前值的子节点，弹出后同样无法改善。评估将判定前移到压栈处以减少栈流量与无效弹出，同时保持近端后压的顺序。
5. **栈的寄存器压力。** stroke 与 segment 遍历各使用一个 `array<u32, 64>` 函数内栈。本项只关注私有内存占用对 occupancy 的影响；栈容量不足时跳过子树的正确性问题属于另一份记录。

## 约束与验收

- 不得在 `stroke_sdf()` 之前早退或 `discard`；AA 边缘不得被绘制范围或缓存边界裁剪。
- 候选 3 产生的几何近似必须给出误差上界，并说明其对擦除命中一致性的含义：CPU/WASM eraser 与内置默认 Shader 的 Exact Uneven Capsule 参考几何当前一致，见 [橡皮擦空间查询成本](eraser-spatial-query-cost.md)。
- 候选 4 与 [BVH 遍历与性能验证](bvh-traversal-and-benchmark.md) 要求的“栈满不得静默丢弃子树”性质不同：前者因 `min_distance` 单调不增而可证明安全，后者是容量不足时的回退策略，不得互相替代或合并论证。
- 候选 2 仅作用于 BVH 叶子内部；未索引后缀与 active stroke 的线性路径裁剪属于 [Linear Stroke 查询裁剪](linear-path-stroke-pruning.md)，两者的收益需分别测量。
- 任一实施都应通过像素结果与线性精确查询参考的一致性验证，覆盖单点 Stroke、可变 radius、包含与相切退化、timeline visibility，以及 indexed prefix + committed suffix + active stroke 的组合。
- 分别报告片元查询成本与端到端交互耗时；渲染之外还存在 `requestRender()` 合并、活动 Layer 及其后合成结果的重建，见 [滑窗口笔画回填成本](sliding-window-stroke-backfill-cost.md)。
- 候选 1 若引入缓存，必须列举并验证失效条件：viewer 平移缩放、Undo/Redo、切层、清空、导入，以及索引重建导致的前缀边界变化。

## 验证基础与未覆盖范围

本次仅静态核对 `rollerball-pen.wgsl`、`webgpu-renderer.ts` 与 `layer.ts`，未运行渲染测试，也未测量任何耗时。现有 BVH benchmark 的方法学限制见 [BVH 遍历与性能验证](bvh-traversal-and-benchmark.md)，因此本文不提供收益量级估计。`n1_internal_draw_bounds` 的写入方未确认，相关结论在确认前不得用于收缩绘制范围。
