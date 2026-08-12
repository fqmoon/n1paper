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
5. 每个图层的视图状态保存在图层 JSON 描述块的 `view` 对象中。当前至少包含 `view.left`、`view.top`、`view.zoom`；三个值必须为有限数，且 `zoom` 严格满足 `0.01 < zoom < 100`。JSON 对象允许包含未知属性，读取方忽略不参与当前版本语义的属性。
6. `opacity` 是运行时状态，不写入文件；加载后由 APP 决定。
7. 协议采用两层容器：笔记容器由固定头、容器描述块和多个图层容器组成；每个图层容器本身也是由固定头、容器描述块、PNTS 数据块和 STRK 数据块组成的独立文件。描述块固定采用 JSON 编码。
8. 图层容器内的 JSON、PNTS 和 STRK 只相互引用本容器内的数据。将图层容器单独写出时，不需要重写偏移，也不依赖笔记容器或其他图层。
9. JS 负责浏览器文件 I/O、容器头、JSON、payload 遍历、视图状态和 GPU 资源重建；WASM 负责 PNTS/STRK 数据块中笔画的稳定二进制编码、解码及数据模型校验。timeline 的 `pos/end` 作为 JSON 中的权威标量传给 WASM 校验和恢复。
10. 导入是事务性的：JS 与 WASM 都先在临时状态中解析和校验；只有全部图层、图层 JSON、PNTS 和 STRK 成功后，才替换正在使用的笔记。失败时保留原笔记不变。
11. 当前 APP 只接受恰好两个图层的笔记；少于或多于两个图层均加载失败。格式允许任意数量的图层容器，以便 APP 将来放宽该运行时限制。
12. 笔记描述块中的 `layers` 数组顺序定义图层顺序；不持久化图层 ID 或角色。独立图层容器本身不携带“第几层”的语义。
13. 导出是提交边界：导出前提交进行中的笔画并 flush 进行中的擦除；PNTS/STRK 数据块只保存提交后的稳定历史，JSON 保存时间线 `pos/end`。导入后不恢复任何进行中的绘制或擦除手势。
14. Stroke data 只保存权威状态：点的输入/绘制字段、笔画的点范围及生命周期字段、时间线的 `pos/end`。AABB、进行中擦除位置、运行时容量、指针和内存对齐填充都不保存；WASM 导入后重建派生缓存。
15. 每个物理 chunk 使用 8 字节固定前缀，只保存 payload 长度；没有物理 type、Header TLV、headerLength 或 flags。描述块是 payload 0，且是所有直接子 payload 语义的唯一来源。
16. APP 的描述块显式以 `layers` 数组描述图层与直接子图层容器 payload 的映射。所有 `chunk` 和 `containerIndex` 都是包含描述块的物理 payload 索引，描述块固定为 0；因此 `containerIndex` 必须指向大于 0 的直接子图层容器 payload，不使用文件字节偏移。数组顺序仍是图层顺序。
17. PNTS/STRK 数据块使用小端序、IEEE 754 `f32`、`u64` 时间和 Stroke codec 显式定义的定长记录布局。图层 JSON 只以 `points.chunk`、`points.version`、`strokes.chunk` 和 `strokes.version` 声明逻辑数据到物理 payload 的映射及数据版本；局部 offset、length、count、stride 与字段表不重复写入 JSON。JSON 未知字段忽略；不得依赖 C 结构体的对齐、填充或 ABI。timeline 不进入二进制数据块。
18. 所有容器使用 `FQWWNOTE` 作为 64 位 magic，固定头保存 `major`、`minor` 和 `totalLength`。文件头中的 `major`、`minor` 构成文件版本；文件版本与数据版本分开定义，JSON 中的 `points.version` 和 `strokes.version` 是独立的数据版本。容器是在 NOTE 根文件还是独立 LAYER 文件由读取场景决定；首个 payload 必须是 JSON 编码的容器描述块，JSON payload 必须是严格 UTF-8。
19. NOTE 与 LAYER 描述块可选包含 `reserve.chunks`。每项为 `{ "chunk": number, "id": string }`：`chunk` 是同一容器中从 0 开始的物理 payload 索引，`id` 是扩展的命名空间字符串。同一 `id` 可出现多次；每个 `chunk` 必须唯一、存在，且不得指向描述块或任何核心数据 payload。`reserve` 不是所有 payload 的目录。

## 容器布局

