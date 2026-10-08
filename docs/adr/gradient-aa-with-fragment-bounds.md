[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# ADR：在 fragment bounds 内恢复 gradient AA

## Context

每个 Layer 通过 fullscreen stage 生成完整累计图像，`n1_draw_bounds()` 不再限制 raster 范围，而是供默认笔画 Shader 跳过昂贵的 BVH/SDF 查询。此前默认 Shader 在 bounds 外提前返回 previous image，因此不能安全地在该分歧控制流之后调用需要 2×2 fragment quad 的 `fwidth()`，只能使用固定像素宽度 AA。

## Decision

继续使用 fullscreen stage 和 previous image。默认 Shader 在参考 bounds 外扩 2.5px 的 evaluation bounds 内评估 SDF，其他 fragment 使用有限的正距离；所有 fragment 在分支汇合之后执行 `fwidth(min_distance)`。然后，参考 bounds 外扩 1.5px 的 visible bounds 以外返回 previous image；其余像素用 gradient AA coverage 执行现有合成。`fwidth()` 之前不按 fragment 位置退出或 discard。

参考 bounds 及两次扩张均使用 world unit，其中 `1px = 1 / (resolution.x * viewer.zoom)`：

- reference bounds + 0.5px 最小宽度增长上界 + 1px AA padding = visible bounds；
- visible bounds + 1px derivative guard = SDF evaluation bounds。

gradient AA 半宽限制在 `0.5px` 至 `1px`，以防细笔画对称采样时导数退化放大浮点误差。默认笔画半径的屏幕下限及查询裁剪依据见 [亚像素笔画的最小屏幕宽度](stroke-minimum-screen-width.md)。Host 参考 bounds 仍按保存半径计算。

fallback distance 仅用于 evaluation bounds 之外；derivative guard 使它不会进入可见 AA 边界的 derivative quad。保留现有 BVH、linear suffix 和最近距离计算。

## Consequences

恢复默认笔画的 gradient AA，并保留局部 BVH/SDF 优化；全屏 fragment 增加少量范围判断与 derivative 工作。参考 bounds 仍是 Shader 可选择使用的优化信息，而非自定义 Shader 的能力边界；不改变 Shader API 或 pipeline 架构。

App 不再随附独立的“呼吸”系统模板；已保存 Paper 中的 Shader 源码仍按现有兼容规则加载。本决策不定义 material influence 或 dirty suffix。
