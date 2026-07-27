[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 待办事项

## 笔记文件导入与导出

设计依据见 [笔记文件的数据协议 ADR](adr/note-file-format.md)。以下项按可交付功能拆分；每项完成后都应有独立测试，不以“已开始下一项”作为验收条件。

### TODO 1：实现 NOTE/LAYER 容器编解码

在 JS 实现固定容器头、chunk 固定前缀、Header TLV 以及 JSON/BIN chunk 的读写和边界校验。该项只负责字节容器，不访问 WASM 数据模型，也不接入文件选择或界面。

验收：

- 能将给定的 JSON payload 与 BIN payload 编码为 NOTE 或 LAYER 容器，并可无损解析回来。
- 拒绝错误 magic、版本不支持、`totalLength` 或 payload 越界、过短 headerLength 的输入。
- 单元测试覆盖空 payload、多个 chunk、带未知可选 Header TLV 的容器。

### TODO 2：实现 WASM Stroke data chunk 编解码

在 WASM 侧实现笔画、点和时间线权威状态的稳定二进制编码、解码和模型校验；记录布局严格按 ADR，不依赖 C 结构体内存布局。该项不处理 NOTE/LAYER 头、JSON 或浏览器文件 I/O。

验收：

- 含 draw、erase、undo/redo 历史的 `StrokeContext` 编码后再解码，点、笔画生命周期与 `timeline.pos/end` 完全一致。
- 不写入 AABB、进行中擦除位置、容量、指针或对齐填充；导入后派生缓存可正确重建。
- 损坏的记录范围、计数、stride 或时间线语义会被拒绝，且不会修改原上下文。

### TODO 3：实现独立图层文件读写

组合图层 JSON 与 Stroke data chunk，完成单个 LAYER 容器的导出和导入。图层 JSON 保存 `left`、`top`、`zoom` 及二进制记录区描述；BIN 保存 Stroke data chunk。该项的输出必须可作为独立子文件读取。

验收：

- 任一图层可单独导出为 LAYER 文件，并在没有 NOTE 父容器或其他图层时成功导入。
- 往返后恢复视图状态和完整编辑历史；`opacity` 不被写入或恢复。
- 修改 JSON 中任一数据视图的 offset、length、count 或 stride 为非法值时，导入失败且原图层保持不变。

### TODO 4：实现完整笔记导入与导出事务

实现 NOTE 文件与当前 APP 的双图层集成：导出前提交进行中的笔画并 flush 擦除；导入时解析全部 LAYER 到临时状态，全部成功后一次替换并重建 GPU 资源。

验收：

- 当前 APP 恰好两个图层时，导出后重新导入能恢复两个图层的顺序、视图和 undo/redo 历史。
- 少于或多于两个 LAYER 的 NOTE 文件被拒绝，且当前笔记和 GPU 可见结果不变。
- 任一图层解析或 WASM 校验失败时，整个导入回滚；成功导入后不恢复进行中的绘制或擦除手势。

### TODO 5：实现 chunk 兼容性与保留策略

在容器读写路径中实现 `REQUIRED`、`PRESERVE_IF_UNKNOWN` 与未知 chunk 的处理。此项只定义扩展兼容行为，不改变编辑核心数据的编码。

验收：

- 遇到未知 `REQUIRED` chunk 时拒绝加载。
- 未知可选 chunk 在再次导出时默认移除；同时带 `PRESERVE_IF_UNKNOWN` 的自包含 chunk 按原始字节保留。
- 针对未知 chunk 的保留、移除和拒绝行为均有自动化测试，且不会改变 JSON 或 Stroke data chunk 的内容。
