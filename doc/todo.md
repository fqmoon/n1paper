[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 待办事项

## 笔记文件导入与导出

设计依据见 [笔记文件的数据协议 ADR](adr/note-file-format.md)。以下项按可交付功能拆分；每项完成后都应有独立测试，不以“已开始下一项”作为验收条件。

### TODO 6：增加 CHUNK 校验支持

为 CHUNK 增加完整性校验；校验算法、校验值存放位置、覆盖范围及失败处理方法待定。方案确定后实现编码、验证与损坏输入测试。

### TODO 7：定义 CHUNK 版本

为各类 CHUNK 定义独立版本语义、版本字段的存放位置以及与容器 `major.minor` 的兼容关系；方案确定后更新 ADR、编码器和兼容性测试。
