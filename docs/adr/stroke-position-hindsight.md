[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 位置后验平滑

## 决策

draw stroke 在现有 radius hindsight 之外增加独立的 position hindsight，以有限未来样本减少高频位置 jitter。两条链路都读取 immutable raw `InputPoint`，共享输入顺序与时间轴，彼此不作为输入。`ViewportSpeedEstimator` 始终使用 raw x/y/t，位置平滑不改变在线或后验 radius 语义。

`StrokeProcessingState` 拥有整笔 raw 快照与唯一 derived `StrokePoint[]`；`StrokeRadiusEstimator` 只产生 indexed radius revisions，`PositionHindsightFilter` 只产生 indexed x/y revisions。每个 sample 先以 raw x/y 和在线 radius 实时 append，再合并两条链路的修正；只有字段实际改变才将两类 revisions 合并为最小连续 dirty range，执行一次 `updateActiveStrokeRange(start, points)`。SDK 原地 batch 覆盖 active points，仅上传对应 GPU bytes，并全量重算 active stroke/context AABB；不增加完整窗口的显示延迟。原有 `replaceActiveStroke(samples)` 仍用于整笔 provisional geometry replacement。

## 窗口与算法

App 设置的“输入 → 位置平滑强度”使用 0–100、每 10 一档的带刻度滑杆，默认强度 20，0 明确关闭位置后验平滑。名称旁的问号支持悬停或点击说明抖动减少与急弯、细小转折保真之间的取舍。强度是无单位的用户参数，通过独立映射转换为位置窗口；当前正强度映射为同数值的毫秒窗口，默认仍为 20ms。它不跟随“粗细平滑强度”设置，两者可以独立关闭。

本地保存强度（`n1paper.app.position-smoothing-strength`），不写入 Paper；无效或不可读取的保存值回退到默认强度。每笔 draw 开始时读取并锁定，修改仅对下一笔生效，不重建输入监听器、打断当前 Stroke 或重新处理既有笔画。

对目标时间 ti，使用同一连续时间段内已到达的 raw samples，权重为 `max(0, 1 - abs(tj-ti)/W)`，分别拟合 x/y 的 weighted local linear regression。以目标时间为零点，intercept 即平滑位置。实现先减 timestamp，再将相对时间除以 W，同时减去目标 raw 坐标，以减少数值抵消；不保存 slope，不把上一次 filtered position 作为输入。

最新时间 tn 下，只修正 `[tn-W, tn)` 内的旧点，最新 endpoint 保持 raw；位于 `tn-W` 的目标仍可拟合，更早的点冻结为最后一次修正值。最早的可修改目标还需要其过去 W 的输入，因此 raw 支持范围约为 `[tn-2W, tn]`，不能照搬 radius 的单 W 裁剪。权重为零的边界输入不参与拟合，不做边界插值。

有效样本少于两个、determinant 不足或结果非有限时使用目标 raw position。dot 不移动，短 stroke 不等待未来信息。非有限 timestamp 清空支持历史；重复或倒退的有限 timestamp 以当前 sample 播种新历史。两种情况都冻结旧连续段，不跨异常输入重新修正旧点，即使两个时间段的 timestamp 范围重叠。

## 生命周期与限制

结束只提交最后可用结果，不补 pointerup endpoint，不再执行额外回填。取消、禁用图层、切换手势、reset 与主动结束都释放 processing state。erase 不进入两条滤波链路，保持 raw 位置与固定 radius。

一阶拟合基本保持理想匀速直线，但接受窗口内急弯被轻微拉平的限制。不进行重采样、增删点、EMA、spline、quadratic regression 或预测 endpoint；新提交的笔画保存最终 derived 几何，既有笔画不重新滤波。

整笔 raw/derived 存储、全量 active AABB 重算和窗口回归的剩余成本见 [滑窗口笔画回填成本](../hardening/sliding-window-stroke-backfill-cost.md)。point mutation/upload 已改为局部范围；位置与 radius 合并不等于 coalesced event 或同帧合并。
