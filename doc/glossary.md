[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 术语表

## 文稿文件 (Paper File)

可编辑的完整文档；包含一个或多个图层块及文档级元数据。

## 图层块 (Layer Chunk)

自包含的图层数据单元。它可以嵌入文稿文件，也可以独立作为子文件读取，不依赖外部偏移量或外部数据。

## 时间线 (Timeline)

控制笔画创建和擦除历史可见性的编辑历史状态。保存后必须支持恢复 undo/redo。

## Stroke data

图层块内独立保存的 WASM 逻辑数据区，包括 PNTS、STRK 二进制数据块和 JSON 中的 timeline。JSON 只描述数据块映射与版本；PNTS、STRK 的字段和固定布局由 Stroke codec 定义，不能直接使用 C 结构体内存。

## 权威状态

恢复文档语义所必需、且不由其他已保存字段推导出的数据。Stroke data 由 PNTS、STRK 和 JSON 中的 timeline `pos/end` 组成，只保存权威状态；AABB 等派生缓存由导入过程重建。

## 文稿容器 (Paper Container)

完整文稿的两层容器，包含固定头、容器描述块和多个图层容器。

## 图层容器 (Layer Container)

可独立保存和加载的图层子文件。它有自己的固定头、容器描述块、PNTS 和 STRK 数据块；视图状态与 timeline 保存在描述块中，内部引用不依赖父文稿或其他图层。

## 容器描述块 (Descriptor Chunk)

每个容器的首个 payload，描述该容器的元数据和直接子 payload 的组织方式。它固定使用 JSON 编码；“描述块”是其语义名称，`JSON` 是其编码名称，不是物理 FourCC。

## PNTS / STRK

由容器 JSON 映射到物理 payload 的紧凑二进制数据，用于存储大规模点和笔画数据；字段布局由 Stroke codec 定义，timeline 状态保存在 JSON 中。

## 保留 payload (Reserved Payload)

描述块 JSON 的可选 `reserve.chunks` 数组所声明的不透明扩展 payload。每项以 `chunk` 物理索引和命名空间 `id` 标识；读取方不解释其语义，只有被声明的项才会在再次导出时保留。写入方必须保证其不引用可编辑的笔画、时间线或其他核心数据。
