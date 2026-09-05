[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Brush / Material System Roadmap

## 目标

本路线用于将当前固定画笔交互逐步升级为基于 Layer 的 Material / WGSL 画笔系统。

核心方向：

- Material 数据属于 Layer，并随 Layer 持久化。
- Brush 是用户交互入口，Brush 面板最终演进为 Inspector。
- 每个 Layer 保存完整 Shader 源码，不使用任何 Shader / Material 引用。
- 默认画笔也必须保存完整 Shader 副本，不存在 `builtin/default` 之类运行时引用。
- Material Library 采用严格的 Copy Semantics：从库中应用材质时复制完整数据，之后与库完全解耦。
- 第一阶段只完成 Mock UI，不接真实 Shader 数据与编译逻辑。

---

## 核心概念

### Layer 与 Material

Material 是 Layer 的渲染配置实体。

```text
Paper
└─ Layer
   ├─ Stroke Data
   ├─ View
   └─ Material
      ├─ WGSL
      ├─ Parameters
      └─ Metadata
```

第一阶段无需实现完整 `Material` 数据结构，但后续实现必须以该方向为目标。

### Brush 与 Inspector

Brush 是 Material 的主要 UI 入口。

```text
Toolbar
   ↓
Brush Button
   ↓
Brush Popover
   ↓
Material Inspector
```

Brush Popover 在第一阶段只是 Mock 面板，但结构应允许后续直接扩展为 Inspector，不应再做一次入口迁移。

### Material Library

Material Library 是模板库，而不是共享资源系统。

```text
Material Library
      |
      | COPY
      v
Layer.material
```

复制完成后：

```text
library change  -X-> layer
layer change    -X-> library
```

Paper 必须保持自包含。

---

# Phase 1：Brush Popover + Shader Editor Mock UI

**状态：已完成**

## 目标

只建立交互入口和组件结构，不接入真实 Material、WGSL 编译、持久化或 Shader 替换逻辑。

该阶段先固定 UI 信息架构和组件边界。Mock 状态仅存在于当前交互会话：不建立 App、Paper 或 Layer 级的 Mock Material 存储，也不作为 Material 业务数据。每次打开都由调用方提供当次数据；Phase 1 的 Shader 数据为默认 Mock WGSL。关闭后清空会话，后续接入真实 Layer Material 时由业务数据替换。

## Brush Toolbar 入口

将现有固定 preset 式画笔交互收敛为单一 Brush 入口。

第一阶段移除红色画笔 preset，保留黑色画笔作为 Brush 入口，并继续保留独立的橡皮擦入口。该调整只收敛 Toolbar 入口，不改变保留画笔与橡皮擦的真实绘制逻辑。

建议 Toolbar 目标结构：

```text
[ Undo ] [ Redo ] | [ Brush ] | [ Layer Strip ]
```

Brush 按钮用于打开 Brush Popover。

## Brush Popover

Brush Popover 作为独立组件实现，内容结构为：

```text
┌─────────────────────────┐
│ Brush                   │
│                         │
│ Material                │
│ Default / Mock Material │
│                         │
│ Fixed Parameters        │
│ Width        ───●────   │
│ Color        ●          │
│                         │
│ Shader                  │
│ Custom WGSL             │
│ [ Edit WGSL ]           │
└─────────────────────────┘
```

要求：

- Width / Color 等仅为 Mock 控件；其值不承诺跨 Popover 会话保存。
- 修改 Mock 控件不得影响真实绘制，也不写入 App、Paper 或 Layer 级 Mock 状态。
- `Edit WGSL` 打开 Shader Editor。
- Popover 不承担 Layer 删除、清空、排序等 Layer 管理操作。
- UI 语义明确为“当前 Layer 的 Brush / Material”。

## Shader Editor Mock Modal

Shader Editor 是独立的模态编辑器。编辑期间显示 Backdrop 并隔离底层应用交互，使一次编辑会话始终绑定打开时捕获的 Paper 与 Layer。Modal 使用接近全屏的固定布局，不支持拖动和缩放；小屏幕下铺满视口。

布局为：

```text
┌──────────────────────────────────────┐
│ Shader Editor                    ×   │
├──────────────────────────────────────┤
│                                      │
│ WGSL textarea                        │
│                                      │
│                                      │
├──────────────────────────────────────┤
│ 固定显示 Mock 编译成功 / dirty 提示  │
├──────────────────────────────────────┤
│ [Reset]            [Discard] [Apply] │
└──────────────────────────────────────┘
```

要求：

- 使用普通 `<textarea>` 即可。
- 不引入 Monaco / CodeMirror。
- 每次打开都使用调用方当次提供的数据；Phase 1 显示默认 Mock WGSL。
- `Apply` 只将当前草稿更新为当前 Session 的 baseline 并保持 Window 打开，以清除 dirty；不写入目标 Layer 或任何跨会话 Mock 状态。
- `Discard`、右上角关闭按钮、Escape、Backdrop 等 Dialog 关闭请求统一交给 Session；存在未应用草稿时必须先确认，拒绝后取消关闭。
- `Reset` 覆盖当前草稿；存在未应用修改时必须先确认，确认后恢复 Mock 默认 WGSL 并保持 Window 打开。
- 固定显示 Mock 编译成功；dirty 时额外显示未应用提示，不建立编译状态链路或错误区域。
- Modal 打开时记录目标 Paper ID 与 Layer ID，并在关闭前保持目标不变；尝试为已打开的 Session 绑定其他目标会被拒绝。
- 打开期间通过 Dialog Backdrop 和模态语义隔离底层 Toolbar、Layer 和 Workspace 操作，不为各业务操作分别增加 Shader 草稿 guard。
- 刷新或关闭浏览器页面时，未应用 Shader 草稿与尚未完成的 Paper autosave 共同接入 `beforeunload` 保护。

## 组件边界

组件文件：

```text
packages/app/src/toolbar/
  brush-popover.tsx

packages/app/src/shader-editor/
  shader-editor-session.ts
  shader-editor-window.tsx
  shader-editor-window.module.css
```

Shader Editor Session 统一管理编辑目标、草稿、当前 Session baseline，以及未应用草稿的保护策略；Modal 组件只负责编辑界面和交互入口。未应用状态以草稿内容与当前 Session baseline 是否一致为唯一判断依据，dirty 判断、确认文案和状态清理由 Session 集中实现。`Apply` 仅更新该 baseline；Session 关闭即清空全部会话状态，不缓存跨会话业务数据。

Shader Editor 的状态和 textarea 逻辑不放入 `toolbar.tsx` 或 Layer Popover。底层业务组件无需感知 Shader 草稿状态，也不承担关闭或切换 Editor target 的职责。打开时由调用方重新提供数据；已捕获的 Paper ID 与 Layer ID 在 Session 存续期间仍固定不变。

## Phase 1 非目标

本阶段明确不做：

- Material SDK 数据模型。
- Layer 持久化 Shader。
- App、Paper 或 Layer 级 Mock Material 存储。
- 跨 Popover / Editor 会话保存 Width、Color 或 Shader 草稿 / 已应用内容。
- WGSL 编译。
- Pipeline 替换。
- 参数 schema。
- Inspector 自动生成。
- Material Library。
- Shader 实际影响渲染。
- Shader 编辑历史。
- Shader 实时预览。
- Shader 语法高亮。

## Phase 1 验收

- Toolbar 存在 Brush 入口。
- Brush Popover 可打开和关闭。
- Brush Popover 包含 Mock 固定参数区域。
- Brush Popover 包含 `Edit WGSL`。
- Shader Editor Modal 可打开和关闭，并在打开期间隔离底层应用交互。
- 一次打开会话始终绑定打开时捕获的 Paper 与 Layer。
- WGSL 文本可编辑。
- Discard 不提交任何跨会话 Mock 修改。
- Apply 仅更新当前 Session baseline 并清除 dirty，不提交 Layer Mock 状态。
- Reset 恢复默认 Mock Shader。
- Layer Popover 与 Brush Popover 职责保持分离。
- Toolbar 已移除红色画笔 preset；黑色画笔作为单一 Brush 入口，橡皮擦继续保留为独立入口。
- 现有动态 Layer、保留画笔与橡皮擦的绘制、撤销重做功能不受影响。

---

# Phase 2：Material 核心数据模型

## 目标

让 Material 成为 Layer 的正式运行时数据。

先保持 Material 极简，不引入 Inspector schema。

建议第一版：

```ts
interface LayerMaterial {
  shaderSource: string;
}
```

Layer 在可用状态下必须始终拥有 Material。

## 默认 Material

新建 Layer 时：

```text
createLayer
   ↓
copy DEFAULT_SHADER_SOURCE
   ↓
Layer.material.shaderSource
```

禁止通过以下方式表达默认 Shader：

```text
builtin/default
shaderId
pluginId
materialRef
```

默认 Shader 只是创建时复制进去的一份普通 WGSL。

## SDK API

建议提供 Layer 级 API，而不是只提供 active-layer 隐式接口。

示意：

```ts
paper.layers.getMaterial(layerId)
paper.layers.getShader(layerId)
paper.layers.setShader(layerId, source)
```

active layer 可以有便利包装，但不应成为唯一能力。

## Phase 2 验收

- 每个 Layer 始终拥有 Material。
- 每个 Layer 始终拥有完整 WGSL。
- 新建 Layer 会复制默认 WGSL。
- 不存在正常运行状态下的空 Shader。
- 不存在 Shader 引用语义。

---

# Phase 3：Per-Layer WGSL 编译与渲染

## 目标

不同 Layer 可以真正使用不同 WGSL 渲染。

```text
Layer A -> Shader A -> Pipeline A
Layer B -> Shader B -> Pipeline B
Layer C -> Shader C -> Pipeline C
                     ↓
                  Composite
```

## Shader ABI

第一版使用固定 Engine ABI。

不要在该阶段做通用自定义参数系统。

原则：

- Engine 继续提供当前已有的固定输入。
- Shader 使用固定 binding / layout / entry contract。
- Layer 只能替换允许的 WGSL 逻辑。
- 不允许任意自定义 bind group layout。
- 不允许任意 WebGPU render pass / pipeline topology。

## Pipeline Cache

数据层保持 Copy Semantics，但 GPU 层允许优化。

```text
shaderSource
   ↓ hash
Pipeline Cache
   ↓
GPU Pipeline
```

相同源码的不同 Layer 可以共用编译后的 pipeline。

## Shader 更新事务

`setShader()` 必须采用候选编译：

```text
new source
   ↓
compile candidate
   ↓
success?
 ├─ yes -> commit source + pipeline
 └─ no  -> keep old source + old pipeline
```

禁止先写入 Layer 再尝试编译。

## Phase 3 验收

- 两个 Layer 可以使用不同 Shader。
- Shader 修改成功后渲染结果更新。
- Shader 编译失败时旧 Shader 保持可用。
- 切换 Layer 不触发无意义的 Shader 重建。
- 相同源码可复用 pipeline。
- active layer 只决定编辑目标，不决定哪些 Layer 被渲染。

---

# Phase 4：Material 持久化

## 目标

Shader 跟随 Layer 保存进 PAPER / Layer 数据。

Layer 描述数据示意：

```json
{
  "view": {
    "left": 0,
    "top": 0,
    "zoom": 1
  },
  "material": {
    "shader": "... complete WGSL source ..."
  }
}
```

## 不变量

- 导出必须写入完整 Shader。
- 导入后无需任何外部 Shader 资源。
- 默认 Material 同样写完整 Shader。
- 不允许持久化 Shader ID / Material ID 引用。
- Paper 文件必须自包含。

## 旧文件兼容

旧 Layer 若缺少 Material：

```text
load old layer
   ↓
copy default material
   ↓
normalize runtime state
```

下次导出写入完整 Material。

## 导入事务

Paper 导入时 Shader 也必须在候选状态中验证。

任一 Layer Shader 无法建立有效 pipeline，则整个 Paper 导入失败，旧 Paper 保持不变。

## Phase 4 验收

- 导出 / 导入后 WGSL 源码逐字恢复。
- 跨实例打开 Paper 时渲染一致。
- 旧 Paper 自动获得默认 Material。
- 导入非法 Shader 不破坏当前 Paper。
- 导出文件不包含任何外部 Shader 引用。

---

# Phase 5：Shader Editor 接入真实 Material

## 目标

将 Phase 1 的 Mock Shader Editor 接到真实 Layer Material。

流程：

```text
activeLayer
   ↓
Brush Popover
   ↓
Edit WGSL
   ↓
capture editingLayerId
   ↓
draft source
   ↓
Apply
   ↓
candidate compile
   ↓
commit Layer Material
   ↓
render
   ↓
autosave
```

## 编辑规则

真实接入后，`Layer.material` 是 applied shader 的唯一数据源；Session 不缓存任何跨会话业务数据。

- 调用方每次打开 Editor 时重新从捕获目标 Layer 读取 `Layer.material`，并捕获 `editingLayerId`。
- 编辑器使用草稿副本。
- textarea 不直接修改 Layer。
- Apply 成功后才将结果写回打开时捕获的目标 Layer，而非当时的 active layer。
- 编译失败时显示错误并保留旧 Layer Shader。
- 不做每键实时编译。
- 可增加显式 `Validate`，但不是必需条件。

## Phase 5 验收

- 编辑当前 Layer Shader 后实际渲染变化。
- 切换 active layer 不会改变已打开 Editor 的目标 Layer。
- 编译失败有明确错误。
- Apply 成功触发正常 autosave。
- Cancel 完全不修改 Material。

---

# Phase 6：Material Parameter Schema + Brush Inspector

## 目标

将 Brush Popover 正式升级为 schema-driven Inspector。

Material 扩展为：

```text
Material
├─ WGSL
├─ Parameter Schema
├─ Parameter Values
└─ Metadata
```

## 参数 schema

第一批建议支持：

```text
f32
i32
bool
color
vec2
enum
```

后续再考虑：

```text
texture
curve
layer input
previous frame input
```

## Inspector 自动生成

```text
Material.schema
      ↓
Inspector Renderer
      ↓
UI Controls
      ↓
Material.values
      ↓
GPU Parameter Buffer
```

UI 不应了解具体 Brush 类型。

## Shader 与 Inspector 的关系

修改 Shader / schema 后，Inspector 可以发生结构变化。

因为 Shader 编辑入口本来就在 Brush Inspector 内，因此该变化在交互上保持一致。

## Phase 6 验收

- 不同 Material 可以声明不同参数。
- Brush Inspector 根据 schema 自动变化。
- 参数修改实时或显式更新 GPU 参数。
- Inspector 不包含具体 Brush 的硬编码 React UI。
- 参数数据随 Layer Material 持久化。

---

# Phase 7：Material Library

## 目标

提供全局 Material 模板库。

Material Library 是独立于 Paper 的模板集合。

```text
Material Library
      ↓ copy
Layer Material
```

## Copy Semantics

应用 Material 时必须复制：

- WGSL。
- schema。
- parameter values / defaults。
- metadata。

复制后双方无引用关系。

## Material Library 操作

后续可提供：

- 新建模板。
- 从当前 Layer 保存为模板。
- 重命名。
- 删除。
- Duplicate。
- Apply to Current Layer。
- Import / Export Material。

但不要引入“链接材质”“同步更新”“自动跟随模板版本”。

## Phase 7 验收

- 从库中应用 Material 后 Paper 仍完全自包含。
- 删除库中模板不影响已有 Paper。
- 修改库中模板不影响已有 Layer。
- 修改 Layer Material 不影响库中模板。
- 从当前 Layer 保存模板产生完整副本。

---

# 暂不进入路线的功能

以下能力明确延后，避免 Material 系统初期失控：

- per-stroke Material。
- 一个 Layer 内混合多 Shader。
- Shader graph。
- 任意 WebGPU binding。
- 任意 render pass。
- Material inheritance。
- Material reference / linked asset。
- Shader 在线仓库。
- 自动插件升级。
- Shader 热重载文件系统。
- 复杂 IDE 能力。
- 多 Layer Shader dependency graph。

---

# 总体阶段关系

```text
Phase 1
Mock Brush Popover
+ Mock Shader Editor
        ↓
Phase 2
Layer Material Runtime Model
        ↓
Phase 3
Per-Layer WGSL Rendering
        ↓
Phase 4
Material Persistence
        ↓
Phase 5
Real Shader Editing
        ↓
Phase 6
Schema-driven Inspector
        ↓
Phase 7
Copy-based Material Library
```

依赖原则：

- UI 可以提前 Mock。
- Material 数据模型必须早于真实 Shader 编辑。
- Shader 编译必须早于 Shader 持久化正式落地。
- Inspector 必须晚于 schema。
- Material Library 必须晚于 Material 自身稳定。
- Material Library 永远不改变 Paper 自包含原则。

---

# 最终目标

最终用户模型应收敛为：

```text
Material Library
      |
      | COPY
      v
Paper
└─ Layer
   ├─ Stroke Data
   ├─ View
   └─ Material
      ├─ WGSL
      ├─ Parameter Schema
      ├─ Parameter Values
      └─ Metadata
             ↑
             |
       Brush Inspector
             |
        Edit WGSL
```

Layer 负责拥有 Material。

Brush 负责编辑 Material。

Inspector 负责解释 Material 参数。

Material Library 负责提供可复制模板。

Paper 始终保存完整、独立、自包含的渲染状态。
