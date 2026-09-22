[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# BVH 渲染改动审查记录

本文记录对当前暂存 BVH 渲染改动的只读审查结论。

## 1. 增量绘制每帧重建并上传完整 history

**结论：成立；最高优先级性能风险。**

增量绘制期间会构造 history 与 active stroke 拼接后的 transient input，再通过 `writeAllData` 上传全部 points 和 strokes。因此每个采样帧都有：

- WASM 到 JS 的 history 数据复制；
- JS 中的拼接与 active point index 修正；
- history 加 active 的完整 GPU buffer 上传。

drawing points buffer 的增长步长为 `2 * sizeofPoint`，即当前 ABI 下的 96 字节。容量不够时会创建新 GPU buffer、复制旧 buffer，并重建 bind group。

严格说扩容不是每帧必然发生，而是容量不足时发生，通常随 active point 增长约每两点发生一次；但完整数据复制和上传确实发生在每个增量绘制帧。

相关位置：

- `packages/sdk/src/layer.ts`：增量绘制路径
- `packages/sdk/src/drawing-render-input.ts`：完整 transient input 构造
- `packages/sdk/src/render-context.ts`：drawing buffer 初始增长步长
- `packages/sdk/src/strokes-gpu-object.ts`：扩容、copy 和 bind group 重建

## 2. 线性回退路径失去旧 shader 的早期裁剪

**结论：成立；索引不可用时有明确性能回退。**

新 `consider_stroke_linear` 会遍历每个可见 stroke 的所有 segment，但没有旧实现中的：

- stroke AABB 裁剪；
- segment AABB 裁剪；
- 在已获得完全覆盖样本后按 `min_distance <= -anti_alias` 提前退出。

这影响索引构建失败、使用旧 WASM、或测试中关闭 BVH 的情况。正常 BVH 路径仍会对 active suffix 使用线性扫描，但 active stroke 通常较小。

相关位置：

- `packages/sdk/src/stroke.wgsl`
- `packages/sdk/src/spatial-gpu-object.ts`

## 3. shader 固定栈满时静默漏掉子树

**结论：机制成立，但当前 C builder 生成的数据下几乎不可达。**

stroke 和 segment BVH 遍历各有固定 64 项栈。栈空间不足时，shader 不压入两个子节点，也不回退到线性扫描，导致该子树的候选笔画被静默跳过。

当前 C builder 采用叶子大小为 4 的二分平衡树。在 `u32` 规模内，树深和 DFS pending stack 都明显小于 64，因此正常 builder 输出不会触发该分支。它仍是未来修改 builder、输入损坏或 ABI 不一致时的隐蔽失效模式。

相关位置：

- `packages/sdk/src/stroke.wgsl`
- `packages/sdk/wasm/src/spatial_index.c`
- `packages/sdk/wasm/src/spatial_index.h`

## 4. NULL roots 指针以非零长度读取 WASM 地址 0

**结论：成立；当前通常无像素错误，但 ABI 语义不干净。**

索引失败后 C 会释放 `stroke_segment_roots` 并将其置为 NULL，同时 root count 清零。JS 上传 roots 时却使用文档 stroke count 计算字节长度；当文档非空时，会从 WASM 地址 0 复制数据。

当前 metadata 会禁用 BVH，shader 不读取该 buffer，所以通常不会直接影响渲染。但这会产生无效上传，并依赖隐含前提，未来改变 gating 逻辑时可能演变为错误。

应导出并使用 `stroke_segment_root_count`，或由 snapshot ABI 明确返回 roots 的长度。

相关位置：

- `packages/sdk/wasm/src/spatial_index.c`
- `packages/sdk/wasm/src/sd.c`
- `packages/sdk/src/spatial-gpu-object.ts`

## 5. 接口、测试钩子和 benchmark 日志清理项

**结论：成立；多数为低优先级维护问题。**

- `sd_spatial_rebuild` 已在 C header、实现和 TS ABI 中导出，但仓库没有 JS 调用者；可删除。
- `force_allocation_failure` 是编入生产结构体和逻辑中的内部测试钩子，但未作为公开 WASM 方法暴露。
- spatial metadata 的 `generation` 字段会写入 uniform，但 WGSL 未读取。
- `setUseBvhForDebug` 留在 production 实现中供测试切换；它不是 package 根导出的 SDK API，但仍增加运行时代码分支。
- 第一个 BVH browser test 无条件跑八帧 benchmark 并打印日志；第二个测试也因显式开启 benchmark 而打印日志。

相关位置：

- `packages/sdk/wasm/include/sd/sd.h`
- `packages/sdk/wasm/src/spatial_index.h`
- `packages/sdk/src/n1paper-core.ts`
- `packages/sdk/src/spatial-gpu-object.ts`
- `packages/sdk/src/shader-abi-prelude.wgsl`
- `packages/sdk/src/bvh-render.test.mjs`

## 6. 当前 benchmark 不能支持 BVH 性能结论

**结论：成立。**

当前 benchmark 仅能证明小型手工场景中，新 BVH 与新 brute-force 路径像素结果一致；不能证明 BVH 在真实复杂文档中更快或更慢。

限制包括：

- 固定 64×64 画布；
- 每轮创建 texture 和 readback buffer，并执行 `mapAsync()`；
- 每种路径仅测量八帧；
- 没有 warm-up、重复试验、统计量和设备记录；
- 索引由测试手工构造，并非 C/WASM builder 的端到端数据。

因此此前的具体毫秒数可作为进一步调查的信号，不应据此做性能结论。

相关位置：

- `packages/sdk/src/bvh-render.test.mjs`

## 建议优先级

1. 消除绘制期间 history 的逐帧全量复制和上传，改为常驻 history GPU 数据加 active suffix，或采用等价的局部更新方案。
2. 为线性回退恢复保守的 AABB 裁剪；提前退出需在确认输出语义不变后再恢复。
3. 为固定栈满提供正确性优先的回退，而不是丢弃子树。
4. 修正 roots pointer/count ABI。
5. 清理未使用导出、测试钩子、无效 metadata 和测试日志，并建立独立的真实规模性能基准。
