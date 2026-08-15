[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 保留 payload（reserve chunks）后续计划

## 状态

暂缓。本文只记录未来可能的协议与实施计划，不是当前 PAPER/LAYER 文件格式的一部分，也不要求当前导入或导出实现支持该功能。若决定实施，先据本文更新文稿文件格式 ADR，再开始编码。

## 目标与边界

未来可在 PAPER 与 LAYER 描述块中加入可选的 `reserve.chunks`，以 `{ "chunk": number, "id": string }` 声明不透明扩展 payload。该设计只声明需要保留的扩展 payload，不能演变为以所有 payload 为组织核心的 JSON schema。

- `chunk` 是同一容器中从 0 开始的物理 payload 索引；每个索引唯一、存在，且不指向描述块或核心 payload。
- `id` 是命名空间字符串；同一 `id` 可多次出现。
- PAPER 的核心 payload 是描述块和 `layers` 所映射的图层容器；LAYER 的核心 payload 是描述块、PNTS 和 STRK。
- 未被核心字段或 `reserve` 声明的额外 payload 不保留、不再次导出，读取方不推断其语义。

预期描述形态：

```json
{
  "reserve": {
    "chunks": [
      { "chunk": 3, "id": "com.example.extra-data" }
    ]
  }
}
```

## 实施约束

- JS 负责遍历容器、保存和再次写出 reserve payload；WASM 只读取 PNTS、STRK 和 timeline，不读取 reserve payload，也不验证其语义。
- 导入仍须事务性执行：在候选 PAPER/Layer 状态中保存已声明 payload，完成整份 PAPER 的 WASM 解码、GPU 重建和状态替换后，才向上层通知。
- 通知应包含容器层级、可选图层序号、源 `chunk`、`id` 和 payload 副本。导入失败时不得通知，且必须保留当前 paper。
- 再次导出时，被声明 payload 的 bytes 与核心 payload 的相对顺序保持不变。移除未声明 payload 后，物理 payload 索引与字节偏移可以变化。

## 进入实施前的决策

1. 确认该功能重新进入协议范围，并先把已批准的规则写回 paper 文件格式 ADR。
2. 确认上层通知 API 的所有权、调用时机和消费方，避免仅为传递 payload 引入不必要的 UI 或文件 I/O。
3. 确认导出顺序的表示方式，以及 PAPER 根容器与独立 LAYER 容器的测试矩阵。

## 验收标准

- 解码拒绝重复、不存在、指向描述块或核心 payload 的 `reserve.chunks[].chunk`。
- 成功导入后再次导出，所有声明 payload 的 bytes 及其相对顺序被保留；未声明的非核心 payload 不被导出。
- 测试证明 WASM 不接触 reserve payload，且导入失败不会通知上层或替换当前 paper。
- 测试覆盖 PAPER 根容器、嵌套 LAYER 容器、独立 LAYER 容器，以及 WASM/GPU 候选构建失败时的回滚。
