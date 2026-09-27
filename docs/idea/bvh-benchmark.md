[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# BVH 性能基准探索

## 当前状态

`packages/sdk/src/bvh-render.test.mjs` 在像素一致性测试中附带了 BVH 与 brute-force 路径的耗时比较。当前比较只在固定的 64×64 画布和小型手工构造场景中进行，每种路径测量八帧；每帧包含 texture/readback 创建及 `mapAsync()`。没有 warm-up、重复实验、统计量或设备记录，因此结果受测试和 readback 开销影响，不能作为真实工作负载性能结论。

其中一个 browser test 会无条件运行八帧比较并打印 benchmark 日志；另一处长笔画等场景测试也会开启同类计时。当前测试主要可用于像素结果一致性检查，不适合作为稳定的性能回归门槛。

## 探索方向

- 将像素一致性验证与性能测量分离，避免常规测试输出误导性的性能结论。
- 在代表性文档规模、笔画形态和视图条件下测量 BVH 与 brute-force 查询成本。
- 加入 warm-up、重复测量、统计结果和设备信息；尽可能隔离 texture/readback 等非目标开销。
- 同时记录 node visits、segment evaluations 等查询工作量，帮助解释不同场景下的性能差异。
- 将 fragment 查询性能与 BVH 重建、WASM→JS 复制、GPU 上传及 bind group 更新成本分别报告。

遍历正确性与 benchmark 的具体 Hardening 验收条件见[BVH 遍历与性能验证](../hardening/bvh-traversal-and-benchmark.md)。
