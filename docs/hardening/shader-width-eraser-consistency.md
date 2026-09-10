[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Shader reference radius 与橡皮擦语义

`Point.referenceRadius` 是 Host 建立 Stroke reference bounds 和 CPU/WASM 橡皮擦命中的几何参考半径，不是 User Shader 最终视觉半径的上限。

默认 Material 的可见范围不超过该半径。自定义 Material 可以在 vertex stage 扩张 raster geometry，并自行避免或扩张依赖 Stroke reference bounds 的 GPU early culling，因此可以在 reference bounds 外产生 coverage。

CPU/WASM 橡皮擦仍只按 `referenceRadius` 命中。故自定义 Material 的视觉范围允许与橡皮擦命中范围不一致：超出 reference radius 的可见像素可能无法被对应位置的橡皮擦命中；reference radius 的保守部分也可能在未见 coverage 时命中。该差异是自定义 Material 的允许语义，而非默认 Material 的行为保证。
