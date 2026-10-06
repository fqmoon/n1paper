[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 架构决策记录 (ADR)：pointerup 只结束 Stroke，不补绘制点

## 状态

已批准 (Accepted)，已实现并验证（2026-10-06）。根目录 `npm test` 通过：58 个测试文件、859 项测试。

本决策取代 [动态笔触粗细设计](stroke-thick.md) 中关于保持 `pointerup` endpoint 补齐语义的约定；其余速度、半径及 coalesced sample 保留规则继续适用。

## 背景

此前 App 在 `pointerup` 时无条件将事件转成 Point，并通过普通 MOVE 路径计算速度和半径后写入 SDK。若 UP 与最后一个 MOVE 同坐标，入段速度为零，速度因子回到最大值；对于忽略 pressure 的 mouse/trackpad，尾点可能比快速运动时的半径大约 3.33 倍。同坐标的不同半径 Point 在默认几何中形成较大的端点圆，因此零长度尾段仍可能产生明显粗尾。此前的观测见 [Pointer Events 采样调查](../investigations/pointer-event-sampling.md)。

[Pointer Events 规范](https://www.w3.org/TR/pointerevents3/#the-pointerup-event)将 UP 定义为离开 active buttons state，并规定浏览器产生的 UP pressure 为零。它不保证 UP 坐标与最后一个 MOVE 相同，也不规定应用应如何生成笔迹。本决策选择将 UP 用作结束边界，不把释放事件转换成新的绘制样本。

## 决定

- `pointerdown` 继续产生 Stroke 起点，初始化位置和时间基准；首点速度与半径规则保持现状。
- `pointermove` 继续使用 `getCoalescedEvents()`，按原始顺序保留全部 coalesced sample；没有可用 coalesced sample 时使用外层 MOVE，不重复处理二者。
- `pointerup` 只执行结束和输入状态清理，不向绘制或擦除 Stroke 追加 Point，也不使用其位置、pressure 或 timestamp 重新计算绘制半径。即使 UP 坐标不同，也不补点。
- Stroke 的最终位置取最后一个已接受的 MOVE sample；没有 MOVE 时，保留 DOWN 产生的单点 Stroke。
- `pointercancel`、强制结束和多指手势继续遵守现有行为。

## 取舍与后果

接受最后一个 MOVE 与 UP 位置不同导致路径未延伸至释放坐标的可能性，以保持 Stroke 只由 DOWN 起点和 MOVE 样本构成。未采纳“仅在坐标不同时补 UP，并继承最后半径”的方案，因为它仍将释放坐标作为新的笔迹输入。

这项改变与是否展开 coalesced 无关，也不通过过滤 MOVE sample 解决宽度问题。MOVE 中的零位移、压力变化、非正时间差以及首点粗细仍需按各自语义处理；本决策不包含速度平滑、起笔半径调整或收笔 taper。

改变发生在 App 输入边界，不修改 SDK Point、PNTS 或 Shader API；已保存 Stroke 的尾点和半径保持原样。回归测试已覆盖 UP 与 MOVE 同坐标、不同坐标、只有 DOWN/UP、coalesced 顺序，以及 draw/erase 的 UP 均不追加 Point。
