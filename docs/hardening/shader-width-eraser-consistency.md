[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Shader reference radius 与橡皮擦语义

`Point.referenceRadius` 是 Host 写入时计算的默认圆形几何最终半径，同时也是 Host 建立 Stroke reference bounds 与 CPU/WASM 橡皮擦命中的参考半径。默认 Material 使用它作为单点半径，并在线段上对端点半径线性插值；有效非负有限半径因此覆盖默认几何。pressure 与速度的折算在 Point 写入阶段完成。

自定义 Material 仍可使用 Point 中原样保留的 pressure、viewportSpeed、tilt 与 orientation 自行定义外观，也可以在 vertex stage 扩张 raster geometry 并自行避免或扩张依赖 Stroke reference bounds 的 GPU early culling，因此可以在 reference bounds 外产生 coverage。

CPU/WASM 橡皮擦仍只按 `referenceRadius` 命中，且其 Segment 行为与默认 Material 的 Segment 采样不保证一致。自定义 Material 的视觉范围也允许与橡皮擦命中范围不一致：超出 reference radius 的可见像素可能无法被对应位置的橡皮擦命中；reference radius 的保守部分也可能在未见 coverage 时命中。橡皮擦 Segment 一致性不属于默认半径前移任务。
