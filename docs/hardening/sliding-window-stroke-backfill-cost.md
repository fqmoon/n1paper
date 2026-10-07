[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 滑窗口笔画回填成本

## 当前取舍

整条 draw stroke 的滑窗口多次 position/radius 回填已改用 SDK `updateActiveStrokeRange(start, samples)` 局部覆盖接口；原有 `replaceActiveStroke(samples)` 保留整笔替换语义。功能语义见 [动态笔触粗细 ADR](../adr/stroke-thick.md)。本项记录剩余性能问题，尚无代表性工作负载下的耗时测量，不将结构成本等同于已观测卡顿。

App 只修改各自窗口内的 derived x/y 或 radius，由 `StrokeProcessingState` 合并最小连续 dirty range，每个 sample 最多执行一次局部覆盖；没有实际变化时不调用。App 保留整笔 raw 与 derived output，只复制 dirty interval。位置回归需要约 2W 的 raw 支持范围，在当前窗口内逐目标拟合；窗口内样本数为 k 时，直接拟合成本为 O(k²)，不以固定点数代替时间语义。SDK 仅验证、转换并 batch 传输 dirty points，原地覆盖 active WASM points，上传对应 GPU bytes；point mutation/upload 为 O(K)。active stroke AABB 仍扫描整笔 points 重算，context AABB 随之更新，stroke metadata 暂沿用全表同步。全量 bounds 重算的累计成本仍可能呈平方级，缓存空间仍随整笔长度增长；不声称全路径已为 O(K)。

`requestRender()` 合并帧请求，不会合并此前立即执行的 WASM range mutation、AABB 重算和 GPU 上传。同一 pointermove 的多个 coalesced samples 仍可能重复执行局部覆盖。现有渲染路径还会重建活动 Layer 及其后的合成结果，端到端评估应区分这些成本。

## 后续目标

评估长笔画、高采样率与 coalesced 输入下的输入处理时间、GPU 上传量和帧延迟；按测量结果控制滑窗口修正成本。按证据评估 bounds、metadata 同步及同帧上传合并，不在此预定局部 bounds 数据结构或算法。

## 保持条件

- 点先显示，窗口内可多次回填；窗口外已定型点不再变化。
- 保留 raw 原始坐标、timestamp、样本数量与顺序、逐点 pressure 和笔画锁定参数；derived x/y 允许位置窗口回填，speed 始终读取 raw。
- 若直接更新 WASM points，同时维护 stroke/context bounds，包括 radius 缩小时的正确范围；仅修改 point memory 不足以维护这些派生数据。
- 修改已上传点后正确覆盖 GPU 修改范围；end 前即使没有新帧，提交与最终渲染也使用最新 derived x/y 与 radius。
- range update / replacement 不触发 contentchange，不修改 committed history、timeline、Redo 或 committed spatial index；end 仍仅产生一次 Undo step，cancel 恢复历史结果。
- 避免优化后同时保留多个可变 derived output 数据源；明确 App 修正数据与 SDK 已显示数据的同步边界。