```text
Note Container
├─ fixed header
├─ 描述块（JSON）：图层顺序与可选保留 payload
└─ 图层容器 payload × N
   └─ Layer Container
      ├─ fixed header
      ├─ 描述块（JSON）：图层视图状态、timeline 和数据块描述
      ├─ PNTS: points 二进制记录
      └─ STRK: strokes 二进制记录
```

JSON 是描述层，承载图层的 `view` 视图状态、timeline `pos/end` 以及 `points`、`strokes` 到物理 payload 的映射和版本。二进制数据块的字段与记录布局由固定 Stroke codec 解释；解析器只读取已知 JSON 字段并忽略未知字段。物理前缀不携带类型，因此不得据其推断 payload 语义。

`points`、`strokes` 的 `chunk` 是从 0 开始的直接物理 payload 索引，描述块自身固定为 0。它们分别指向 PNTS、STRK，且可因 PNTS/STRK 的物理重排而取不同索引：

```json
{
  "points": { "chunk": 2, "version": 1 },
  "strokes": { "chunk": 1, "version": 1 }
}
```

LAYER 的核心 payload 为描述块、PNTS 和 STRK。未被核心字段或 `reserve` 声明的额外 payload 可以读取，但不会再次导出；读取方不推断其语义。被 `reserve` 声明的 payload 是不透明扩展数据，读取方保留其字节但不验证其语义。

`reserve` 示例：

```json
{
  "reserve": {
    "chunks": [
      { "chunk": 3, "id": "com.example.extra-data" }
    ]
  }
}
```

APP JSON 的图层清单示例：

```json
{
  "layers": [
    { "containerIndex": 1 },
    { "containerIndex": 2 }
  ]
}
```

`containerIndex` 是包含描述块的直接物理 payload 索引；描述块固定为 0，因此图层容器从 1 开始，而非文件字节偏移。读取方必须验证每个索引唯一、索引存在且不指向描述块，并且 `layers` 数组与实际直接子图层容器 payload 集合一一对应。

图层 JSON 必须包含顶层 `timeline` 对象，其中 `pos` 和 `end` 为 `u32` 且 `pos <= end`；未知属性忽略，`gesture_pos` 不写入文件。

图层 JSON 的 `points`、`strokes` 描述必须分别声明物理 payload 的 `chunk` 索引和正整数数据 `version`。版本 0 无效；当前两类数据版本均为 1，如果版本高于当前实现，读取方报告不兼容。第 1 版使用小端序、IEEE 754 `f32` 和 `u64` 时间；PNTS 为 40 字节记录，STRK 为 16 字节权威状态记录，这些布局由 Stroke codec 校验。

## 文件头（容器头）

所有 NOTE 根文件与独立 LAYER 文件使用相同的 20 字节容器头：

```text
u64 magic             // ASCII "FQWWNOTE"
u16 majorVersion
u16 minorVersion
u64 totalLength
```

所有整数均为小端序。文件头中的 `majorVersion` 和 `minorVersion` 构成文件版本，当前为
`0.1`。容器 magic 不区分 NOTE 与 LAYER，顶层导入的读取场景决定其用途；NOTE 的描述块
以 `layers` 映射直接子图层容器 payload。

首个 payload 必须为容器描述块，固定使用 JSON 编码。LAYER 容器必须有一个 PNTS 和一个 STRK payload；它们的物理顺序由图层 JSON 的 `points.chunk`、`strokes.chunk` 映射确定。文件头中的 `majorVersion` 和 `minorVersion` 是文件版本来源，决定该文件的读取方式与兼容性；JSON 中的 `points.version` 和 `strokes.version` 是独立的数据版本，不是文件版本。

## Chunk 头

每个物理 chunk 使用 8 字节固定前缀，后接 payload：

```text
u64 payloadLength
payload
```

固定前缀没有 type、可扩展字段或 flags。读取方必须验证每个 payload 边界，并以描述块校验核心数据映射与 `reserve` 声明。再次导出时保留核心与 reserve payload 的相对顺序，移除未声明 payload 后允许 payload 索引和字节偏移变化。

## 实施时的固定校验

- 限制文件大小、chunk 数、点数与笔画数。
- 验证容器总长度、所有 payload 边界、JSON 已知字段、核心 payload 与 reserve 的索引映射，以及由 Stroke codec 校验的记录长度、计数、时间线和点范围语义。
- 所有导入校验必须在替换当前笔记之前完成。

## 实施拆分

具体实施任务、边界与验收标准见 [待办事项](../todo.md)。
