[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# TODO 3 实施方案：独立 LAYER 文件读写

## 目标

实现单个图层的独立文件导出与导入。文件由固定 header、JSON 描述块、PNTS 数据块和 STRK 数据块组成，不依赖 NOTE 父容器或其他图层。

TODO 3 只负责独立 LAYER 字节编解码和 `Layer` 状态适配，不加入 NOTE 多图层事务或浏览器文件选择/下载 UI；NOTE 集成属于 TODO 4。

## 已确定的协议约束

- fixed header 的 `majorVersion/minorVersion` 是唯一版本来源，当前为 `0.1`。
- JSON 不包含 `asset.format`、`asset.version`、`asset.minVersion`，也不加入尚未定义的扩展字段。
- LAYER 文件严格包含 `JSON`、`PNTS`、`STRK` 三个 chunk；JSON 固定为第 0 个 chunk，PNTS 与 STRK 可重排；TODO 5 之前遇到未知 chunk 直接拒绝。
- JSON 描述块严格使用 UTF-8；损坏字节必须拒绝，不得替换为 U+FFFD 后继续解析。
- JSON 顶层至少包含 `view`、`timeline`、`points` 和 `strokes`；额外顶层属性不参与当前版本语义并被忽略。`view` 恰好包含 `left`、`top`、`zoom`，`timeline` 恰好包含 `pos`、`end`。
- `view.left/top/zoom` 都必须是有限数，且 `zoom` 必须严格满足 `0.01 < zoom < 100`，与当前 `Viewer` 的可精确恢复范围一致；不得依赖 setter 的静默钳制。
- `timeline.pos/end` 都必须是 `u32`，且 `pos <= end`。
- `opacity`、AABB、WASM 指针、运行时容量、内存填充和进行中的手势不持久化。
- PNTS 使用固定 40 字节记录，STRK 使用固定 16 字节记录；数据采用协议定义的小端布局，不使用 C/WASM 结构体内存布局。
- 导入时目标 Layer 若正在绘制或擦除，直接拒绝，保持目标不变。
- 导出按 ADR 作为提交边界：提交进行中的绘制并 flush 擦除。

## 实现接口

### 纯 LAYER 编解码器

新增 `src/js/note-file/layer-file.js`，提供不依赖 WebGPU 的字节接口：

```js
encodeLayerFile({ view, timeline, pointsData, strokesData }) => Uint8Array
decodeLayerFile(input) => {
    view,
    timeline,
    pointsData,
    strokesData,
}
```

`encodeLayerFile` 使用已有 `container.js` 的 `encodeContainer`、`encodeJsonPayload` 和 `CHUNK_TYPE`；`decodeLayerFile` 使用对应 decode 原语后执行 LAYER 语义校验，并返回独立的 `Uint8Array` 数据副本。

JSON 以 `points`、`strokes` 直接描述两个数据块。每项必须包含：

```json
{
  "chunk": 1,
  "offset": 0,
  "byteLength": 0,
  "count": 0,
  "stride": 40,
  "fields": []
}
```

`chunk` 是从 0 开始的直接物理 chunk 索引，JSON 自身为 0。`points.chunk` 与 `strokes.chunk` 必须不同，且分别指向 PNTS、STRK；它们不要求固定为 1、2。每个 `fields` 项恰好为 `{ "name", "type", "offset" }`；`name` 为字段名，`type` 为协议标量类型，`offset` 为记录内的非负安全整数偏移。字段表必须逐项等于下表，不能省略、重排或扩展：

| 数据 | name | type | offset |
| --- | --- | --- | --- |
| PNTS | `x`、`y`、`z`、`width` | `f32` | 0、4、8、12 |
| PNTS | `color` | `u32` | 16 |
| PNTS | `pressure`、`tilt`、`ori` | `f32` | 20、24、28 |
| PNTS | `time` | `u64` | 32 |
| STRK | `point_idx`、`point_count`、`created_at`、`erased_at` | `u32` | 0、4、8、12 |

`encodeLayerFile` 根据固定字段表、输入 payload 长度和固定 stride 生成 `points`、`strokes` 描述，不接受调用方提供 descriptor。编码采用 `JSON, PNTS, STRK` 的规范顺序，并写入 `points.chunk: 1`、`strokes.chunk: 2`；解码器必须按映射接受 PNTS/STRK 的重排。编码前也验证 view、timeline、payload 长度和 stride 对齐。

编解码器必须验证：

- fixed header、magic、版本和总长度；
- 物理 chunk 恰好有一个 JSON、一个 PNTS、一个 STRK；JSON 固定为第 0 个，PNTS/STRK 可重排，当前版本不接受未知 chunk；
- 严格 UTF-8、JSON 语法，以及必填顶层属性、view、timeline、`points`、`strokes` 和字段表；额外顶层属性必须被忽略；
- `chunk`、`offset`、`byteLength`、`count`、`stride` 均为非负安全整数；先验证 `chunk` 索引存在、不同且指向正确 FourCC，再检查 `count * stride` 不溢出安全整数，最后验证 `offset === 0`、`stride === 40/16`、`byteLength === count * stride`，以及 descriptor 长度等于实际 payload 长度；
- `decodeLayerFile` 返回与输入和容器内部 view 均无共享的 `Uint8Array` 副本。

`container.js` 的 `decodeJsonPayload` 统一改用 `new TextDecoder('utf-8', { fatal: true })`，因此所有使用该 JSON 原语的容器描述块都拒绝非法 UTF-8。

### Layer 适配

在 `src/js/layer.js` 增加：

```js
layer.exportLayerFile() -> Uint8Array
layer.importLayerFile(input) -> void
```

导出流程：

1. 检查并提交进行中的绘制，flush 进行中的擦除。
2. 读取 `_wasmCtx` 的 timeline `pos/end`。
3. 通过一个 4 字节 WASM 临时长度指针调用 `sd_stroke_measure_points` 和 `sd_stroke_measure_strokes`；仅在长度非零时为 PNTS/STRK 分配调用方 buffer。
4. 调用 `sd_stroke_encode`，从当前 `HEAPU8` 复制两个独立 payload，再构造 JSON/PNTS/STRK LAYER 文件。
5. 在 `finally` 中释放长度指针及全部非零 payload 指针；不得让文件保存 WASM 指针或内存 view。

导入流程：

1. 若 `_currentDrawingStrokeId` 或 `_lastEraserPoint` 非空，立即拒绝。
2. 调用 `decodeLayerFile` 完成容器、JSON 和数据视图校验。
3. 新建临时 `StrokeContext`；仅为非空 PNTS/STRK 分配 WASM 输入 buffer、复制数据并调用 `sd_stroke_decode`，由 WASM 校验记录范围、生命周期、浮点与 timeline 模型。
4. 使用临时 context 创建临时 `RenderContext`，以其运行时 point/stroke 内存布局重建 history GPU buffer、AABB 和 timeline uniform；PNTS/STRK 协议布局不可直接作为 GPU buffer 布局使用。
5. 全部上述步骤成功后才提交：交换 `_wasmCtx`、`renderContext` 和 viewer，恢复为 history 渲染状态，清空 drawing/segment 临时 context，保持原 opacity，并标记需要重绘。
6. 提交后删除旧 `StrokeContext` 并清理旧 `RenderContext`。提交之前或期间发生异常时，只清理候选 context、候选 render context 与全部临时 WASM buffer；原 context、view、GPU 可见状态和 opacity 均不变。

将 history GPU 上传抽为接收 `StrokeContext` 与目标 `RenderContext` 的内部辅助方法，供正常绘制与候选导入复用。任何可能失败的 GPU 创建、上传或 bind group 构建都必须发生在交换前；旧 GPU 资源不得在候选阶段被修改或销毁。

## 测试计划

### 纯编解码测试

- 空图层和包含点/笔画的 LAYER 文件往返。
- fixed header、版本、总长度、严格 UTF-8 和三类 chunk 的数量验证；编码输出规范顺序，解码接受 PNTS/STRK 重排。
- view、timeline、points/strokes 映射及完整固定字段表往返。
- 非法 magic、版本、总长度、UTF-8、JSON、缺失/重复/未知 chunk，以及错误或重复的 `chunk` 映射拒绝。
- 分别破坏 `chunk`、`offset`、`byteLength`、`count`、`stride`、字段名、类型、偏移、字段顺序、非安全整数和 `count * stride` 溢出，确认导入失败。
- 拒绝非有限 `left/top/zoom`、`zoom` 边界值及非 `u32` 或倒置的 timeline。
- 确认 decode 返回的数据不依赖原输入或容器内部视图。

### WASM/Layer 集成测试

- 更新 `src/js/layer.test.mjs` 的 WASM mock，覆盖 measure、encode、decode、timeline、`malloc/free`、context 删除和可注入的 GPU 重建失败。
- 真实 WASM smoke 独立覆盖 codec 的记录语义、调用方 buffer ABI 与失败不变性；Layer/WebGPU 测试只覆盖状态交换和 GPU 资源行为。
- draw、erase、undo/redo 历史导出后再导入，点、笔画生命周期、view 和 timeline 完全一致；导入后 AABB、history GPU buffer 和 timeline uniform 均由候选 context 重建。
- 非法 timeline、记录范围、生命周期、非有限点数据、WASM decode 错误和候选 GPU 重建错误均拒绝，且原 context、view、GPU 可见状态和 opacity 不变。
- 成功导入后候选资源成为当前资源，旧 context/render context 被释放；失败路径释放候选 context 与所有已分配 WASM buffer。
- 活动绘制或擦除时导入被拒绝。
- 导出活动绘制/擦除时按 ADR 提交手势。
- opacity 在导出文件中不存在，导入后保持目标 Layer 原值。

### 回归验证

- 现有 `src/js/note-file/container.test.mjs` 保持通过。
- native `stroke_codec_test` 和 WASM smoke test 保持通过。
- 在环境可用时运行 `npm test`；若浏览器/WebGPU 运行环境缺失，单独报告该验证缺口。

## 完成标准

- 任意已提交 Layer 可以导出为独立 LAYER 文件，并在无 NOTE 父容器时导入。
- 往返恢复完整编辑历史、view 和 timeline。
- 非法数据视图或 WASM 数据校验失败不会修改目标 Layer。
- 不引入 `asset.*`、NOTE UI、NOTE 多图层事务、未知 chunk 保留或 checksum/version 扩展。
