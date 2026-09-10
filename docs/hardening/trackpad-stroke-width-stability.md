[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 触摸板笔画粗细稳定性待办

## 现象

启用 `pointermove.getCoalescedEvents()` 后，笔记本触摸板绘制的笔画粗细抖动更明显。触摸板移动本身不够平滑、摩擦感较强时尤为明显。

## 当前速度数据流

触摸板通常作为 `pointerType === 'mouse'` 输入。App 将其 pressure 标记为缺失值 `-1`，因此粗细不受 pressure 影响，而由每个 Point 的 `viewportSpeed` 决定。

`viewportSpeed` 在输入采样时计算，是该 Point 相对前一点的入段速度：

```text
viewportSpeed = viewport 位移 / viewport 宽度 / 经过时间（秒）
```

它的单位是 `viewport-width / second`；`viewportSpeed = 1` 表示每秒移动一个 viewport width。首点以及 timestamp delta 非正时，`viewportSpeed` 仍为有限值。该值作为持久化 Point 属性传递给 Shader，默认 Material 直接使用它，而不是从 world position、timestamp 或当前 viewer zoom 重新推导速度。默认宽度规则为：

```text
width = baseWidth × max(0.3, 1 - viewportSpeed × 0.1)
```

Shader 在宽度计算前将 `viewportSpeed` 规范化到 `[0, 7]`：NaN、`-Infinity` 和有限负数变为 `0`，`+Infinity` 变为最大有效速度 `7`，有限值大于 `7` 也限制为 `7`。这只是 Shader 输入边界，不是速度滤波。

展开 coalesced samples 后，全部原始位置和时间间隔波动仍会逐点进入 Point 序列和对应的 `viewportSpeed`，因此仍可能直接表现为宽度变化。把速度改为 viewport-relative 单位并持久化、公开给 Shader，改变了数据流和 ABI，但本身没有进行速度滤波，也不承诺消除 trackpad 抖动。

## 边界

- 展开 coalesced event 时必须保留全部原始 sample，并按原始顺序逐点进入 Point 序列；不能为缓解抖动而在 DOM 输入层丢弃、插值或重排 sample。
- `pointerup` endpoint 的补齐语义保持不变，包括其与最后一个 move sample 的关系。
- `viewportSpeed` 的单位和存储位置是破坏性升级的一部分；旧 Point 数据无需兼容，也不为旧 Shader ABI 或旧材质提供兼容承诺。
- Shader 必须执行上述 `viewportSpeed` 规范化；该边界处理不应被表述为 trackpad 稳定性保证。
- 不在此待办中修改 SDK Stroke API、WASM API 或双指手势处理。
- 本待办不把 viewport-relative 速度的引入当作滤波方案；速度滤波仍需独立定义。

## 后续方向

单独设计笔画稳定性方案，并先区分以下现象：

- 中心线抖动：位置采样噪声，需要评估路径平滑或滤波。
- 粗细抖动：`viewportSpeed` 估计或宽度响应过于敏感，需要独立评估速度/宽度平滑；方案不能以丢弃、插值或重排原始 coalesced samples 为代价。
- 仅收笔末端异常：检查 `pointerup` endpoint 与最后一个 move sample 的重合及属性差异，同时保持既有 endpoint 语义。

方案应保留 pen pressure 的表达能力，并为 mouse/trackpad 与 pen 输入分别定义可验证的行为和回归测试。测试还应覆盖首点、非正 timestamp delta、coalesced sample 顺序及导入后 Shader 对持久化 `viewportSpeed` 的复用。
