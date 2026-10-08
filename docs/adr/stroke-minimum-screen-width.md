[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 架构决策记录 (ADR)：亚像素笔画的最小屏幕宽度

## 状态

已接受 (Accepted)，默认 Stroke material 已实现。

## 背景

原有默认 Stroke material 使用 gradient AA，coverage 由世界空间的有符号距离和 `fwidth` 推出，具体为
`aa_width = clamp(0.5 * fwidth(min_distance), 1e-6 * pixel_size, pixel_size)` 与
`coverage = clamp(0.5 - min_distance / (2 * aa_width), 0, 1)`，其中
`pixel_size = 1 / (resolution.x * viewer.zoom)`。实现背景与导数保护见
[fragment bounds 内的 gradient AA](gradient-aa-with-fragment-bounds.md)，对外行为见
[Shader API](../../packages/sdk/src/shader-api.md)。

这个公式用最近边界距离近似像素覆盖，适用于局部可视作单条边界的情况。以下取水平等宽直线、AA 半宽为 `0.5px` 的简化模型。设某像素中心到笔画中心线的距离为
`|d|`，笔画屏幕半宽为 `r`（单位像素），则：

- 笔画压在像素中心 (`d = 0`)：`coverage ≈ 0.5 + r`；
- 笔画夹在两像素之间 (`|d| = 0.5`)：`coverage ≈ r`；
- 整条线上的总覆盖：在 `0 < r < 0.5` 时，中心为 `0.5 + r`，夹缝为 `2r`。

因此当 `r` 接近或小于 AA ramp 半宽（约 `0.5px`）时，近边与远边的 ramp 重叠，公式不再代表真实面积，整条线的总墨量会随笔画相对像素网格的亚像素相位在 `0.5 + r` 与 `2r` 之间摆动。视觉上表现为：ZOOM 拉远、笔画进入亚像素宽度后，线条亮度忽明忽暗，暗处贴近背景而看起来“断开”，并随视图连续变化而闪烁。

此前 CPU 上按上述公式（含 `inside_eval` 半径外扩 2px、`inside_visible` 外扩 1px、`fwidth` 的 2x2 quad 与 eval 外 fallback）逐像素复现：对任意角度与亚像素相位，被墨迹覆盖的像素行不会出现 coverage 归零，但薄笔画最亮与最暗能相差数倍；这与“断/闪”的观测一致。问题出在覆盖模型不适配薄形状，而非 `coverage` 归零或采样点丢失。

## 决定

默认 Stroke material 在评估 SDF 时，对参与几何的 Point 半径施加屏幕空间下限：

```text
r_eff = max(point.radius, MIN_HALF_PX * pixel_size)
```

`pixel_size` 沿用现有定义，`MIN_HALF_PX` 取 `0.5`（约 1px 宽），使形状宽度始终不低于 AA ramp 的适用范围。下限只作用于默认 material 的渲染几何：

- 不写入 Point，不改变 PNTS、`.n1paper` 持久化或导入数据；
- 不改变 Shader API、pipeline 结构或 `n1_draw_bounds` 语义；
- 不改变橡皮擦的 reference geometry（仍按保存的 world-space `radius` 判定）。

默认 material 的 AA 半宽同时限制在 `[0.5 * pixel_size, pixel_size]`：

```text
aa_width = clamp(0.5 * fwidth(min_distance), MIN_HALF_PX * pixel_size, pixel_size)
```

约 1px 的水平笔画中心线恰好落在 quad 两行之间时，两个采样点的边界距离可能近乎相等，`fwidth` 会接近零。原有极小 AA 下限会放大浮点误差，使两行覆盖偏离各 `0.5`；半像素 AA 下限避免该退化，并保留较大梯度的自适应 AA。

为使查询裁剪与加宽几何一致，默认 material 同时调整：

- BVH 的 centerline bounds 距离下界减去 `max(node.max_radius, 0.5 * pixel_size)`。
- 线性查询的 Stroke AABB 已包含保存半径，只额外外扩 `0.5 * pixel_size` 作为半径增长的保守上界，不重复添加保存半径。
- Host 的参考 bounds 不变；Shader 的 visible bounds 外扩 `1.5px`（半径增长上界 + 1px AA），evaluation bounds 外扩 `2.5px`（再加 1px derivative guard）。

## 决策依据

- 让形状宽于 AA ramp，恢复半平面近似成立的前提，在水平直线简化模型下使最细笔画总覆盖稳定；实际 `fwidth` 随局部几何变化，不能据此保证任意方向或曲线完全无闪烁。
- 改动局限于默认 material 的几何求值、裁剪与 AA 半宽；`pixel_size` 已在 fragment 中可用。
- 与手写/矢量墨水应用的通行做法一致：缩放到很小后笔画以约 1px 的 hairline 呈现，而不是无限趋近于不可见。

## 边界与未采纳方案

- **命中范围**：橡皮擦使用保存的 world-space 半径，不包含随视图变化的最小屏幕宽度，也不包含 AA fringe。这与既有“命中范围不随视图变化、不包含 AA fringe”的边界一致；低缩放下可见宽度可能大于命中宽度，属预期。
- **自定义 Shader**：不自动继承该下限；自定义 material 自行决定覆盖模型。
- **面积覆盖（更接近真实变浅）**：用局部半宽的盒滤波覆盖，如 `coverage = clamp(0.5 + r_px - |d_px|, 0, min(1, 2 * r_px))`，可在亚像素下保持墨量守恒。但它需要在 fragment 得到局部半宽（`min_distance` 只给边界距离，半径需从产生最近距离的 segment 恢复），改动和验证成本更高。列为后续可叠加方案，不在本次决定内。
- **超采样 / MSAA**：只缓解相位依赖，不消除，且成本更高，不采用。

## 后果

- ZOOM 拉远时笔画不再继续变细，稳定在约 1px 起；极端缩放下不同笔画可能并拢。
- 亚像素宽度是视图相关的渲染近似，不再等于几何宽度。
- GPU 回归测试覆盖水平细线的亚像素相位与连续 zoom 下列覆盖稳定性、单点与斜线的紧 bounds、加宽参考几何与 brute-force/BVH 像素一致性、多层 BVH 和未索引后缀、timeline visibility，以及保存半径和 WASM eraser 命中范围不被改变。测试不构成任意几何完全无闪烁的保证。
