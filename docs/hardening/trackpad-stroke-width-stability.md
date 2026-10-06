[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 触摸板笔画粗细稳定性待办

## 现象

启用 `pointermove.getCoalescedEvents()` 后，笔记本触摸板绘制的笔画粗细抖动更明显。触摸板移动本身不够平滑、摩擦感较强时尤为明显。

## 当前速度数据流

触摸板通常作为 `pointerType === 'mouse'` 输入。App 将其 pressure 标记为缺失值 `-1`，对应的 pressure 因子为 `1`。App 输入层处理每个样本：

```text
CanvasInput：timestamp + position + pressure
    ↓
viewportSpeed（相对前一个输入样本）
    ↓
App 根据 Brush baseWidth、pressure、viewportSpeed 计算 radius
    ↓
SDK Point { x, y, radius }
```

`viewportSpeed = viewport 位移 / viewport 宽度 / 经过时间（秒）`，单位为 `viewport-width / second`；`viewportSpeed = 1` 表示每秒移动一个 viewport width。首个样本或 timestamp delta 非正时，App 返回 `0`。App 将速度按现有规则规范化到 `[0, 7]`（NaN、`-Infinity` 和负值变为 `0`，`+Infinity` 和大于 `7` 的值变为 `7`），以 `max(0.3, 1 - normalizedSpeed × 0.1)` 作为速度因子，并与 pressure 因子和 `baseWidth` 相乘得到最终 world-space `radius`。这只是速度响应，不是速度滤波。

输入层的 timestamp、pressure 和 `viewportSpeed` 不随 Point 持久化；Shader 无法读取它们，只能读取已保存的半径。展开 coalesced samples 后，原始位置与时间间隔的波动仍参与逐点速度和半径计算，因此最终可能表现为 radius 抖动。改用 viewport-relative 单位本身并不会滤除抖动。

## 边界

- 展开 coalesced event 时保留全部原始 sample，按原始顺序逐点处理；不能为缓解抖动而丢弃、插值或重排 sample。
- `pointerup` 边界遵循 [pointerup 只结束 Stroke，不补绘制点](../adr/0001-pointerup-stroke-end.md)：不再追加 endpoint。App 输入实现已更新；MOVE 原始 sample 保留约束继续适用。
- SDK 仅接收 `{x, y, radius}`；不在此待办中修改 Point / PNTS v4 / Shader API、WASM API 或双指手势处理。
- App 对速度的规范化不是 trackpad 稳定性保证；后续滤波属于 App/input 层问题。

## 后续方向

单独设计笔画稳定性方案，并先区分以下现象：

- 中心线抖动：位置采样噪声，需要评估路径平滑或滤波。
- 粗细抖动：`viewportSpeed` 估计或宽度响应过于敏感，需要独立评估 App 输入速度／半径平滑；方案不能以丢弃、插值或重排原始 coalesced samples 为代价。
- 仅收笔末端异常：UP 不补点决策已落实；若末端异常仍出现，再调查最后几个 MOVE sample 的速度及压力，不恢复 UP 补点。

方案应保留 pen pressure 的表达能力，并为 mouse/trackpad 与 pen 输入分别定义可验证的行为和回归测试。测试还应覆盖首点、非正 timestamp delta、coalesced sample 顺序及导入后仅复用已保存的 Point `radius`，而不是复算或让 Shader 读取原始速度。
