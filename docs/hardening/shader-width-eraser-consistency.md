[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Shader reference radius 与橡皮擦语义

`Point.radius` 是调用方传入的默认圆形几何最终 world-space 半径，同时也是 Host 建立 Stroke reference bounds 与 CPU/WASM 橡皮擦命中的参考半径。默认 Material 使用它作为单点半径，并在线段上对端点半径线性插值；有效正有限半径因此覆盖默认几何。App 在传入 Point 前完成 pressure 与速度的折算，SDK 不保存这些原始属性。

自定义 Material 只能读取 Point 的 position 与 radius，不能读取已移除的 pressure、viewportSpeed、tilt 与 orientation；仍可在 vertex stage 扩张 raster geometry 并自行避免或扩张依赖 Stroke reference bounds 的 GPU early culling，因此可以在 reference bounds 外产生 coverage。

CPU/WASM 橡皮擦仍只按 Point.radius 命中，且其 Segment 行为与默认 Material 的 Segment 采样不保证一致。自定义 Material 的视觉范围也允许与橡皮擦命中范围不一致：超出参考半径的可见像素可能无法被对应位置的橡皮擦命中；参考半径的保守部分也可能在未见 coverage 时命中。橡皮擦 Segment 一致性不属于本次 Point 输入调整。默认 Material 下已确认的离散 Point 判定遗漏连续笔画 Segment 问题，单独记录于 [橡皮擦对连续笔画 Segment 的命中漏判](eraser-segment-collision.md)。
