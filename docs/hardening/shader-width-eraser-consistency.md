[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Shader 宽度与橡皮擦一致性待办

## 背景

Point 的 `width` 计划改为笔迹的最大允许半径，实际视觉半径可由 BrushMaterial Shader 根据 position、time、pressure 等输入缩小。橡皮擦碰撞目前在 CPU/WASM 侧以 Point width 参与判定。

## 风险

若 Shader 可渲染出超过 CPU 碰撞所采用范围的像素，用户可能看到笔迹却无法擦除其边缘；反之，过宽的保守碰撞范围可能擦除视觉上未接触的笔迹。

## 后续要求

在引入可变 Shader 宽度或允许 Material 扩大 Point width 前，定义并验证以下语义：

- Point 的最大允许半径、GPU raster/culling 范围与 CPU 橡皮擦碰撞范围之间的关系；
- 默认 Material 的可见范围与橡皮擦命中范围是否要求一致，以及允许的容差；
- 自定义 Material 超出 Point 最大宽度时，是禁止、声明额外保守范围，还是接受不同的橡皮擦语义；
- 单点、相邻重复点以及输入属性缺失时的命中行为。

本待办不改变当前橡皮擦实现或 Point storage 格式。
