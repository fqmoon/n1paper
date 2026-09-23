[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Reference radius 语义与变半径 Segment SDF 遗留项

## 已接受的临时兼容债务

Host 在 Point 写入时已将 `referenceRadius` 计算为默认圆形几何的最终 world-space 半径，但 PNTS 版本、48-byte stride、codec layout、Shader ABI 字段布局和 Shader API 版本均保持不变。旧 PNTS 中按旧语义保存的半径，以及旧 Shader API v4 源码，都会被当前运行时静默按新语义解释；旧 Shader 可能对已折算的半径再次应用 pressure/speed 因子。没有文件迁移或旧 Shader 兼容保证。后续应独立评估是否需要版本化迁移机制。

## Segment 几何精度

当前默认 Segment 对世界位置先以 `nearest_k` 求到中心线的最近参数，再计算 `center = mix(first.position, second.position, k)` 与 `radius = mix(first.referenceRadius, second.referenceRadius, k)`，最终距离为 `length(world_position - center) - radius`。

这种 `nearest_k + lerp(radius)` 近似不是严格的变半径圆扫掠并集 SDF：当半径沿段变化时，距离最小的圆盘参数未必等于离中心线最近参数；在端点圆盘覆盖和过渡附近可能出现距离/coverage 失真。此任务有意接受该 Segment 过渡，不实现精确变半径 SDF。应另立任务研究目标几何、精确距离和性能。

CPU/WASM eraser 的 Segment 命中与默认 Shader Segment 几何的一致性不属于本任务，也不由本文承诺。
