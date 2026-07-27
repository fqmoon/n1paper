[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 架构决策记录 (ADR)：笔记文件的数据协议

## 状态
已批准 (Approved)

## 背景
笔记同时包含 WASM 管理的笔画与时间线数据，以及 JavaScript 管理的图层视图状态。协议需要支持完整笔记和单个图层的独立导入、导出，并能在未来扩展图层和数据类型。

## 已确认的决定

1. 笔记文件是可编辑源文件，不是当前画面的快照。
2. 每个图层必须保存恢复完整 undo/redo 所需的逻辑状态：点、笔画、笔画生命周期字段，以及时间线当前位置和末端位置。
3. 文件不得直接转储 WASM 内存或 C 结构体；协议定义稳定的逻辑字段，序列化与运行时内存布局解耦。
4. 图层数据不编码运行时角色或能力。图层是否固定视图、是否支持擦除等，由加载它的 APP 版本和运行时策略决定。
5. 每个图层的视图状态保存在图层 JSON chunk 中。当前至少包含 `left`、`top`、`zoom`。
6. `opacity` 是运行时状态，不写入文件；加载后由 APP 决定。
7. 协议采用 GLB 风格的两层容器：笔记容器由固定头、JSON 描述和多个图层容器组成；每个图层容器本身也是由固定头、JSON 描述和 BIN 数据组成的独立文件。
8. 图层容器内的 JSON 和 BIN 只相互引用本容器内的数据。将图层容器单独写出时，不需要重写偏移，也不依赖笔记容器或其他图层。
9. JS 负责浏览器文件 I/O、容器头、JSON、chunk 遍历、视图状态和 GPU 资源重建；WASM 负责 Stroke data chunk 中笔画和时间线的稳定二进制编码、解码及数据模型校验。
10. 导入是事务性的：JS 与 WASM 都先在临时状态中解析和校验；只有全部图层、图层 JSON 和 Stroke data chunk 成功后，才替换正在使用的笔记。失败时保留原笔记不变。
11. 当前 APP 只接受恰好两个图层的笔记；少于或多于两个图层均加载失败。格式允许任意数量的图层容器，以便 APP 将来放宽该运行时限制。
12. chunk 头同时携带“是否必需理解”和“未知时是否保留”的标记。未知必需 chunk 导致加载失败；未知可选 chunk 默认在再次导出时移除；带 `PRESERVE_IF_UNKNOWN` 标记的未知可选 chunk 按原始字节复制到新文件。
13. `PRESERVE_IF_UNKNOWN` 只能用于完全自包含、且不引用会被编辑的笔画、时间线或其他核心数据的 chunk。该标记是写入方对独立性的协议保证，而非读取方的尽力保留提示。
14. 第一版以笔记 JSON 中 `layers` 数组的顺序定义图层顺序；不持久化图层 ID 或角色。独立图层容器本身不携带“第几层”的语义。
15. 导出是提交边界：导出前提交进行中的笔画并 flush 进行中的擦除；Stroke data chunk 只保存提交后的稳定历史和时间线。导入后不恢复任何进行中的绘制或擦除手势。
16. Stroke data chunk 只保存权威状态：点的输入/绘制字段、笔画的点范围及生命周期字段、时间线的 `pos/end`。AABB、进行中擦除位置、运行时容量、指针和内存对齐填充都不保存；WASM 导入后重建派生缓存。
17. 每个物理 chunk 使用 16 字节固定前缀和可变的 TLV 扩展头。校验和作为 Header TLV 的预留能力保留；第一版不实现或验证 CRC32。
18. APP 的 JSON chunk 显式以 `layers` 数组描述图层与直接子 `LAYER` chunk 的映射。数组项使用 `containerIndex` 指向第几个 `LAYER` chunk，不使用文件字节偏移；数组顺序仍是图层顺序。
19. Stroke data chunk 使用小端序、IEEE 754 `f32`、`u64` 时间和协议显式定义的定长记录布局。图层 JSON 声明每个记录区的 offset、length、count、stride 与字段表；不得依赖 C 结构体的对齐、填充或 ABI。
20. NOTE 与 LAYER 分别使用不同 magic 的 16 字节容器头：`magic`、`containerVersion`、`totalLength`。首个 chunk 必须为 JSON；容器版本只规定头与 chunk 规则，JSON 的 `asset.version`、`asset.minVersion` 与扩展列表规定语义兼容性。

## 容器布局

```text
Note Container
├─ fixed header
├─ JSON: 文档格式、版本、特性与图层顺序
└─ LAYER chunk × N
   └─ Layer Container
      ├─ fixed header
      ├─ JSON: 图层视图状态和 Stroke data chunk 描述
      └─ BIN: Stroke data chunk，保存图层笔画和时间线的紧凑数据
```

JSON 是自描述层：声明格式名、资产版本、最低兼容版本和已用/必需的扩展，并承载图层视图状态。Stroke data chunk 的 BIN 只承载 JSON 已描述的数据视图，以避免为每个点重复字段元数据。

APP JSON 的图层清单示例：

```json
{
  "layers": [
    { "containerIndex": 0 },
    { "containerIndex": 1 }
  ]
}
```

`containerIndex` 按直接子 `LAYER` chunk 计数，而非文件字节偏移。读取方必须验证每个索引唯一、索引存在，且 `layers` 数组与实际 `LAYER` chunk 集合一一对应。

图层 JSON 的 Stroke data chunk 描述必须为每个记录区声明 `offset`、`byteLength`、`count`、`stride` 和字段类型。第 1 版使用小端序、IEEE 754 `f32` 和 `u64` 时间；points 为 40 字节记录，strokes 为 16 字节权威状态记录。

## 容器头

NOTE 与 LAYER 分别使用不同 magic 的 16 字节容器头：

```text
u32 magic
u32 containerVersion
u64 totalLength
```

首个 chunk 必须为 JSON。容器头版本只决定如何读取容器；JSON 中的 `asset.format`、`asset.version`、`asset.minVersion`、`extensionsUsed` 和 `extensionsRequired` 决定数据语义与兼容性。

## Chunk 头

每个物理 chunk 使用 16 字节固定前缀，后接可变长度的 TLV 扩展头和 payload：

```text
u64 payloadLength
u32 type
u16 headerLength  // 包含固定前缀，且至少为 16
u16 flags
Header TLV × N    // headerLength - 16 字节
payload
```

读取方必须限制 `headerLength`、验证 payload 边界，并跳过未知的可选 Header TLV。校验和使用 Header TLV 预留；第一版不实现或验证 CRC32。

## 实施时的固定校验

- 限制文件大小、chunk 数、`headerLength`、点数与笔画数。
- 验证容器总长度、所有 chunk 边界、JSON 数据视图范围、记录长度与计数，以及时间线和点范围的语义一致性。
- 所有导入校验必须在替换当前笔记之前完成。

## 实施拆分

具体实施任务、边界与验收标准见 [待办事项](../todo.md)。
