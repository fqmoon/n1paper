[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# BVH 遍历与性能验证

## Hardening 目标

提升 BVH shader 遍历在异常或未来构树变化下的正确性，并为 segment BVH 叶子大小及 BVH 性能结论建立可靠依据。

当前 shader 的 stroke 和 segment 遍历栈均固定为 16 项。栈空间不足以压入内部节点的两个子节点时，当前实现会跳过该子树，不会回退扫描。当前 C builder 采用二分构树，正常文档规模下树深和 DFS pending stack 小于 16；但输入损坏、ABI 不一致或未来构树方式变化时，可能漏掉候选笔画或线段。

当前 segment BVH 叶子大小调整为 16；stroke BVH 叶子大小仍为 4。叶子更大可降低树深和遍历节点数，但可能增加叶子内逐 segment 求值的成本，因此该值是待 benchmark 验证的实现选择，不代表已证明为最优。

现有 BVH benchmark 使用固定 64×64 画布、小型手工构造的索引，每种路径仅测量八帧，并且每轮包含 texture/readback 创建与 `mapAsync()`；没有 warm-up、重复试验、统计量和设备记录。它只能验证该小场景的像素结果一致，不能支持真实工作负载下的性能结论。

## 验收条件

- 遍历栈达到容量上限时，不会静默丢弃尚未遍历的子树；正确性优先，允许采用保守回退。
- 有测试覆盖 stroke BVH 与 segment BVH 的栈容量边界，并验证遍历结果与线性参考一致。
- 在代表性文档规模和视图条件下，对比不同 segment 叶子大小及 brute-force 路径；记录 node visits、segment evaluations 和设备信息。
- benchmark 包含 warm-up、重复测量与统计结果，并将渲染查询性能和 strokeEnd 的索引重建/同步成本分别报告。
- benchmark 的像素结果与参考路径一致，性能结论不受 texture/readback 等非目标开销主导。
