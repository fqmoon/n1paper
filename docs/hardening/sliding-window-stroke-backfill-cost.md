[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 滑窗口笔画回填成本

## 当前取舍

滑窗口 position/radius 回填已使用局部覆盖接口，功能语义与处理链路统一见 [轨迹输入平滑](../adr/stroke-input-smoothing.md)。本项仅记录剩余性能问题及优化约束；尚无代表性工作负载下的耗时测量，不将结构成本等同于已观测卡顿。

当前剩余结构成本：

- App 保留整笔 raw 与唯一 derived output，缓存空间随笔画长度增长；每次只复制 dirty interval。
- 位置回归需要约 2W 的 raw 支持范围，在窗口内逐目标拟合。窗口内样本数为 k 时，直接拟合成本为 O(k²)，不能以固定点数代替时间语义。
- SDK 验证、转换并 batch 传输 dirty points，原地覆盖 active WASM points，仅上传对应 GPU bytes；修改范围为 K 时，point mutation/upload 为 O(K)，不代表全路径为 O(K)。
- active stroke AABB 仍扫描整笔 points 重算，context AABB 随之更新，stroke metadata 暂沿用全表同步；全量 bounds 重算的累计成本仍可能呈平方级。

`requestRender()` 合并帧请求，不会合并此前立即执行的 WASM range mutation、AABB 重算和 GPU 上传。同一 pointermove 的多个 coalesced samples 仍可能重复执行局部覆盖。现有渲染路径还会重建活动 Layer 及其后的合成结果，端到端评估应区分这些成本。

## 后续目标

评估长笔画、高采样率与 coalesced 输入下的输入处理时间、GPU 上传量和帧延迟；按测量结果控制滑窗口修正成本。按证据评估 bounds、metadata 同步及同帧上传合并，不在此预定局部 bounds 数据结构或算法。

## 保持条件

- 不改变 [轨迹输入平滑](../adr/stroke-input-smoothing.md) 定义的即时显示、窗口冻结、raw 保留、两条链路独立与按笔锁定语义。
- 若直接更新 WASM points，同时维护 stroke/context bounds，包括 radius 缩小时的正确范围；仅修改 point memory 不足以维护这些派生数据。
- 修改已上传点后正确覆盖 GPU 修改范围；end 前即使没有新帧，提交与最终渲染也使用最新 derived x/y 与 radius。
- range update / replacement 不触发 contentchange，不修改 committed history、timeline、Redo 或 committed spatial index；end 仍仅产生一次 Undo step，cancel 恢复历史结果。
- 避免优化后同时保留多个可变 derived output 数据源；明确 App 修正数据与 SDK 已显示数据的同步边界。
