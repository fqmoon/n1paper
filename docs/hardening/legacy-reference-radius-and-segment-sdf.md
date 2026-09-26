[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Reference radius 语义与变半径 Segment SDF 遗留项

## 历史兼容债务（已被版本升级取代）

以下记录的是旧 `referenceRadius` 阶段的临时债务，不是现役接口说明：当时 Host 将默认几何最终半径写入 `referenceRadius`，却未升级 PNTS / Shader API 字段布局，旧数据与 Shader 因此可能被静默重新解释。现在 Point 只保存 `x`、`y`、`radius`，PNTS 为 v4（每点 12 bytes），Shader API 为 v5。旧 PNTS v3 导入报告不兼容；旧 Shader 访问移除字段需手动迁移。现役接口见 [Shader API v5](../../packages/sdk/src/shader-api.md)。

## Segment 几何精度

当前默认 Segment 对世界位置先求中心线最近参数 `k`，再计算 `center = mix(first.position, second.position, k)` 与 `radius = mix(first.radius, second.radius, k)`，最终距离为 `length(world_position - center) - radius`。

这种 `nearest_k + lerp(radius)` 近似不是严格的变半径圆扫掠并集 SDF：当半径沿段变化时，距离最小的圆盘参数未必等于离中心线最近参数；在端点圆盘覆盖和过渡附近可能出现距离/coverage 失真。此任务有意接受该 Segment 过渡，不实现精确变半径 SDF。应另立任务研究目标几何、精确距离和性能。

CPU/WASM eraser 的 Segment 命中与默认 Shader Segment 几何的一致性不属于本任务，也不由本文承诺。
