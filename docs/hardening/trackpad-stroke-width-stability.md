[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 触摸板笔画粗细稳定性待办

## 现象

启用 `pointermove.getCoalescedEvents()` 后，笔记本触摸板绘制的笔画粗细抖动更明显。触摸板移动本身不够平滑、摩擦感较强时尤为明显。

## 已知原因

触摸板通常作为 `pointerType === 'mouse'` 输入。App 将其 pressure 标记为缺失值 `-1`，因此粗细不受 pressure 影响，而由相邻 sample 的速度决定：

```text
speed = distance / timestampDelta
width = baseWidth × max(0.3, 1 - speed × 100)
```

展开 coalesced samples 后，原先由浏览器事件合并掩盖的高频位置和时间间隔波动会逐点参与速度计算，直接表现为宽度变化。

## 边界

- 当前 coalesced event 实现必须保留全部原始 sample，不能为缓解抖动而在 DOM 输入层丢弃、插值或重排 sample。
- 不在此待办中修改 SDK Stroke API、WASM API 或双指手势处理。
- `pointerup` endpoint 的补齐语义保持不变。

## 后续方向

单独设计笔画稳定性方案，并先区分以下现象：

- 中心线抖动：位置采样噪声，需要评估路径平滑或滤波。
- 粗细抖动：速度估计或宽度响应过于敏感，需要评估速度/宽度平滑。
- 仅收笔末端异常：检查 `pointerup` endpoint 与最后一个 move sample 的重合及属性差异。

方案应保留 pen pressure 的表达能力，并为 mouse/trackpad 与 pen 输入分别定义可验证的行为和回归测试。
