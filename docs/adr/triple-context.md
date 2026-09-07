[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 架构决策记录 (ADR)：支持笔触取消与增量抗锯齿绘制的三上下文架构

## 状态
已批准 (Approved)

## 背景

绘制中的临时笔画必须与已完成的历史笔画分离：取消、双指手势、图层切换或状态机重置时，当前笔画不得写入历史上下文（`_wasmCtx`）。

同时，绘制过程不能每帧为整笔创建覆盖其完整 AABB 的绘制 quad。笔画持续增长时，这会使光栅化范围和 fragment 数量随整笔范围增长，损害手写交互延迟。

最初的双上下文设计只有历史上下文与绘制上下文。为局部绘制而清空绘制上下文会使抬笔后仅剩最后一段数据；为此引入三上下文架构。

默认 Shader 加入解析式 SDF alpha coverage 后，原三上下文的增量绘制出现新的问题：每个 `_wasmSegmentCtx` 增量都被当作独立笔画写入持久 texture。增量的临时尾端会产生端帽及其 AA 边；后续增量无法以整笔的 SDF 语义重算该区域，因而在同一 drawing stroke 内积累可见 artifact。

## 决定

保留三上下文，但将“用于局部渲染”的职责拆为两部分：完整绘制上下文提供当前笔画的 SDF 输入；线段上下文仅定义本帧需要更新的 dirty AABB。

| 上下文实例 | 角色名称 | 核心职责 | 生命周期与更新机制 |
| :--- | :--- | :--- | --- |
| `_wasmCtx` | 历史上下文 | 存储所有已成功落笔的笔画。 | 落笔前不更新；仅在 `strokeEnd` 时追加完整绘制上下文。 |
| `_wasmDrawingCtx` | 笔画完整累加器 / drawing SDF 输入 | 持续记录当前笔画的所有控制点；drawing 时向 GPU 提供完整 points、strokes 与 stroke count。 | `strokeStart` 时创建；`strokeDrawing` 时持续追加；`strokeEnd` 时合并进历史；`strokeCancel` 时清空。 |
| `_wasmSegmentCtx` | dirty 区域上下文 | 记录自上次渲染以来的新增路径，并提供局部 dirty AABB。 | 每帧渲染后清空，再以最新点 seed；不再作为 drawing SDF 的 points 或 strokes 输入。 |

drawing 时，GPU 的 `stroke_aabb` 取自 `_wasmSegmentCtx`，所以 vertex shader 只生成新增 segment 的局部 quad。fragment shader 的 storage buffer 则取自 `_wasmDrawingCtx`，因此该局部范围内计算的是完整当前笔画的最小距离、颜色和 AA coverage。

`_wasmSegmentCtx` 每帧都以旧尾点为起点，并包含新追加的点。其 AABB 连同笔刷半径与 Shader 的 AA margin 覆盖了旧临时尾端和新增路径的变化区域；在此区域重算完整笔画 SDF 会覆盖旧端帽的 AA 边。

## 方案对比

| 方案 | fragment 的 SDF 输入 | rasterized 范围 | AA 结果 | 性能特征 |
| --- | --- | --- | --- | --- |
| 原增量方案 | 仅 `_wasmSegmentCtx` 的新增 segment | 新增 segment AABB | 每个增量都有独立临时尾端；AA 会在同一 drawing stroke 内形成 artifact。 | fragment 数量与单帧增量有关，且每个 fragment 只遍历增量。 |
| 当前局部重算方案 | 完整 `_wasmDrawingCtx` | 仍为新增 segment 的 dirty AABB | 当前笔画内部按完整 SDF 重算，旧临时尾端被覆盖，不积累 segment AA artifact。 | fragment 数量保持局部；但局部 fragment 遍历的 segment 数会随当前笔画长度增长。 |
| 每帧完整重绘当前笔画 | 完整 `_wasmDrawingCtx` | 整笔 AABB | 可得到完整笔画结果。 | 光栅化范围与 fragment 数随整笔范围增长，不接受。 |

## 折中与后果

当前方案选择“局部光栅化、完整当前笔画 SDF 评估”。它保证 drawing stroke 内部不会因帧间增量端帽留下 AA artifact，同时不将整笔 AABB 的像素都送入 fragment shader。

这不是 history-aware 合成：drawing pass 不读取已写入的历史 texture，当前笔画与 history 的交界可暂时保留 AA 边。这是接受的性能折中；当前笔画在 `strokeEnd` 后合并进 `_wasmCtx`，后续 history 渲染按历史笔画的既有语义统一处理。

取消仍只需清空 `_wasmDrawingCtx` 与 `_wasmSegmentCtx`，不会污染 `_wasmCtx`。持久化格式、Brush Material Shader ABI 与自定义 Shader 的语义均不因此改变。

## 非目标

本决策不引入每帧完整重绘、history texture 采样、drawing/history 专用 alpha 合成管线、MSAA 或 Shader migration。
