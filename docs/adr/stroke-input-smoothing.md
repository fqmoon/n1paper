[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 轨迹输入平滑

## 状态与决策

本文合并位置后验平滑与动态笔触粗细中的平滑设计，不改变已有决策。draw stroke 使用独立的位置、粗细两条链路：位置链路利用有限未来样本减少高频位置 jitter；粗细链路通过短窗口速度估计与半径后验回填缓和 timestamp jitter 对宽度的影响。速度单位、半径公式与计算归属见 [动态笔触粗细设计](stroke-thick.md)，实验依据见 [Pointer Events 采样调查](../investigations/pointer-event-sampling.md)。

两条链路读取同一 immutable raw 输入，共享样本顺序与时间轴，彼此不作为输入。速度始终读取 raw x/y/t，不使用平滑后的位置；后验半径始终从原始在线速度计算，不累计混合上次修正结果。保留原始位置、timestamp、样本数量与顺序、逐点 pressure，不进行重采样、增删点或重排。

## 设置与生效边界

App 的“输入 → 位置平滑强度”和“输入 → 粗细平滑强度”均使用 0–100、每 10 一档的带刻度滑杆，默认强度 20，0 明确关闭对应平滑，两者可独立关闭。名称旁的圆圈问号支持悬停或点击说明；位置设置说明减少抖动与急弯、细小转折保真之间的取舍。

强度是无单位的用户参数，通过各自独立映射转换为时间窗口，并非毫秒单位。当前正强度恰好映射到同数值的毫秒窗口（10–100ms），默认对应 20ms；这是可替换的实现选择。粗细设置控制速度估计平滑及半径后验回填，不直接对 radius 数值进行滤波。

强度仅本地保存，不写入 Paper：

- 位置：`n1paper.app.position-smoothing-strength`。
- 粗细：`n1paper.app.speed-smoothing-strength`。

无效或不可读取的保存值回退到默认强度。每笔 draw 开始时读取并锁定设置与画笔基础宽度；修改只对下一笔生效，不重建输入监听器、打断当前 Stroke 或重新处理既有笔画。

## 粗细链路

### 在线速度估计

每笔 draw 独立维护 `ViewportSpeedEstimator`。窗口按时间定义，速度使用累计 segment 路径长度除以实际经过时间，不使用首尾直线距离或整笔平均速度：

```text
distance = Σ hypot(Pi.x - Pi-1.x, Pi.y - Pi-1.y)
elapsedUs = Pn.timestampUs - Pk.timestampUs
viewportSpeed = distance / elapsedUs × 1_000_000
```

输入 x/y 已按 viewport width 归一化，单位为 viewport-width / second，无需再次除以宽度。启用平滑时保留窗口内样本及紧邻窗口起点的一个前驱；若恰有 cutoff 样本，直接以该样本为起点。不插值边界，实际覆盖时间可能超过设定窗口，低采样率时仍使用跨越边界的实际 segment。

首点速度为 0。强度 0 使用相邻样本的瞬时速度，首点或非正时间差返回 0。启用平滑时：

- 非正 timestamp delta：沿用上一次有限估计（没有则为 0），仅将历史重建到当前样本，不修改 raw timestamp。
- 非有限 timestamp：清空历史并沿用上次有限估计，后续首个有效样本重新以 0 播种。

所有估计输出均有限。窗口用于稀释 timestamp jitter，不承诺消除所有宽度变化；起笔或时间基准重建后历史不足，极短首段仍可能产生高速度，异常长间隔仍参与真实 elapsed。

### 半径后验回填

整条 draw stroke 都允许滑窗口修正，不只处理起笔。点先立即显示正常在线 radius；每个有效新 sample 到来后，使用已到达的窗口信息回填旧点，不等待窗口填满。强度 0 关闭回填；首点独自存在时没有运动信息，其临时 radius 可以不准确。

窗口以最新 sample 的 timestamp 为末端，以 `max(当前连续时间段首点 timestamp, 最新 timestamp - windowUs)` 为起点。窗口速度是累计 segment distance 除以实际 elapsed。边界落在 segment 内时，按时间比例计入该段路径长度，不插入 Point 或修改 raw sample；这与在线估计保留边界前驱的规则不同。

对窗口内每个旧点，后验权重为 `(最新 timestamp - 该点 timestamp) / 实际窗口 elapsed`，将窗口路径速度混合到该点保存的原始在线速度，再调用半径公式。窗口前端权重最高，最新点保持正常在线 radius。窗口不足时按实际已有时长归一化，因此短笔也能修正起点；pressure 与锁定的 baseWidth 不变。

点可多次回填，早于窗口起点的点冻结为最后一次修正值，恰在边界的点仍可修正。sample 间隔跨越窗口时，不向已经定型的点补推速度。非有限或非递增 timestamp 冻结旧连续段并重建后验历史，后续有效连续 sample 可恢复修正，不跨异常时间基准修改旧点。

## 位置链路

对目标时间 ti，使用同一连续时间段内已到达的 raw samples，权重为 `max(0, 1 - abs(tj-ti)/W)`，分别拟合 x/y 的 weighted local linear regression；以目标时间为零点，intercept 即平滑位置。实现先减 timestamp，再将相对时间除以 W，同时减去目标 raw 坐标，以减少数值抵消。不保存 slope，不把上次 filtered position 作为输入。

最新时间 tn 下，只修正 `[tn-W, tn)` 内的旧点，最新 endpoint 保持 raw；位于 `tn-W` 的目标仍可拟合，更早的点冻结为最后一次修正值。最早可修改目标还需要其过去 W 的输入，因此 raw 支持范围约为 `[tn-2W, tn]`，不能照搬半径回填的单 W 裁剪。权重为零的边界输入不参与拟合，不做边界插值。

有效样本少于两个、determinant 不足或结果非有限时，使用目标 raw position。非有限 timestamp 清空支持历史；重复或倒退的有限 timestamp 以当前 sample 播种新历史。两种情况都冻结旧连续段，不跨异常输入重新修正旧点，即使两个时间段的 timestamp 范围重叠。

一阶拟合基本保持理想匀速直线，但接受窗口内急弯被轻微拉平的限制。不采用 EMA、spline、quadratic regression 或预测 endpoint。

## 共用处理链路与生命周期

`StrokeProcessingState` 持有整笔 raw 快照与唯一 derived `StrokePoint[]`。`StrokeRadiusEstimator` 负责半径公式、在线速度与后验窗口，只产生 indexed radius revisions；`PositionHindsightFilter` 只产生 indexed x/y revisions。`InteractionMachine` 负责手势生命周期、锁定画笔宽度及调用 SDK。

每个 sample 先以 raw x/y 和在线 radius 实时 append，再合并两条链路的修正；只有 derived 字段实际改变时，才合并最小连续 dirty range，调用 `updateActiveStrokeRange(start, points)`，每 sample 最多一次。不增加完整窗口的显示延迟；位置与半径合并不等于 coalesced event 或同帧合并。

SDK batch 原地覆盖 active points，仅上传对应范围的 GPU bytes，全量重算 active stroke/context AABB 并同步 metadata。range update 不提交、不新增 Undo step、不触发 contentchange，不修改 committed history、timeline、Redo 或 committed spatial index；它会 invalidate Layer 并请求 render。`replaceActiveStroke(samples)` 仍保留整笔 provisional geometry replacement 语义。

结束只提交最后可用结果，不等待未来样本或执行额外回填；dot 没有运动信息时不回填、不移动，短 stroke 不等待未来信息。收笔不补 pointerup endpoint，输入边界见 [pointerup 只结束 Stroke](0001-pointerup-stroke-end.md)。新提交笔画保存最终 derived 几何，既有笔画不重新滤波。

结束、取消、禁用图层、切换手势、reset 与主动结束都释放 processing state 和估计历史。erase 保持 raw 位置与固定 radius，不进入两条滤波链路；pan、双指手势也不使用速度估计器。

## 剩余成本

局部 point mutation/upload 已落地；整笔 raw/derived 存储、全量 active AABB 重算、metadata 同步、窗口算法及端到端测量的剩余问题见 [滑窗口笔画回填成本](../hardening/sliding-window-stroke-backfill-cost.md)。暂不引入复杂局部 bounds 结构或帧级 batching，也不承诺所有位置或半径变化完全无跳变。
