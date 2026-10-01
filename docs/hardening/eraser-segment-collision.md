[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 橡皮擦对连续笔画 Segment 的命中漏判

## 状态与范围

记录为后续 hardening，尚未实现修复。本待办针对默认 Material 下连续笔画与 CPU/WASM 擦除命中之间的不一致，不调整 App 工具状态、固定擦除宽度、PAPER 格式或擦除取消语义。

用户反馈橡皮擦难以生效；代码调查确认存在下述可构造的漏判，但尚未通过用户现场数据确认每次失败都由这一问题造成。

## 当前问题与代码依据

- 默认 Material 在 `packages/sdk/src/stroke.wgsl` 的 `segment_sample()` 中连接相邻 Point，并按中心线最近参数插值端点半径，形成连续的可见笔画。
- `packages/sdk/src/layer.ts` 的 `eraseStrokes()` 将相邻擦除输入连接为 world-space 运动 Segment，再调用 WASM 命中检测。
- `packages/sdk/wasm/src/algorithm.c` 的 `check_stroke_segment_collision()` 只遍历笔画的离散 Point，计算每个 Point 到擦除运动 Segment 的距离；距离不大于“擦除半径 + Point.radius”时才命中。
- 当前判定已计入 Point 自身半径，但未检测相邻 Point 之间的笔画 Segment。因此，擦除轨迹穿过可见线段、却远离其端点时会漏判；静止点击线段中间也可能漏判。

一个可由代码直接推导的反例：笔画只有 `(0, 0)` 和 `(1, 0)` 两个 Point，半径均为 `0.003`；橡皮从 `(0.5, -0.1)` 移动到 `(0.5, 0.1)`，半径为 `0.001`。运动轨迹穿过可见笔画中心，但两个 Point 到该轨迹的距离均为 `0.5`，大于半径和 `0.004`，当前算法返回未命中。

## 暴露条件与影响

- 采样点稀疏、快速绘制产生较长 Segment、笔画较细或擦除半径较小时，漏判更容易出现。
- App 工具状态改造后，擦除宽度固定为 UI Width `1`，对应 world-space radius `0.001`；此前 App 擦除半径为 `0.02`。半径缩小 20 倍可能暴露原来被较大命中范围掩盖的问题，不代表缺陷由工具状态拆分引入。
- 固定 world-space 半径的屏幕尺寸随 viewer zoom 和画布 CSS 宽度变化。视图缩小时命中范围更小，但这与笔画 Segment 漏判是不同问题。
- 增大擦除半径只能缓解，不能作为补齐连续笔画命中检测的替代方案。

## Hardening 目标与边界

- 擦除命中应覆盖连续笔画 Segment，不能仅因擦除路径远离离散采样点而漏掉确定的交叉。
- 明确默认 Material 的变半径 Segment 与 CPU 命中几何之间的契约；不在本记录中预先指定精确 SDF、具体算法、空间索引或性能优化方案。
- 保留命中后删除整条 Stroke 的现有语义，以及时间线、Undo/Redo 和手势生命周期行为；不扩展为局部切割笔画。
- 保持 App 擦除固定宽度及 world-space radius 契约，不通过读取 Layer Brush、增加 pressure/speed 调制或改用屏幕像素半径绕过问题。
- 自定义 Material 的视觉扩张与参考半径不一致属于另一项语义边界，见 [Shader reference radius 与橡皮擦语义](shader-width-eraser-consistency.md)。
- 擦除取消并非回滚，相关行为仍按 [Stroke 取消语义待办](stroke-cancel-semantics.md) 单独处理。

## 后续验收范围

- 真实 WASM 路径覆盖上述稀疏、等半径笔画的中间交叉反例，以及静止点击线段中间；不能只 mock 命中返回值。
- 覆盖单 Point、重复 Point/退化 Segment、端点命中、平行靠近、斜向交叉和明确不相交的情况，防止修复引入明显误判。
- 在变半径几何契约明确后，覆盖端点半径差异较大的 Segment 和边界行为。
- 验证 AABB 提前排除不会过滤本应命中的连续 Segment。
- 覆盖 pan/zoom 后的坐标转换及小擦除半径场景；world-space 中相同相交关系不因视图变换而改变。
- 验证有效命中、空擦除及 Undo/Redo 的内容、时间线与渲染同步行为，并补充 App 输入到真实 SDK/WASM 的回归路径。

当前 App/Input 测试主要验证工具状态和参数接线，已有 Layer 命中测试使用 mock；它们不能代替连续笔画几何命中的验收。
