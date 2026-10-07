[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 滑窗口笔画回填成本

## 当前取舍

优先完成整条 draw stroke 的滑窗口多次 position/radius 回填，暂时沿用 SDK `replaceActiveStroke(samples)` 整笔替换接口。功能语义见 [动态笔触粗细 ADR](../adr/stroke-thick.md)。本项为明确延后的性能优化，尚无代表性工作负载下的耗时测量，不将结构成本等同于已观测卡顿。

App 只修改各自窗口内的 derived x/y 或 radius，由 `StrokeProcessingState` 合并，每个 sample 最多执行一次整笔替换；没有实际变化时不替换。App 保留整笔 raw 与 derived output，发生替换时复制完整输出数组。位置回归需要约 2W 的 raw 支持范围，在当前窗口内逐目标拟合；窗口内样本数为 k 时，直接拟合成本为 O(k²)，不以固定点数代替时间语义。SDK 验证全部 points、清空并重建 active WASM context，重新转换坐标与计算 bounds，上传全部 active points 和 stroke metadata。逐 sample 回填时，累计重建和 point 上传量随整笔点数呈平方级增长；缓存空间随整笔长度增长。

`requestRender()` 合并帧请求，不会合并此前立即执行的 WASM 重建和 GPU 上传。同一 pointermove 的多个 coalesced samples 仍可能重复执行替换。现有渲染路径还会重建活动 Layer 及其后的合成结果，端到端评估应区分这些成本。

## 后续目标

评估长笔画、高采样率与 coalesced 输入下的输入处理时间、GPU 上传量和帧延迟；按测量结果控制滑窗口修正成本。可调查局部 radius 更新、修改范围同步与同帧上传合并，不在此预定最终接口或算法。

## 保持条件

- 点先显示，窗口内可多次回填；窗口外已定型点不再变化。
- 保留 raw 原始坐标、timestamp、样本数量与顺序、逐点 pressure 和笔画锁定参数；derived x/y 允许位置窗口回填，speed 始终读取 raw。
- 若直接更新 WASM points，同时维护 stroke/context bounds，包括 radius 缩小时的正确范围；仅修改 point memory 不足以维护这些派生数据。
- 修改已上传点后正确覆盖 GPU 修改范围；end 前即使没有新帧，提交与最终渲染也使用最新 derived x/y 与 radius。
- replacement 不触发 contentchange，不修改 committed history、timeline、Redo 或 committed spatial index；end 仍仅产生一次 Undo step，cancel 恢复历史结果。
- 避免优化后同时保留多个可变 derived output 数据源；明确 App 修正数据与 SDK 已显示数据的同步边界。
