[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 待办事项

## 笔记文件导入与导出

设计依据见 [笔记文件的数据协议 ADR](adr/note-file-format.md)。以下项按可交付功能拆分；每项完成后都应有独立测试，不以“已开始下一项”作为验收条件。

## 当前阶段：WASM Stroke data ABI

本阶段只实现 PNTS 点记录、STRK 笔画记录和 StrokeContext 语义校验。WASM 负责模型、稳定的小端二进制记录和 decode 事务性替换；JS 负责 JSON、LAYER/NOTE 容器和普通 buffer 的申请释放。

公共接口为 `sd_stroke_measure_points`、`sd_stroke_measure_strokes`、`sd_stroke_encode` 和 `sd_stroke_decode`。encode 不保存调用方指针；decode 只同步读取输入。PNTS 固定 40 字节，STRK 固定 16 字节。旧的 `SdStrokeDataParts` 与 parts API 不再属于 ABI。

timeline 只有 LAYER JSON 顶层的 `timeline.pos/end` 一个持久化来源。PNTS/STRK 不包含 timeline；`gesture_pos`、AABB、容量、指针和填充不持久化。WASM 在 measure/encode/decode 中校验时间线、活跃手势、长度、计数、stride、记录范围、生命周期、浮点有限性和 64 MiB 限制。

### TODO 2：实现 WASM Stroke data 编解码（已完成）

在 WASM 侧实现 PNTS/STRK 中笔画和点的稳定二进制编码、解码和模型校验，并校验 JSON 提供的 timeline `pos/end`；记录布局严格按 ADR，不依赖 C 结构体内存布局。该项不处理 NOTE/LAYER 头、JSON 组装或浏览器文件 I/O。

验收：

- 含 draw、erase、undo/redo 历史的 `StrokeContext` 编码后再解码，点、笔画生命周期与 JSON `timeline.pos/end` 完全一致。
- 不写入 timeline 二进制块、AABB、进行中擦除位置、容量、指针或对齐填充；导入后派生缓存可正确重建。
- 损坏的记录范围、计数、stride 或时间线语义会被拒绝，且不会修改原上下文。

实现范围还明确了 ABI：measure 只返回所需长度；encode 写入调用方 buffer；decode 同步读取调用方 buffer，不保存或释放指针。PNTS stride 为 40，STRK stride 为 16，timeline 只来自 LAYER JSON 顶层 `timeline.pos/end`。

## 后续阶段

- TODO 3：JS 组合 JSON、PNTS 和 STRK，完成独立 LAYER I/O。
- TODO 4：完成 NOTE 的多 LAYER 事务性导入导出。
- TODO 5：实现未知 CHUNK 的声明式保留。
- TODO 6/7：定义并实现 CHUNK checksum 与版本语义。

后续容器层可以包含未来 CHUNK；这些 CHUNK 不交给 Stroke codec，也不改变本阶段 ABI。

### TODO 3：实现独立图层文件读写

组合图层 JSON、PNTS 和 STRK，完成单个 LAYER 容器的导出和导入。图层 JSON 保存 `view.left`、`view.top`、`view.zoom`、`timeline` 及两个数据块描述；该项的输出必须可作为独立子文件读取。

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

### TODO 5：实现描述块驱动的未知 CHUNK 保留

实现描述块 JSON 的 `chunks` 数组：每项直接描述一个对应的 CHUNK，并以 `preserveIfUnknown: true` 声明未知 CHUNK 可在再次导出时原样保留；未声明的未知 CHUNK 不保留。

验收：

- `chunks` 项中 `preserveIfUnknown: true` 的未知 CHUNK 往返后 prefix、payload 与位置不变；同 TYPE 的多个 CHUNK 可分别控制。
- 未列出的未知 CHUNK 在再次导出时被移除。
- 写入方保证被保留的未知 CHUNK 不引用可编辑的笔画、时间线或其他核心数据；读取方不尝试验证未知 CHUNK 的语义。

### TODO 6：增加 CHUNK 校验支持

为 CHUNK 增加完整性校验；校验算法、校验值存放位置、覆盖范围及失败处理方法待定。方案确定后实现编码、验证与损坏输入测试。

### TODO 7：定义 CHUNK 版本

为各类 CHUNK 定义独立版本语义、版本字段的存放位置以及与容器 `major.minor` 的兼容关系；方案确定后更新 ADR、编码器和兼容性测试。
