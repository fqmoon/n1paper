[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 待办事项

## 笔记文件导入与导出

设计依据见 [笔记文件的数据协议 ADR](adr/note-file-format.md)。以下项按可交付功能拆分；每项完成后都应有独立测试，不以“已开始下一项”作为验收条件。

### TODO 4A：移除 CHUNK 物理类型

将 CHUNK 前缀改为仅含 payload 长度，移除 FourCC/type 与按 type 的容器校验。描述块是首个 payload，并成为 NOTE 的 `layers`、LAYER 的 `points`/`strokes` 等核心 payload 语义的唯一来源；首版尚未发布，不提供旧格式兼容读取或写出。

验收：

- 8 字节长度前缀、容器总长度、payload 边界、首个 JSON 描述块和 payload 数限制均被验证。
- 所有 `chunk` 与 `containerIndex` 都以描述块为物理 payload 0。NOTE 的 `layers[].containerIndex` 与 LAYER 的 `points.chunk`、`strokes.chunk` 可在物理 payload 重排后正确定位核心数据；无效、重复、重叠或指向描述块的核心索引被拒绝。
- 容器 API、测试和 ADR 不再依赖 FourCC/type；当前未发布格式不接受旧的 type 前缀。

### TODO 5：实现描述块驱动的保留 payload

在 NOTE 与 LAYER 描述块中实现可选的 `reserve.chunks`。每项使用 `{ "chunk": number, "id": string }` 声明一个不透明扩展 payload；不能重新引入以所有 payload 为组织核心的 JSON schema。

验收：

- `chunk` 索引唯一、存在且不与描述块或核心 payload 重叠；`id` 为命名空间字符串，同一 `id` 可多次出现。
- 被声明的 payload 在候选 NOTE/Layer 状态中保存；再次导出时其 bytes 与核心 payload 的相对顺序不变。未声明的非核心 payload 不再导出，因而索引和字节偏移允许变化。
- WASM 只读取 PNTS、STRK 与 timeline；不接触 reserve payload，也不验证其语义。
- 仅在整份 NOTE 的 WASM 解码、GPU 重建和状态替换均成功后，才向上层通知保留 payload；通知包含容器层级、可选图层序号、源 `chunk`、`id` 和 payload 副本。导入失败不通知且保留当前笔记。

### TODO 6：增加 CHUNK 校验支持

为 CHUNK 增加完整性校验；校验算法、校验值存放位置、覆盖范围及失败处理方法待定。方案确定后实现编码、验证与损坏输入测试。

### TODO 7：定义 CHUNK 版本

为各类 CHUNK 定义独立版本语义、版本字段的存放位置以及与容器 `major.minor` 的兼容关系；方案确定后更新 ADR、编码器和兼容性测试。
