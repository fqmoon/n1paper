[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 架构决策记录 (ADR)：文稿文件的数据协议

## 状态
已批准 (Approved)

## Material v4 读取边界更新

**兼容起点是 0.50.0。** 从这一版起写出的一切文件，后续版本必须能打开；基线就是此刻落地的两件事：容器版本 `0.1` 与 Material v4，加上 PAPER / 独立 LAYER / Workspace 三种容器形态与其中的 PNTS / STRK 数据版本。承诺的边界是**文件版本**，不是「哪个版本写出来的」——文件里没有写出时间这种东西，能区分新旧的文件只有版本号。因此：

- 新增格式必须新版本号，并保留旧版本的读取路径；删掉一条读取路径就等于破坏承诺，那需要一个明确的不兼容大版本。
- 已写出的字段只能放宽、不能收紧：像 `enabled` 这种「缺失按 `true` 读」的规则要一直成立，不能因为某天觉得它冗余就改成必填。
- 容器之外的容错保持现有边界：参数值、Shader API 版本能恢复的恢复，不能恢复的回退默认值并报告，不因为恢复失败拒绝整份文稿。

**0.50.0 之前的文件不作保证。** 那时格式还在改，以当前协议的清晰、一致为优先，接受开发期间保存的旧文件无法打开：v3 及更早的 Material、旧 magic、旧 Layer 顶层颜色都不再提供读取兼容与迁移。事实上开发期写出的 v4 文件与 0.50.0 写出的结构相同，多半能打开，但那是巧合而不是承诺。


独立 LAYER 读取和编码均要求 `brushMaterial.version` 为 4；PAPER 读取逐层校验内嵌 LAYER，任一图层包含其他 Material 版本时拒绝整份文稿，并保留当前文稿不变。Workspace 中保存的原始文件字节遵循相同读取边界，不自动迁移或删除已有记录。PAPER 编码仍只包装传入的 LAYER 字节，不承担 Material 迁移或读取校验。

Material 格式版本与 Shader API 版本是独立维度：v4 文件可以声明不同的 Shader API 版本。版本不匹配时保留源码、报告差异，直接使用默认 Shader，不尝试编译或恢复保存的参数值；正常导出仍记录当前 Shader API 版本、保留源码及当前公开参数值。API 元数据更新不代表源码已经迁移或成功编译。

保存参数值的读取边界：PAPER 与独立 LAYER 的读取仍严格校验 Material 固定字段、Material 版本、容器结构、PNTS / STRK、Brush、视图与 timeline，但保存的 `parameterValues` 内容不再作为格式错误拒绝文件，包括未知名称、非法名称、无效值以及显式非对象（含 `null` 与数组）。参数恢复发生在 Layer 导入并拿到可用源码声明之后：合法值恢复，未经声明的名称忽略，已声明但无法使用的值采用声明默认值，缺省集合无诊断，整组非对象结构只产生一次集合级诊断。源码元数据解析失败、WGSL 编译失败或 Shader API 不兼容时不恢复保存值，也不产生由此派生的诊断。恢复结果随导入结果报告，不阻止整份文稿加载；这些边界项以外的错误（包括 Material 固定字段、版本、容器、笔画、资源创建与 Uniform 上传失败）继续拒绝整份导入并保留当前文稿。正常导出只写入实际生效的公开参数值，被忽略或替换的原始值不保留。详见 [Shader 参数命名约定](shader-configurable-parameter-naming.md#参数读取边界更新不可恢复的保存值不再拒绝导入)。

本次仅收紧 Material 读取边界，不改变 PAPER / LAYER 容器、PNTS、STRK、Brush 或 IndexedDB 的版本；参数集合内容的校验改为上文所述的导入时逐项恢复。此处的跨 Shader API 行为取代 [Layer-local 激活状态与切层后缀重建](0002-layer-switch-full-rebuild.md#兼容性)和 [Shader 参数命名约定](shader-configurable-parameter-naming.md)中沿用当前 ABI 编译路径的旧兼容性说明，其余决策不变。

## 背景
文稿同时包含 WASM 管理的笔画与时间线数据，以及 JavaScript 管理的图层视图状态。协议需要支持完整文稿和单个图层的独立导入、导出，并能在未来扩展图层和数据类型。

## 已确认的决定

1. 文稿文件是可编辑源文件，不是当前画面的快照。
2. 每个图层必须保存恢复完整 undo/redo 所需的逻辑状态：点、笔画、笔画生命周期字段，以及时间线当前位置和末端位置。
3. 文件不得直接转储 WASM 内存或 C 结构体；协议定义稳定的逻辑字段，序列化与运行时内存布局解耦。
4. 图层数据不编码运行时角色或能力。图层是否固定视图、是否支持擦除等，由加载它的 APP 版本和运行时策略决定。
5. 每个图层的视图状态保存在图层 JSON 描述块的 `view` 对象中。当前至少包含 `view.left`、`view.top`、`view.zoom`；三个值必须为有限数，且 `zoom` 严格满足 `0.01 < zoom < 100`。JSON 对象允许包含未知属性，读取方忽略不参与当前版本语义的属性。
6. `opacity` 是运行时状态，不写入文件；加载后由 APP 决定。
7. 协议采用两层容器：文稿容器由固定头、容器描述块和多个图层容器组成；每个图层容器本身也是由固定头、容器描述块、PNTS 数据块和 STRK 数据块组成的独立文件。描述块固定采用 JSON 编码。
8. 图层容器内的 JSON、PNTS 和 STRK 只相互引用本容器内的数据。将图层容器单独写出时，不需要重写偏移，也不依赖文稿容器或其他图层。
9. JS 负责浏览器文件 I/O、容器头、JSON、payload 遍历、视图状态和 GPU 资源重建；WASM 负责 PNTS/STRK 数据块中笔画的稳定二进制编码、解码及数据模型校验。timeline 的 `pos/end` 作为 JSON 中的权威标量传给 WASM 校验和恢复。
10. 导入是事务性的：JS 与 WASM 都先在临时状态中解析和校验；只有全部图层、图层 JSON、PNTS 和 STRK 成功后，才替换正在使用的文稿。失败时保留原文稿不变。
11. PAPER 文稿必须包含至少一个图层容器，并允许包含任意数量的图层；空的 `layers` 集合无效。
12. 文稿描述块中的 `layers` 数组以每项的 `id` 表达图层稳定身份，`enabled` 表达图层是否参与合成；数组顺序定义显示和合成顺序。新导出的 PAPER 文件始终写入 boolean `enabled`；旧文件可省略该字段，读取时默认为 `true`，显式非 boolean 值（包括 `null`）属于格式错误。文稿级可选字段 `activeLayerId` 保存当前活动图层的稳定 ID，不持久化图层角色。新导出的 PAPER 文件写入有效的图层 ID；旧文件可省略 `activeLayerId`（或设为 `null`），读取时保留当前活动 ID，若该 ID 不存在则回退首层。非空字符串以外或不存在于 `layers` 的 `activeLayerId` 属于格式错误。独立图层容器本身不携带“第几层”或 `enabled` 语义。旧文件可省略 `id` 或将其设为 `null`，读取时为对应图层生成 ID；下次导出写入生成后的 ID。
13. 导出是提交边界：导出前提交进行中的笔画并 flush 进行中的擦除；PNTS/STRK 数据块只保存提交后的稳定历史，JSON 保存时间线 `pos/end`。导入后不恢复任何进行中的绘制或擦除手势。
14. Stroke data 只保存权威状态：点的输入/绘制字段、笔画的点范围及生命周期字段、时间线的 `pos/end`。AABB、进行中擦除位置、运行时容量、指针和内存对齐填充都不保存；WASM 导入后重建派生缓存。
15. 每个物理 chunk 使用 8 字节固定前缀，只保存 payload 长度；没有物理 type、Header TLV、headerLength 或 flags。描述块是 payload 0，且是所有直接子 payload 语义的唯一来源。
16. APP 的描述块显式以 `layers` 数组描述图层稳定 ID、enabled 状态与直接子图层容器 payload 的映射。每项的 `id` 必须为非空且唯一字符串；新文件必须写入 boolean `enabled`，缺失时按 `true` 读取，显式非 boolean 值无效。所有 `chunk` 和 `containerIndex` 都是包含描述块的物理 payload 索引，描述块固定为 0；因此 `containerIndex` 必须指向大于 0 的直接子图层容器 payload，不使用文件字节偏移。数组顺序仍是显示和合成顺序。
17. PNTS/STRK 数据块使用小端序、IEEE 754 `f32`、`u64` 时间和 Stroke codec 显式定义的定长记录布局。图层 JSON 只以 `points.chunk`、`points.version`、`strokes.chunk` 和 `strokes.version` 声明逻辑数据到物理 payload 的映射及数据版本；局部 offset、length、count、stride 与字段表不重复写入 JSON。JSON 未知字段忽略；不得依赖 C 结构体的对齐、填充或 ABI。timeline 不进入二进制数据块。
18. 所有容器使用 `-1paper\\0` 作为 64 位 magic，固定头保存 `major`、`minor` 和 `totalLength`。文件头中的 `major`、`minor` 构成文件版本；文件版本与数据版本分开定义，JSON 中的 `points.version` 和 `strokes.version` 是独立的数据版本。容器是在 PAPER 根文件还是独立 LAYER 文件由读取场景决定；首个 payload 必须是 JSON 编码的容器描述块，JSON payload 必须是严格 UTF-8。旧 magic 不兼容。

## 容器布局

```text
Paper Container
├─ fixed header
├─ 描述块（JSON）：图层稳定 ID、顺序和 payload 映射
└─ 图层容器 payload × N（N ≥ 1）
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

APP JSON 的图层清单示例（仅示范三层，图层数量不受此示例限制）。`activeLayerId` 为可选字段，旧文件缺失时采用当前活动 ID/首层回退策略：

```json
{
  "activeLayerId": "550e8400-e29b-41d4-a716-446655440001",
  "layers": [
    { "id": "550e8400-e29b-41d4-a716-446655440000", "containerIndex": 1, "enabled": true },
    { "id": "550e8400-e29b-41d4-a716-446655440001", "containerIndex": 2, "enabled": false },
    { "id": "550e8400-e29b-41d4-a716-446655440002", "containerIndex": 3, "enabled": true }
  ]
}
```

`id` 是图层在该 PAPER 文档中的稳定身份，`enabled` 是持久化的合成开关，`containerIndex` 是包含描述块的直接物理 payload 索引；描述块固定为 0，因此图层容器从 1 开始，而非文件字节偏移。读取方必须验证每个 ID 和索引唯一、enabled 类型有效、索引存在且不指向描述块，并且 `layers` 数组与实际直接子图层容器 payload 集合一一对应。

图层 JSON 必须包含顶层 `timeline` 对象，其中 `pos` 和 `end` 为 `u32` 且 `pos <= end`；未知属性忽略，擦除临时 flags 不写入文件。

图层 JSON 的 `points`、`strokes` 描述必须分别声明物理 payload 的 `chunk` 索引和正整数数据 `version`。版本 0 无效。当前 PNTS 为 v4，STRK 为 v1；读取方分别要求对应的精确版本，其他版本报告不兼容。两类记录均使用小端序；PNTS v4 每点按 IEEE 754 `f32` 保存 x、y 和最终 world-space radius，为 12 字节记录；STRK v1 为 16 字节权威状态记录。这些布局由 Stroke codec 校验。旧 PNTS v3 包含额外原始输入字段，当前不提供自动迁移，导入时报告版本不兼容；旧 Shader API 源码若访问已移除字段也需要手动迁移。

## 文件头（容器头）

所有 PAPER 根文件与独立 LAYER 文件使用相同的 20 字节容器头：

```text
u64 magic             // ASCII "-1paper\\0"
u16 majorVersion
u16 minorVersion
u64 totalLength
```

所有整数均为小端序。文件头中的 `majorVersion` 和 `minorVersion` 构成文件版本，当前为
`0.1`。容器 magic 不区分 PAPER 与 LAYER，顶层导入的读取场景决定其用途；PAPER 的描述块
以 `layers` 映射直接子图层容器 payload。

首个 payload 必须为容器描述块，固定使用 JSON 编码。LAYER 容器必须有一个 PNTS 和一个 STRK payload；它们的物理顺序由图层 JSON 的 `points.chunk`、`strokes.chunk` 映射确定。文件头中的 `majorVersion` 和 `minorVersion` 是文件版本来源，决定该文件的读取方式与兼容性；JSON 中的 `points.version` 和 `strokes.version` 是独立的数据版本，不是文件版本。

## Chunk 头

每个物理 chunk 使用 8 字节固定前缀，后接 payload：

```text
u64 payloadLength
payload
```

固定前缀没有 type、可扩展字段或 flags。读取方必须验证每个 payload 边界，并以描述块校验核心数据映射。

## 实施时的固定校验

- 限制文件大小、chunk 数、点数与笔画数。
- 验证容器总长度、所有 payload 边界、JSON 已知字段、非空 `layers` 集合及核心 payload 的索引映射，以及由 Stroke codec 校验的记录长度、计数、时间线和点范围语义。
- 所有导入校验必须在替换当前文稿之前完成。

## 实施拆分

原实施待办已删除。当前容器与文稿编解码实现见 [paper-file 模块](../../packages/sdk/src/paper-file/)，格式回归见 [paper-file.test.mjs](../../packages/sdk/src/paper-file/paper-file.test.mjs)；本 ADR 中的协议与兼容边界继续有效。
