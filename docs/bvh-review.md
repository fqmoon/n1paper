[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# BVH 渲染改动审查记录

本文只保留 BVH 渲染审查中尚未解决的风险与待验证事项。Layer 当前使用[完整输入与 full-rebuild](adr/full-layer-rebuild.md)；旧增量路径已移除。

## 1. 线性路径缺少空间裁剪

**结论：成立；没有使用 BVH 的路径会逐段检查可见笔画。**

当前 `consider_stroke_linear` 会遍历每个可见 stroke 的所有 segment，没有 stroke 或 segment AABB 裁剪，也没有在获得完全覆盖样本后提前退出：

- stroke AABB 裁剪；
- segment AABB 裁剪；
- 在已获得完全覆盖样本后按 `min_distance <= -anti_alias` 提前退出。

这影响空间索引不可用时的回退路径、测试中关闭 BVH 的路径，以及正常 BVH 路径中的未索引后缀。未索引后缀包含近期提交的笔画和绘制中的 active stroke；其实际成本取决于后缀规模与笔画长度。

相关位置：

- `packages/sdk/src/stroke.wgsl`
- `packages/sdk/src/spatial-gpu-object.ts`

## 2. 接口与测试钩子清理项

**结论：成立；多数为低优先级维护问题。**

- `force_allocation_failure` 是编入生产结构体和逻辑中的内部测试钩子，但未作为公开 WASM 方法暴露。
- spatial metadata 的 `generation` 字段会写入 uniform，但 WGSL 未读取。
- `setUseBvhForDebug` 留在 production 实现中供测试切换；它不是 package 根导出的 SDK API，但仍增加运行时代码分支。

相关位置：

- `packages/sdk/wasm/include/sd/sd.h`
- `packages/sdk/wasm/src/spatial_index.h`
- `packages/sdk/src/n1paper-core.ts`
- `packages/sdk/src/spatial-gpu-object.ts`
- `packages/sdk/src/shader-abi-prelude.wgsl`
- `packages/sdk/src/bvh-render.test.mjs`

## 建议优先级

1. 为线性路径增加保守的 AABB 裁剪；提前退出需确认输出语义不变。
2. 评估是否移除生产构建中的测试钩子、未使用 metadata 和调试开关。

BVH 重建与 GPU 同步成本及其待验证事项见[独立 Hardening 文档](hardening/bvh-rebuild-and-sync-cost.md)。
