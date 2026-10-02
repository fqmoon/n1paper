[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 橡皮擦空间查询成本

## 状态与范围

记录为后续性能 hardening，尚未接入 BVH。连续笔画 Segment 的几何漏判已修复；当前 CPU/WASM eraser 的多 Point 判定与内置默认 Shader 的 Exact Uneven Capsule reference geometry 一致，具体契约见 [Shader API v7](../../packages/sdk/src/shader-api.md)。未使用 BVH 是潜在性能瓶颈，不是已确认的正确性缺陷或交互性能问题。

本记录关注擦除候选筛选与几何查询成本，不预先要求使用某一种空间索引，也不改变擦除整条 Stroke、固定 world-space 半径、timeline、Undo/Redo 或手势生命周期语义。

## 当前行为与代码依据

- `packages/sdk/src/layer.ts` 的 `eraseStrokes()` 将相邻输入转换为 world-space movement Segment，通过 `sd_erase_mark()` 调用 WASM；首次输入使用静止 Segment。
- `packages/sdk/wasm/src/stroke_context.c` 的 `StrokeContext_erase_mark()` 遍历全部历史 Stroke，并按 timeline 过滤 stale 和不可见笔画。
- `packages/sdk/wasm/src/algorithm.c` 先用 Stroke AABB 与 Eraser movement capsule 的 AABB 粗裁剪；单 Point 保留原有判定，多 Point 则线性遍历相邻 Point pair，任意一个命中即结束该笔画的几何查询。
- 多 Point 的每个 pair 使用常数工作量的解析判定，不进行采样或动态分配；整条候选 Stroke 的窄阶段最坏为 O(point_count)。
- `packages/sdk/wasm/src/spatial_index.c` 已维护顶层 stroke BVH、各笔画的 segment BVH 及完整已索引 history 前缀；当前这些索引用于 Shader 查询，CPU eraser 不访问它们。

一次 movement 的候选筛选始终遍历全部历史 Stroke。窄阶段工作量取决于可见且 AABB 重叠的笔画及其 Segment 数；最坏情况下仍检查所有可见笔画的 Segment。大量隐藏历史、长笔画或相互重叠的 AABB 都可能增加工作量，不能仅以当前可见笔画数估计成本。

有效命中后还会重算可见笔画的 history AABB，并同步 Stroke 元数据到 GPU。因此，即使几何查询加速，也不代表整个擦除交互按同样比例加速；这些成本需分别测量。

## Hardening 目标

先在代表性文稿与擦除轨迹下测量 CPU 查询成本及端到端交互耗时，再判断是否值得接入现有 stroke / segment BVH 或采取其他局部优化。若当前成本足够低，可以维持线性实现，不以“已有 BVH”作为必须接入的理由。

## 约束与验收

- 分别报告候选筛选、窄阶段几何判定、命中后的 AABB 重算和元数据同步成本；记录文稿规模、轨迹、设备、重复测量及统计结果。
- 测量工作量时区分遍历的 Stroke 数、AABB 候选数与实际求值的 Segment 数；覆盖稀疏、密集重叠、长笔画、隐藏历史、静止擦除及快速移动场景。
- 若使用现有索引，必须覆盖已索引前缀与未索引后缀；不能因索引尚未重建而漏掉近期提交的 Stroke。索引不可用、失效或构建失败时保留正确的线性回退。
- BVH 节点的 centerline bounds 与 max_radius 只能用于保守筛选，不得直接当作已包含半径的 Stroke AABB 使用；候选筛选不得漏掉边界接触或 Shader 退化规则选定的端点圆。
- 保留当前解析窄阶段与 timeline visibility 规则；不通过扩大 Eraser radius、离散采样或忽略隐藏历史语义换取性能。
- 优化后的结果应与线性参考一致，覆盖单 Point、连续变半径、短段、包含、相切、静止与移动，以及 Undo/Redo、清空、导入和索引前缀变化；不以单一小场景 benchmark 宣称交互改善。

## 验证基础与未覆盖范围

`packages/sdk/wasm/tests/wasm-smoke.mjs` 已通过真实 WASM 覆盖稀疏笔画中间交叉、变半径、退化、边界接触及擦除历史行为，可作为后续候选筛选优化的回归基础。此次几何修复未新增 App 输入到真实 SDK/WASM、pan/zoom 的端到端回归，不将现有 mock 接线测试视为这些路径的完整验收。

渲染侧的 BVH 遍历和性能验证见 [BVH 遍历与性能验证](bvh-traversal-and-benchmark.md)，索引维护成本见 [BVH 重建与 GPU 同步成本](bvh-rebuild-and-sync-cost.md)；它们不能代替 CPU eraser 的测量。
