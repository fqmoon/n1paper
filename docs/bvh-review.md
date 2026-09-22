[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# BVH 渲染改动审查记录

本文记录对当前 BVH 渲染改动的只读审查结论，并同步后续修正状态。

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

## 4. roots pointer/count ABI

**结论：此前问题已修复。**

早期版本中，索引失败后 C 会释放 `stroke_segment_roots` 并将其置为 NULL，同时 root count 清零，但 JS 上传 roots 时曾使用 document stroke count 计算字节长度，存在从 WASM 地址 0 读取非零长度数据的风险。

当前实现已经改为使用：

`sd_spatial_get_stroke_segment_root_count(context) * 4`

计算上传长度，因此在 root count 为 0 时不会再读取 NULL roots。该问题保留在文档中作为历史审查记录，但不再属于当前缺陷。

相关位置：

- `packages/sdk/src/spatial-gpu-object.ts`
- `packages/sdk/wasm/src/sd.c`
- `packages/sdk/wasm/src/spatial_index.c`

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

## 7. BVH traversal 未采用 near-first 顺序

**结论：成立；属于查询阶段的进一步性能优化，不影响渲染正确性或 stroke 覆盖顺序。**

当前 stroke BVH 与 segment BVH 都采用固定 DFS 顺序。shader 将左右 child 压入栈，但不会比较两个 child 对当前 pixel 的距离下界，因此不会优先访问更近的 child。

BVH 的剪枝依赖当前已经找到的 `min_distance`。如果先访问较近的 child，通常可以更早得到更小的 `min_distance`，随后更多远处节点会满足“无法改善当前结果”的条件，从而整棵跳过。

当前过程近似为：

```text
node
├─ left
└─ right

固定 DFS
→ 先访问哪边与当前 pixel 的空间距离无关
→ min_distance 可能收紧较慢
→ 额外访问部分本可后续剪掉的节点
```

可考虑改为：

```text
计算 left 的距离下界
计算 right 的距离下界
        ↓
优先访问下界更小的 child
        ↓
尽早得到较小 min_distance
        ↓
提高后续 subtree pruning 比例
```

实现时不需要改变最终 `sample_wins` 规则，也不应改变 SDF 最近距离结果。该优化只改变候选节点的访问顺序，不改变 stroke 覆盖语义。

需要注意：near-first 不应在缺少真实规模数据时被视为主要瓶颈。若当前 BVH 已经把每像素实际 segment evaluation 压到很低，排序 child 本身的额外比较也可能抵消部分收益。应先在复杂文档和高 zoom 场景记录：

- 每像素访问的 BVH node 数；
- 每像素实际执行的 segment distance 数；
- 放大前后两者的变化；
- near-first 前后的 node/segment visit 变化。

相关位置：

- `packages/sdk/src/stroke.wgsl`

## 8. strokeEnd 会全量重建并同步空间索引

**结论：成立；大型文档下可能形成“抬笔卡顿”，但与 fragment 查询性能是不同问题。**

当前 `StrokeContext_concat()` 会调用 `SpatialIndex_rebuild()`，因此每次完成一笔后都会重新构建：

- 全部 segment 数据；
- 每个 stroke 的 segment BVH；
- 顶层 stroke BVH。

随后 `_syncSpatialIndex()` 会将新的索引重新同步到 GPU。当前 `SpatialGpuObject.sync()` 通过重新创建 storage buffer 并重建 bind group 完成更新。

因此 BVH 改善了静态渲染阶段的 fragment 查询复杂度，但也引入了一个独立的提交阶段成本。文档规模增大后，应单独测量 strokeEnd 的 CPU rebuild、WASM→JS copy、GPU upload 和 bind group rebuild 时间。

相关位置：

- `packages/sdk/wasm/src/stroke_context.c`
- `packages/sdk/wasm/src/spatial_index.c`
- `packages/sdk/src/layer.ts`
- `packages/sdk/src/spatial-gpu-object.ts`

## 建议优先级

1. 建立真实规模 benchmark，重点记录 BVH node visits、segment evaluations、不同 zoom 下的变化，以及 strokeEnd rebuild 时间。
2. 消除绘制期间 history 的逐帧全量复制和上传，改为常驻 history GPU 数据加 active suffix，或采用等价的局部更新方案。
3. 如果实际查询仍访问较多节点，加入 near-first traversal，优先访问距离下界更小的 child。
4. 评估并优化 strokeEnd 的全量 SpatialIndex rebuild / GPU sync；文档规模增长后可考虑增量索引更新。
5. 为线性回退恢复保守的 AABB 裁剪；提前退出需在确认输出语义不变后再恢复。
6. 为固定栈满提供正确性优先的回退，而不是丢弃子树。
7. 清理未使用导出、测试钩子、无效 metadata 和测试日志。
