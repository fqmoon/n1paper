[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 术语表

## 笔记文件

可编辑的完整文档；包含一个或多个图层块及文档级元数据。

## 图层块 (Layer Chunk)

自包含的图层数据单元。它可以嵌入笔记文件，也可以独立作为子文件读取，不依赖外部偏移量或外部数据。

## 时间线 (Timeline)

控制笔画创建和擦除历史可见性的编辑历史状态。保存后必须支持恢复 undo/redo。

## Stroke data chunk

图层块内独立保存的 WASM 逻辑数据二进制区，包括笔画、点和时间线。其布局由图层容器主 JSON 描述，不能直接使用 C 结构体内存。

## 权威状态

恢复文档语义所必需、且不由其他已保存字段推导出的数据。Stroke data chunk 只保存权威状态；AABB 等派生缓存由导入过程重建。

## 笔记容器 (Note Container)

完整笔记的 GLB 风格容器，包含固定头、容器描述块和多个图层容器。

## 图层容器 (Layer Container)

可独立保存和加载的图层子文件。它有自己的固定头、容器描述块和 BIN 数据；视图状态保存在描述块中，内部引用不依赖父笔记或其他图层。

## 容器描述块 (Descriptor Chunk)

每个容器的首个 chunk，描述该容器的元数据和直接子 chunk 的组织方式。它固定使用 JSON 编码，物理 FourCC 为 `JSON`；“描述块”是其语义名称，`JSON` 是其编码名称。

## BIN

由容器 JSON 描述的紧凑二进制数据区，用于存储大规模笔画数据和时间线状态。

## PRESERVE_IF_UNKNOWN

描述块 JSON 中每个 `chunks` 项的 `preserveIfUnknown` 字段所表达的兼容性策略。值为 `true` 时允许再次导出时原样保留对应的未知 chunk；仅适用于由写入方保证完全自包含且不引用可编辑核心数据的 chunk。
