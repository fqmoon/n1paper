[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Linear Stroke 查询裁剪

## 当前行为

BVH 加速已索引前缀；索引不可用时的回退路径、关闭 BVH 的查询，以及正常 BVH 路径中的未索引后缀仍逐 Stroke 线性扫描。未索引后缀包含近期提交的 Stroke 和绘制中的 active Stroke。

`consider_stroke_linear` 先检查 timeline visibility，再使用现有 `Stroke.aabb` 做 stroke-level pruning；该 AABB 已包含 radius。只有 AABB 距离仍可能改善当前 `min_distance` 时，才继续执行单点或逐 segment 精确距离计算。默认 material 为最小屏幕宽度额外外扩半像素的 world-space 尺寸，作为半径增长的保守上界；不再重复扩张保存的 radius。

相关实现：

- `packages/sdk/src/rollerball-pen.wgsl`：线性路径的 AABB pruning 与精确距离查询
- `packages/sdk/src/shader-abi-prelude.wgsl`：`n1_stroke_bounds()` 的数据访问

## Hardening 目标

在不改变像素结果、timeline visibility 或已索引 BVH 前缀行为的前提下，评估是否有必要继续降低线性路径的逐段查询成本。实际收益取决于线性扫描覆盖的 Stroke 数量、各 Stroke 的点数及片元分布。

## 待评估事项

- 对 Stroke AABB 未能裁掉的长笔画，评估 segment-level AABB pruning 的收益与开销。

## 已落地的查询边界

完全覆盖后的提前退出已实现，契约与依据见 [笔画距离查询双侧有界](../adr/stroke-distance-query-bounds.md)。形式上与旧的 `min_distance <= -anti_alias` 不同：

- 近界由调用方声明，与远界一起构成 `clamp(exact, near, far)`；不用近界的效果传一个不可达的负值，夹取退化为空操作。
- 退出条件是落进声明的近界，不是 `d < 0`。旧实现在零点退出且没有任何余量，会把 2×2 quad 邻域的距离截断，`fwidth()` 与 AA 宽度跟着变；现在近界的绝对值至少是两个像素（1px AA padding + 1px derivative guard），因为距离场是 1-Lipschitz 的，相邻片元最多差一个像素，所以整个 quad 仍然精确。
- 契约由 `packages/sdk/src/bvh-render.test.mjs` 的 fragment 探针守住：深处返回正好近界，边缘与浅内部的采样点与关掉近界时逐位相同。
- 与 `segment_bound_cannot_improve()` 的负方向捷径是两套机制。当前值已经比该段半径还深时旧捷径先生效，新近界更深时才轮到它；两种情况结果都正确，但收益会缩水。所以不要把粗笔画内部的加速归因于这个改动，实际收益只覆盖半径小于近界的笔画。

## 约束与验收

- 现有 `Stroke.aabb` 已包含 radius；只可额外添加最小屏幕宽度引起的半径增长上界，不得重复添加保存半径，也不得混用 BVH node 的 centerline AABB 与 `max_radius` lower-bound 公式。
- 任一后续优化都应通过像素结果与线性精确查询参考的一致性验证，并覆盖单点 Stroke、可变 radius、timeline visibility，以及 indexed prefix + committed suffix + active Stroke 的组合。
- 不改变 WASM 数据结构、GPU ABI、GPU layout、索引边界或 BVH prefix 查询行为，除非另有明确设计决策。
