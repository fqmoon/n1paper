[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 待办事项

## 笔记文件导入与导出

设计依据见 [笔记文件的数据协议 ADR](adr/note-file-format.md)。以下项按可交付功能拆分；每项完成后都应有独立测试，不以“已开始下一项”作为验收条件。

### TODO 3a：将图层 JSON 改为语义字段与数据映射

图层 JSON 直接使用 `points`、`strokes` 描述两类权威数据；每项的 `chunk` 以从 0 开始的物理 chunk 索引定位其 payload。JSON 固定为第 0 个 chunk，PNTS 与 STRK 可重排。该项取代当前 `chunks` 数组 schema；现有实现尚未迁移。

验收：

- 编码只输出 `points` / `strokes` schema，不再输出或接受旧 `chunks` schema。
- `JSON, PNTS, STRK` 与 `JSON, STRK, PNTS` 都可由 `chunk` 映射正确导入。
- 无效、重复或类型不匹配的 `chunk` 索引被拒绝，且原图层保持不变。
- TODO 3a 期间仍拒绝未知物理 chunk。

### TODO 4：实现完整笔记导入与导出事务

实现 NOTE 文件与当前 APP 的双图层集成：导出前提交进行中的笔画并 flush 擦除；导入时解析全部 LAYER 到临时状态，全部成功后一次替换并重建 GPU 资源。

验收：

- 当前 APP 恰好两个图层时，导出后重新导入能恢复两个图层的顺序、视图和 undo/redo 历史。
- 少于或多于两个 LAYER 的 NOTE 文件被拒绝，且当前笔记和 GPU 可见结果不变。
- 任一图层解析或 WASM 校验失败时，整个导入回滚；成功导入后不恢复进行中的绘制或擦除手势。

### TODO 5：实现描述块驱动的未知 CHUNK 保留

定义描述块中未知 CHUNK 的选择性保留声明，并实现再次导出时的原样保留；声明格式在本 TODO 开始时确定，不能重新引入以所有 chunk 为组织核心的 LAYER JSON schema。

验收：

- 被声明保留的未知 CHUNK 往返后 prefix、payload 与位置不变；同 TYPE 的多个 CHUNK 可分别控制。
- 未列出的未知 CHUNK 在再次导出时被移除。
- 写入方保证被保留的未知 CHUNK 不引用可编辑的笔画、时间线或其他核心数据；读取方不尝试验证未知 CHUNK 的语义。

### TODO 6：增加 CHUNK 校验支持

为 CHUNK 增加完整性校验；校验算法、校验值存放位置、覆盖范围及失败处理方法待定。方案确定后实现编码、验证与损坏输入测试。

### TODO 7：定义 CHUNK 版本

为各类 CHUNK 定义独立版本语义、版本字段的存放位置以及与容器 `major.minor` 的兼容关系；方案确定后更新 ADR、编码器和兼容性测试。
