[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 架构决策记录 (ADR)：亚像素笔画的最小屏幕宽度

## 状态

提议 (Proposed)，待确认。

## 背景

默认 Stroke material 使用 gradient AA，coverage 由世界空间的有符号距离和 `fwidth` 推出，具体为
`aa_width = clamp(0.5 * fwidth(min_distance), 1e-6 * pixel_size, pixel_size)` 与
`coverage = clamp(0.5 - min_distance / (2 * aa_width), 0, 1)`，其中
`pixel_size = 1 / (resolution.x * viewer.zoom)`。实现背景与导数保护见
[fragment bounds 内的 gradient AA](gradient-aa-with-fragment-bounds.md)，对外行为见
[Shader API v7](../../packages/sdk/src/shader-api.md)。

这个公式等价于对**一条边界（半平面）**做 1px 宽的盒滤波。设某像素中心到笔画中心线的距离为
`|d|`，笔画屏幕半宽为 `r`（单位像素），则：

- 笔画压在像素中心 (`d = 0`)：`coverage ≈ 0.5 + r`；
- 笔画夹在两像素之间 (`|d| = 0.5`)：`coverage ≈ r`；
- 整条线上的总覆盖：中心时约 `0.5`，夹缝时约 `2r`。

因此当 `r` 接近或小于 AA ramp 半宽（约 `0.5px`）时，近边与远边的 ramp 重叠，公式不再代表真实面积，整条线的总墨量会随笔画相对像素网格的亚像素相位在约 `0.5` 与 `2r` 之间摆动。视觉上表现为：ZOOM 拉远、笔画进入亚像素宽度后，线条亮度忽明忽暗，暗处贴近背景而看起来“断开”，并随视图连续变化而闪烁。

CPU 上按上述公式（含 `inside_eval` 半径外扩 2px、`inside_visible` 外扩 1px、`fwidth` 的 2x2 quad 与 eval 外 fallback）逐像素复现：对任意角度与亚像素相位，被墨迹覆盖的像素行不会出现 coverage 归零，但薄笔画最亮与最暗能相差数倍；这与“断/闪”的观测一致。问题出在覆盖模型不适配薄形状，而非 `coverage` 归零或采样点丢失。

## 决定

默认 Stroke material 在评估 SDF 时，对参与几何的 Point 半径施加屏幕空间下限：

```text
r_eff = max(point.radius, MIN_HALF_PX * pixel_size)
```

`pixel_size` 沿用现有定义，`MIN_HALF_PX` 取 `0.5`（约 1px 宽），使形状宽度始终不低于 AA ramp 的适用范围。下限只作用于默认 material 的渲染几何：

- 不写入 Point，不改变 PNTS、`.n1paper` 持久化或导入数据；
- 不改变 Shader API、pipeline 结构或 `n1_draw_bounds` 语义；
- 不改变橡皮擦的 reference geometry（仍按保存的 world-space `radius` 判定）。

## 决策依据

- 让形状宽于 AA ramp，恢复半平面近似成立的前提，使总覆盖随亚像素相位稳定，而不是依赖更复杂的覆盖公式。
- 改动局限于默认 material 的 SDF 求值；`pixel_size` 已在 fragment 中可用。
- 与手写/矢量墨水应用的通行做法一致：缩放到很小后笔画以约 1px 的 hairline 呈现，而不是无限趋近于不可见。

## 边界与未采纳方案

- **命中范围**：橡皮擦使用保存的 world-space 半径，不包含随视图变化的最小屏幕宽度，也不包含 AA fringe。这与既有“命中范围不随视图变化、不包含 AA fringe”的边界一致；低缩放下可见宽度可能大于命中宽度，属预期。
- **自定义 Shader**：不自动继承该下限；自定义 material 自行决定覆盖模型。
- **面积覆盖（更接近真实变浅）**：用局部半宽的盒滤波覆盖，如 `coverage = clamp(0.5 + r_px - |d_px|, 0, min(1, 2 * r_px))`，可在亚像素下保持墨量守恒。但它需要在 fragment 得到局部半宽（`min_distance` 只给边界距离，半径需从产生最近距离的 segment 恢复），改动和验证成本更高。列为后续可叠加方案，不在本次决定内。
- **超采样 / MSAA**：只缓解相位依赖，不消除，且成本更高，不采用。

## 后果

- ZOOM 拉远时笔画不再继续变细，稳定在约 1px 起；极端缩放下不同笔画可能并拢。
- 亚像素宽度是视图相关的渲染近似，不再等于几何宽度。
- 需要 GPU 回归测试覆盖：亚像素相位下亮度稳定性、连续 zoom 变化的无闪烁、最小宽度生效后与既有 brute-force/BVH 一致性，以及 hit test 与视觉宽度的既有边界不被改变。
