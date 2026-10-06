[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# BVH 重建与 GPU 同步成本

## 当前行为

BVH 用于加速已索引笔画的 fragment 查询；未索引的笔画后缀仍由 Shader 线性扫描。当前 Layer 不会在每次 `strokeEnd` 后重建 BVH，而是累计新提交笔画的 point 数；累计达到 512 时，在 `strokeEnd` 尝试重建整个 history 的空间索引。

重建成功后会清零未索引 point 计数；失败时保留计数，后续提交达到触发条件时会再次尝试。触发重建时，Layer 会同步空间索引到 GPU。同步过程将 WASM 中的索引数据复制到 JS，再上传 storage buffer；容量不足时替换 buffer，并在有替换时重建 bind group。清空或导入 history 时也会更新空间索引状态。

完整重建涵盖当前 history 的 segment 数据、各笔画的 segment BVH 和顶层 stroke BVH。因此，渲染查询性能与提交笔画时的重建及同步成本是两个不同的衡量维度。阈值 512 是当前实现参数，不代表已经根据代表性工作负载验证为最优。

相关实现：

- `packages/sdk/src/layer.ts`：未索引 point 累计、重建触发与 GPU 同步
- `packages/sdk/wasm/src/spatial_index.c`：完整空间索引构建
- `packages/sdk/src/spatial-gpu-object.ts`：WASM 数据复制、GPU buffer 上传及 bind group 更新

## Hardening 目标

在不改变渲染结果和 timeline 可见性语义的前提下，评估并控制 BVH 重建和同步对提交交互的成本；避免仅凭 fragment 查询加速推断整体渲染性能改善。

## 已实施：复用 GPU Buffer 容量

`SpatialGpuObject` 同步新一代索引时，新数据能放入现有容量就直接覆盖上传；容量不足时，按当前数据所需大小扩容并替换对应 buffer、销毁旧资源。一次同步仅在有 buffer 被替换时重建一次 bind group。容量直接取自 `GPUBuffer.size`，保持四字节对齐及 WGSL 最小绑定尺寸，不额外预留增长容量，也不自动收缩。

容量与有效数据范围必须分离：保留的尾部旧数据不属于当前索引，查询仍依据当前 metadata、root 和索引关系访问有效数据。关闭查询不需要清空 payload；这项优化也不要求给五个数组逐个增加数量头。

容量复用限定在同一个 `SpatialGpuObject` 生命周期内；清空后仍保留容量，销毁上下文时释放。导入继续创建独立候选 `RenderContext`，成功后替换并清理旧资源，不跨导入复用。

容量足够时不再创建、销毁 buffer 或更新 bind group，但仍进行 WASM→JS 数据复制和完整数据上传，并保留较大的已分配容量。整体交互耗时收益、扩容步长及是否需要收缩，仍应依据代表性工作负载的交互成本与内存占用测量决定，不预先宣称性能收益。

## 验收条件

- 在代表性文档规模下，分别测量并报告 `strokeEnd` 的 CPU 索引重建、WASM→JS 数据复制、GPU 上传及 bind group 更新成本。
- 覆盖阈值触发、重建失败后重试，以及清空/导入后的索引状态；失败或索引不可用时，渲染结果仍与线性参考一致。
- 评估不同重建策略或触发阈值时，同时报告索引维护成本与 fragment 查询成本；不得以单一微基准结论替代端到端交互测量。
- 若改变重建策略，验证已索引前缀与未索引后缀的边界、active stroke 处理及 timeline visibility 均保持正确。
- 若实施容量复用，覆盖数据增长、缩短、清空、导入和索引不可用后的恢复；尾部旧数据不得参与查询，buffer 替换后 bind group 必须指向新资源，空数据仍满足 WGSL 的最小绑定尺寸。
- 评估容量复用时，同时报告资源创建及 bind group 更新次数、同步耗时与 GPU buffer 分配容量，明确资源复用收益与保留容量的内存代价。
