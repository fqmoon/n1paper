[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# BVH 内部测试钩子与 Metadata 清理

## 当前状态

BVH 相关实现中有几项可评估的内部清理项：

- `SpatialIndex.force_allocation_failure` 位于生产 `SpatialIndex` 结构和分配逻辑中，用于测试 optional index 的分配失败路径；它不是公开 WASM 方法。
- GPU spatial metadata 中的 `generation` 会由 Host 写入 uniform，但 WGSL 当前不读取该字段。
- `SpatialGpuObject.setUseBvhForDebug()` 留在 production 实现中供测试切换 BVH 与 brute-force 查询；它不是 package 根导出的 SDK API，但会保留一个运行时开关及对应分支。

相关实现与测试：

- `packages/sdk/wasm/src/spatial_index.h`
- `packages/sdk/wasm/src/spatial_index.c`
- `packages/sdk/wasm/tests/stroke_codec_test.c`
- `packages/sdk/src/spatial-gpu-object.ts`
- `packages/sdk/src/shader-abi-prelude.wgsl`
- `packages/sdk/src/bvh-render.test.mjs`

## Hardening 目标

评估能否减少生产代码中的测试专用状态、未使用 GPU metadata 和调试开关，同时保留必要的故障路径测试能力及 BVH / fallback 行为验证。

## 约束与验收

- 分配失败路径仍需可测试；若移除生产结构中的故障注入字段，应提供不进入生产逻辑的测试替代手段，并继续覆盖索引分配失败后的 fallback 正确性。
- `generation` 同时参与 WASM spatial index 版本跟踪及 `SpatialGpuObject.sync()` 的上传判定。仅 WGSL uniform 中未读取的副本当前看似冗余；评估清理时不得误删 Host/WASM 仍依赖的 generation 机制。
- 移除 `setUseBvhForDebug()` 前，应替换依赖它的 BVH 与 brute-force 像素一致性测试能力；不得削弱生产查询语义验证。
- 任何 GPU metadata layout 调整都必须同步更新 Host 写入和 WGSL 定义，并验证 GPU binding/layout 与查询行为；不因此改变公开 SDK 或 WASM API。
