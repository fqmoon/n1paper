[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Shader 速度坐标系一致性待办

## 背景

笔画的速度参与粗细计算：

```text
speed = distance / timestampDelta
widthFactor = max(0.3, 1 - speed × 100)
```

原 CPU 实现以输入的 view-space 坐标计算 `distance`；默认 Material 改在 Shader 中以相邻 Point 的 world-space position 计算。因此同一笔势在不同 viewer zoom 下会得到不同的速度和粗细因子。

## 风险

若速度与用户屏幕上的移动速度相关，world-space 计算会使 zoom 改变笔迹粗细；若速度应描述文档中的物理路径，原 view-space 实现则不符合该语义。两种实现不能仅因公式相同而视为行为等价。

此外，Point 仅存储 world position 和 timestamp。Shader 无法从 Point 数据恢复采样时的 view-space 距离；它读取当前 Viewer 也不能可靠还原采样时的 zoom。

## 后续要求

在调整默认 Material 的速度宽度规则前，明确并验证以下语义：

- 速度度量采用 view space 还是 world space，以及 zoom 改变后同一笔势应有的粗细行为；
- 速度所用坐标必须在采样时确定。若选择 view space，需将所需距离、zoom 或等价数据随 Point 持久化，不能由 Shader 的当前 Viewer 推断；
- CPU/WASM、默认 Material 与导入后重放对同一 Point 序列必须采用一致的速度语义；
- 为至少两个不同 zoom 的相同屏幕轨迹，以及相同 world 轨迹，建立可观察的回归条件。

本待办不改变现有 Point storage 格式、默认 Material 或输入采样行为。
