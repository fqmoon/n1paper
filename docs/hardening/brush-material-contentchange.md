[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# BrushMaterial 持久化变更事件

## 问题

`BrushMaterial` 已作为 Layer 的持久化数据写入 PAPER 文件，但当前 `BrushMaterial.setShaderSource()` 成功后不会触发 `contentchange`。

因此 Shader Editor 需要在 App 层显式调用 `autosave.requestAutoSave()`。这使 App 必须知道“修改 BrushMaterial 属于需要持久化的 Paper 内容变化”，与现有由 SDK 发出变化事件、App 统一决定保存策略的职责边界不一致。

如果后续 Inspector、Material Library 或其他入口也能修改 BrushMaterial，每个调用方都必须自行补 autosave，容易遗漏并形成多套 dirty 语义。

## 目标

SDK 统一负责表达“PAPER 持久化内容已经发生变化”，App 继续负责 autosave、dirty 调度和持久化结果。

BrushMaterial 成功提交后应通过现有 `contentchange` 事件通知 App，而不是由具体 UI 入口直接触发 autosave。

## 建议设计

`BrushMaterial.setShaderSource()` 完成候选 WGSL pipeline 编译并成功提交 `shaderSource` 与 pipeline 后，由所属 `N1Paper` 发出：

```ts
{ type: 'contentchange', source: 'material' }
```

事件必须发生在事务成功提交之后：

```text
candidate shaderSource
    ↓
compile pipeline
    ↓
success?
 ┌──No──→ 保留旧 Material，不发 contentchange
 ↓ Yes
提交 shaderSource + pipeline
    ↓
contentchange(source = 'material')
```

App 继续沿用现有统一监听逻辑：非 `load` 的 `contentchange` 触发 `autosave.requestAutoSave()`。Shader Editor 中针对 BrushMaterial 的显式 autosave 调用应删除。

`paper.requestRender()` 与 autosave 语义分离。Shader 更新成功后仍需保证下一帧使用新 pipeline，但“需要重绘”和“持久化内容已变化”是两个独立职责，不应依赖同一个 App 调用点隐式绑定。

## 不引入 materialchange

本阶段不新增独立的 `materialchange` 事件。

`contentchange(source = 'material')` 已足以表达 Paper 持久化内容变化，并能直接复用现有 autosave 链路。若现在增加 `materialchange`，App 将需要额外监听新的事件类型，未来参数、其他材质字段也可能继续扩张为更多平行事件，反而削弱统一 dirty 语义。

未来如果 Inspector 或其他运行时 UI 需要细粒度观察 Material 自身状态，可以再引入专用 `materialchange` 或 `BrushMaterial` 自身的 `change` 事件。该事件应服务于 UI 同步和领域观察，不承担 Paper 是否需要保存的职责。

## 职责边界

```text
SDK
持久化内容发生变化
    ↓
contentchange
    ↓
APP
决定 dirty / autosave 策略
    ↓
AutosaveScheduler
    ↓
Workspace.savePaper()
```

SDK 不负责判断数据是否已经成功写入 IndexedDB，也不维护“已保存/未保存”状态；App 不需要知道哪些具体 SDK API 会修改 PAPER 持久化内容。

## 验收测试

- `setShaderSource()` 成功提交后仅发出一次 `contentchange`，且 `source === 'material'`。
- WGSL pipeline 编译失败时保持旧 BrushMaterial 与旧 pipeline，不发出 `contentchange`。
- Shader Editor 成功 Apply 后不再显式调用 `autosave.requestAutoSave()`，仍可通过统一事件链触发 autosave。
- 非 Shader Editor 入口修改 BrushMaterial 时，同样能够触发统一 autosave。
- Material 变更事件不会在 PAPER 导入候选阶段提前暴露；导入仍遵循既有 `source: 'load'` 语义。
