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
5. 每个图层的视图状态保存在图层 JSON chunk 的 `view` 对象中。当前至少包含 `view.left`、`view.top`、`view.zoom`。
6. `opacity` 是运行时状态，不写入文件；加载后由 APP 决定。
7. 协议采用 GLB 风格的两层容器：笔记容器由固定头、容器描述块和多个图层容器组成；每个图层容器本身也是由固定头、容器描述块、PNTS 数据块和 STRK 数据块组成的独立文件。描述块固定采用 JSON 编码。
8. 图层容器内的 JSON、PNTS 和 STRK 只相互引用本容器内的数据。将图层容器单独写出时，不需要重写偏移，也不依赖笔记容器或其他图层。
9. JS 负责浏览器文件 I/O、容器头、JSON、chunk 遍历、视图状态和 GPU 资源重建；WASM 负责 PNTS/STRK 数据块中笔画的稳定二进制编码、解码及数据模型校验。timeline 的 `pos/end` 作为 JSON 中的权威标量传给 WASM 校验和恢复。
10. 导入是事务性的：JS 与 WASM 都先在临时状态中解析和校验；只有全部图层、图层 JSON、PNTS 和 STRK 成功后，才替换正在使用的笔记。失败时保留原笔记不变。
11. 当前 APP 只接受恰好两个图层的笔记；少于或多于两个图层均加载失败。格式允许任意数量的图层容器，以便 APP 将来放宽该运行时限制。
12. 笔记描述块中的 `layers` 数组顺序定义图层顺序；不持久化图层 ID 或角色。独立图层容器本身不携带“第几层”的语义。
13. 导出是提交边界：导出前提交进行中的笔画并 flush 进行中的擦除；PNTS/STRK 数据块只保存提交后的稳定历史，JSON 保存时间线 `pos/end`。导入后不恢复任何进行中的绘制或擦除手势。
14. Stroke data 只保存权威状态：点的输入/绘制字段、笔画的点范围及生命周期字段、时间线的 `pos/end`。AABB、进行中擦除位置、运行时容量、指针和内存对齐填充都不保存；WASM 导入后重建派生缓存。
15. 每个物理 chunk 使用 12 字节固定前缀，只保存类型和 payload 长度；没有 Header TLV、headerLength 或 flags。描述块的 `chunks` 数组逐项描述直接子 chunk，并在对应项的 `preserveIfUnknown` 字段显式声明可原样保留的未知 chunk；未声明的未知 chunk 不保留。
16. APP 的描述块显式以 `layers` 数组描述图层与直接子 `LAYER` chunk 的映射。数组项使用 `containerIndex` 指向第几个 `LAYER` chunk，不使用文件字节偏移；数组顺序仍是图层顺序。
17. PNTS/STRK 数据块使用小端序、IEEE 754 `f32`、`u64` 时间和协议显式定义的定长记录布局。图层描述块声明每个数据块的局部 offset、length、count、stride 与字段表；不得依赖 C 结构体的对齐、填充或 ABI。timeline 不进入二进制数据块。
18. 所有容器使用 `FQWWNOTE` 作为 64 位 magic，固定头保存 `major`、`minor` 和 `totalLength`。容器是在 NOTE 根文件还是独立 LAYER 文件由读取场景与父 `LAYR` chunk 决定；首个 chunk 必须为 JSON 编码的容器描述块。

## 容器布局

```text
Note Container
├─ fixed header
├─ 描述块（JSON）：文档格式、版本、特性与图层顺序
└─ LAYER chunk × N
   └─ Layer Container
      ├─ fixed header
      ├─ 描述块（JSON）：图层视图状态、timeline 和数据块描述
      ├─ PNTS: points 二进制记录
      └─ STRK: strokes 二进制记录
```

JSON 是自描述层：声明格式名、资产版本、最低兼容版本和已用/必需的扩展，并承载图层的 `view` 视图状态、timeline `pos/end` 及 PNTS/STRK 数据块描述。二进制数据块只承载 JSON 已描述的数据视图，以避免为每个点重复字段元数据。

描述块使用 `chunks` 数组按顺序描述直接子 chunk（不含描述块自身）；每项的 `type` 是对应物理 chunk 的 FourCC。未知 chunk 的保留策略直接写在该项，例如：

```json
{
  "chunks": [
    { "type": "XMET", "preserveIfUnknown": true }
  ]
}
```

这使同一 TYPE 的多个 chunk 可以分别控制。写入方必须保证标记为 `preserveIfUnknown: true` 的 chunk 完全自包含、且不引用会被编辑的笔画、时间线或其他核心数据；读取方只按该声明保留原始 prefix 与 payload，不尝试验证未知 chunk 的语义。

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

图层 JSON 必须包含顶层 `timeline` 对象，其中 `pos` 和 `end` 为 `u32` 且 `pos <= end`。`gesture_pos` 不写入文件。

图层 JSON 对 PNTS/STRK 的描述必须为每个数据块声明 `type`、局部 `offset`、`byteLength`、`count`、`stride` 和字段类型；第 1 版要求局部 `offset` 为 0。第 1 版使用小端序、IEEE 754 `f32` 和 `u64` 时间；PNTS 为 40 字节记录，STRK 为 16 字节权威状态记录。

## 容器头

所有 NOTE 根文件与独立 LAYER 文件使用相同的 20 字节容器头：

```text
u64 magic             // ASCII "FQWWNOTE"
u16 majorVersion
u16 minorVersion
u64 totalLength
```

所有整数均为小端序。内建 chunk 类型为 `JSON`、`PNTS`、`STRK` 和 `LAYR`；当前
容器版本为 `0.1`。容器 magic 不再区分 NOTE 与 LAYER：顶层导入的读取场景
决定其用途，嵌入容器则由父 `LAYR` chunk 明确标识。

首个 chunk 必须为容器描述块，固定使用 `JSON` FourCC 和 JSON 编码。LAYER 容器必须有一个 `PNTS` 和一个 `STRK` chunk；容器头版本只决定如何读取容器；描述块中的 `asset.format`、`asset.version`、`asset.minVersion`、`extensionsUsed` 和 `extensionsRequired` 决定数据语义与兼容性。

## Chunk 头

每个物理 chunk 使用 12 字节固定前缀，后接 payload：

```text
u32 type
u64 payloadLength
payload
```

固定头没有可扩展字段或 flags。读取方必须验证 payload 边界；上层格式只可按
描述块 `chunks` 项中的 `preserveIfUnknown: true` 保留未知 chunk，其他未知 chunk
不保留。

## 实施时的固定校验

- 限制文件大小、chunk 数、点数与笔画数。
- 验证容器总长度、所有 chunk 边界、JSON 数据视图范围、记录长度与计数，以及时间线和点范围的语义一致性。
- 所有导入校验必须在替换当前笔记之前完成。

## 实施拆分

具体实施任务、边界与验收标准见 [待办事项](../todo.md)。
