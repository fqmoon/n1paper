[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Brush / Material System Roadmap

## 目标

本路线用于将当前固定画笔交互逐步升级为基于 Layer 的 Material / WGSL 画笔系统。

核心方向：

- BrushMaterial 数据属于 Layer，并随 Layer 持久化。
- Brush 是用户交互入口，Brush 面板最终演进为 Inspector。
- 每个 Layer 保存完整 Shader 源码，不使用任何 Shader / Material 引用。
- 默认画笔也必须保存完整 Shader 副本，不存在 `builtin/default` 之类运行时引用。
- BrushMaterial Library 采用严格的 Copy Semantics：从库中应用材质时复制完整数据，之后与库完全解耦。
- 第一阶段只完成 Mock UI，不接真实 Shader 数据与编译逻辑。

---

## 核心概念

### Layer 与 BrushMaterial

BrushMaterial 是 Layer 的笔刷渲染配置实体。未来若引入 PaperMaterial，它属于 Paper，不与 BrushMaterial 混用。

```text
Paper
└─ Layer
   ├─ Stroke Data
   ├─ View
   └─ BrushMaterial
      ├─ Type
      ├─ Version
      ├─ WGSL Source
      ├─ Parameter Schema
      ├─ Parameter Values
      └─ Metadata
```

第一阶段无需实现完整 `BrushMaterial` 数据结构，但后续实现必须以该方向为目标。

### Brush 与 Inspector

Brush 是 BrushMaterial 的主要 UI 入口。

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

### BrushMaterial Library

BrushMaterial Library 是模板库，而不是共享资源系统。

```text
BrushMaterial Library
      |
      | COPY
      v
Layer.brushMaterial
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

# Phase 1.5：Layer 对象化公共接口

**状态：已完成**

## 目标

将当前以 `LayerId` 为主的 Layer 公共 API 改为对象式 API。调用方通过 `PaperLayer` 操作 Layer，而不是在常规业务操作中传递 Layer ID。

`LayerId` 仍是内部 LayerManager 的资源定位键，也是 PAPER 文件中的稳定持久化身份；它不是 WASM handle。当前内部 `Layer` 混合了 GPU、WASM、笔画和渲染资源，不直接作为公共对象暴露。

## SDK API

```ts
const layer = paper.layers.active;

paper.layers.items;
paper.layers.activate(layer);
paper.layers.move(layer, 0);
paper.layers.remove(layer);

const createdLayer = paper.layers.add();
```

```ts
interface PaperLayers {
  readonly items: readonly PaperLayer[];
  readonly active: PaperLayer;

  add(index?: number): PaperLayer;
  remove(layer: PaperLayer): void;
  move(layer: PaperLayer, index: number): boolean;
  activate(layer: PaperLayer): void;
}

interface PaperLayer {
  readonly id: string;
}
```

`PaperLayer.id` 仅用于 React key、日志和持久化互操作，不作为常规 Layer 操作的入参。Phase 2 在 `PaperLayer` 上增加 BrushMaterial 能力。

## 对象生命周期

- 同一 Paper 生命周期内，新增、重排和切换 active Layer 不改变既有 `PaperLayer` 的对象身份。
- 删除 Layer、销毁 Paper 或成功导入 Paper 后，对应旧 `PaperLayer` 立即失效；后续访问必须报错，不能静默指向新 Layer。
- 成功导入会替换整个内部 Layer 集合，即使导入后的 Layer ID 恰好相同，导入前的 `PaperLayer` 仍然失效。
- 内部 LayerManager 继续以 LayerId 管理资源；`PaperLayer` 只是公共领域对象和内部运行时对象之间的边界。
- `N1Paper` 内部绘制逻辑改用私有的 active runtime Layer 查询，不再通过公共 getter 泄露内部 `Layer`。

## Phase 1.5 验收

- `paper.layers` 以 `items`、`active` 和 `PaperLayer` 对象提供 Layer 管理能力。
- 新建、删除、重排、切换 active Layer 的行为与现有实现一致。
- Layer Strip 等 App 调用方消费对象式接口，不再以 Layer ID 作为常规操作参数。
- 导入、删除和销毁后的旧对象不会访问或修改任何存活 Layer。
- PAPER 文件中的 Layer ID 与内部 LayerManager 的资源管理语义不变。

---

# Phase 2：BrushMaterial 核心运行时数据模型

**状态：已完成**

已实现范围：SDK runtime 数据模型与公开 Layer API；未接入编译、渲染替换、文件持久化、`contentchange` / autosave 或 App 的 Phase 1 Mock UI。

## 目标

让 BrushMaterial 成为 Layer 的正式运行时数据。先保持 BrushMaterial 极简，不引入 Inspector schema、编译或持久化。

```ts
interface BrushMaterialState {
  type: 'wgsl';
  version: number;
  shaderSource: string;
}
```

- `type` 表示源码类型；第一版固定为 `'wgsl'`，为未来扩展其他材质/源码类型预留标签。
- `version` 是 BrushMaterial 自身的数字版本号；第一版为 `1`，不是 SDK 或 WGSL 规范版本。
- `shaderSource` 保存完整源码文本，字段命名在运行时和后续持久化中保持一致。
- Layer 在可用状态下必须始终拥有 BrushMaterial。

## 默认 BrushMaterial

SDK 内部 `brush-material` 模块的 `DEFAULT_WGSL_SOURCE` 是当前 `stroke.wgsl` 的完整源码，也是默认 BrushMaterial 和现有默认 renderer 的唯一权威来源。它不是 SDK 根入口的公开 API。App Phase 1 的 Mock WGSL 与此无关，不参与 Phase 2。

新建 Layer 时：

```text
create Layer
   ↓
create a fresh BrushMaterial state
   ↓
copy DEFAULT_WGSL_SOURCE into shaderSource
```

每个 Layer 必须创建独立的 BrushMaterial 状态对象。字符串本身不可变，复制默认源码不形成 Shader、Material 或插件引用。

禁止通过以下方式表达默认 Shader：

```text
builtin/default
shaderId
pluginId
materialRef
```

## SDK API

Phase 1.5 的对象式 Layer API 上增加 BrushMaterial 对象：

```ts
const material = paper.layers.active.getBrushMaterial();

material?.getType();
material?.getVersion();
material?.getShaderSource();
await material?.setShaderSource(source);
```

```ts
interface PaperLayer {
  readonly id: string;
  getBrushMaterial(): BrushMaterial;
}

interface BrushMaterial {
  getType(): 'wgsl';
  getVersion(): number;
  getShaderSource(): string;
  setShaderSource(source: string): Promise<void>;
}
```

`setShaderSource()` 只修改所属 Layer 的 runtime BrushMaterial：

- 接受未编译、尚未验证的源码；Phase 2 不验证 WGSL 语法、Engine ABI 或 GPU pipeline。
- 拒绝空白字符串，但对接受的文本逐字保存，不 trim、格式化或替换内容。
- 写入不改变 `type` 或 `version`；调用方不能直接修改这两个字段。
- Layer 已删除、Paper 已销毁或 Paper 已导入替换后，既有 BrushMaterial handle 的读写均报错；存在任意 active stroke 时拒绝修改。

## Runtime 范围

Phase 2 的 BrushMaterial 仅在当前 runtime 存活：

- 不写入 LAYER / PAPER 文件。
- 不接入现有 `contentchange`、autosave 或 App 的真实 Shader Editor。
- 不改变现有默认 pipeline 或任何绘制结果。
- 新实例加载或 `importPaperFile()` 后，Layer 从默认 BrushMaterial 开始；当前实例调用 `exportPaperFile()` 不会清除其 runtime BrushMaterial。

## Phase 2 验收

- 每个存活 Layer 始终拥有独立的 BrushMaterial。
- 每个 BrushMaterial 都含有 `type`、BrushMaterial `version`（第一版为 `1`）和非空 `shaderSource`。
- 新建 Layer 会复制 SDK 默认完整 WGSL。
- 修改一个 Layer 的源码不影响其他 Layer。
- 未编译源码可在 runtime 中逐字读回。
- 不存在 Shader / Material / Plugin 引用语义。
- 不改变现有渲染、PAPER / LAYER 文件格式、autosave 或 Phase 1 Mock UI 行为。

---

# Phase 3：Per-Layer WGSL 编译与渲染

**状态：已完成**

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
   ↓ cache key
Pipeline Cache
   ↓
GPU Pipeline
```

当前实现直接以完整 `shaderSource` 作为 cache key；相同源码可复用已完成的 pipeline，并合并同一源码的并发候选编译。后续如有性能需要可改用 hash，但不是 Phase 3 的功能前提。

相同源码的不同 Layer 可以共用编译后的 pipeline。

## Shader 更新事务

`BrushMaterial.setShaderSource()` 必须采用候选编译：

```text
new source
   ↓
compile candidate
   ↓
success?
 ├─ yes -> commit shaderSource + pipeline
 └─ no  -> keep old shaderSource + old pipeline
```

禁止先写入 Layer BrushMaterial 再尝试编译。

候选编译成功后，SDK 只负责替换 Layer pipeline 并标记该 Layer 需要重绘；SDK 不直接持有 `N1Paper` 的帧调度能力。App 或其他调用方在 `await material.setShaderSource(source)` 成功后，必须主动调用 `paper.requestRender()`，使新 pipeline 在下一帧实际渲染。编译失败时不得请求这次更新对应的重绘。

## Phase 3 验收

- 两个 Layer 可以使用不同 Shader。
- Shader 修改成功后，调用方主动请求渲染，下一帧使用新 pipeline 更新渲染结果。
- Shader 编译失败时旧 Shader 保持可用，且不为失败候选请求重绘。
- 切换 Layer 不触发无意义的 Shader 重建。
- 相同源码可复用 pipeline。
- active layer 只决定编辑目标，不决定哪些 Layer 被渲染。

---

# Phase 4：BrushMaterial 持久化

**状态：已完成**

## 目标

BrushMaterial 跟随 Layer 保存进 PAPER / Layer 数据。

Layer 描述数据示意：

```json
{
  "view": {
    "left": 0,
    "top": 0,
    "zoom": 1
  },
  "brushMaterial": {
    "type": "wgsl",
    "version": 1,
    "shaderSource": "... complete WGSL source ..."
  }
}
```

## 不变量

- 导出必须写入完整 `type`、`version` 和 `shaderSource`。
- 导入后无需任何外部 Shader 资源。
- 默认 BrushMaterial 同样写完整数据。
- 不允许持久化 Shader ID / Material ID 引用。
- Paper 文件必须自包含。

## 旧文件兼容

旧 Layer 若缺少 BrushMaterial：

```text
load old layer
   ↓
create default BrushMaterial
   ↓
normalize runtime state
```

下次导出写入完整 BrushMaterial。

## 导入事务

Paper 导入时 Shader 也必须在候选状态中验证。

任一 Layer Shader 无法建立有效 pipeline，则整个 Paper 导入失败，旧 Paper 保持不变。

## Phase 4 验收

- 导出 / 导入后 `type`、`version` 和 WGSL 源码逐字恢复。
- 跨实例打开 Paper 时渲染一致。
- 旧 Paper 自动获得默认 BrushMaterial。
- 导入非法 Shader 不破坏当前 Paper。
- 导出文件不包含任何外部 Shader 引用。

---

# Phase 5：Shader Editor 接入真实 BrushMaterial

**状态：已完成**

## 目标

将 Phase 1 的 Mock Shader Editor 接到真实 Layer BrushMaterial。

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
commit Layer BrushMaterial
   ↓
render
   ↓
autosave
```

## 编辑规则

真实接入后，`Layer.brushMaterial` 是 applied shader 的唯一数据源；Session 不缓存任何跨会话业务数据。

- 调用方每次打开 Editor 时重新从捕获目标 Layer 读取 `Layer.brushMaterial.getShaderSource()`，并捕获 `editingLayerId`。
- 编辑器使用草稿副本。
- textarea 不直接修改 Layer。
- Apply 成功后才通过打开时捕获目标的 `BrushMaterial.setShaderSource()` 写回，而非当时的 active layer。
- 编译失败时显示错误并保留旧 Layer Shader。
- 不做每键实时编译。
- 可增加显式 `Validate`，但不是必需条件。

## Phase 5 验收

- 编辑当前 Layer Shader 后实际渲染变化。
- 切换 active layer 不会改变已打开 Editor 的目标 Layer。
- 编译失败有明确错误。
- Apply 成功触发正常 autosave。
- Cancel 完全不修改 BrushMaterial。

---

# Phase 6.1：BrushMaterial Parameter Model

## 目标

建立 BrushMaterial 的参数数据框架，但暂不将参数接入 GPU，也不实现 Inspector。

BrushMaterial 扩展为：

```text
BrushMaterial
├─ Type
├─ Version
├─ WGSL Source
├─ Parameter Schema
├─ Parameter Values
└─ Metadata
```

该阶段只建立参数的运行时模型、持久化格式和修改语义，不改变现有 Shader 的渲染结果。

## Parameter Schema

第一批支持：

```text
f32
i32
bool
color
vec2
enum
```

Schema 描述参数的稳定业务身份、类型、默认值及必要的 UI 约束。

Parameter Values 保存当前 Layer BrushMaterial 的实际参数值。

参数值必须与 Schema 保持一致；Schema 更新后，对现有 Values 进行归一化：

- key 与类型兼容的参数保留现有值。
- 新参数使用默认值。
- 类型不兼容的参数恢复默认值。
- 已删除参数对应的值被移除。

后续再考虑：

```text
texture
curve
layer input
previous frame input
```

## BrushMaterial Version

引入 Parameter Schema / Values 后，BrushMaterial 格式升级为新的版本。

旧版本 BrushMaterial 导入时自动补全空 Schema、空 Values 和默认 Metadata，并规范化为当前运行时结构。

导出始终写入当前完整 BrushMaterial 数据。

## 修改语义

BrushMaterial 的 Shader、Schema、Values 和 Metadata 都属于 Layer 的持久化内容。

成功修改后统一产生 Material 来源的 `contentchange`，由现有 Paper autosave 链路处理持久化。

无实际变化的写入不产生新的内容变更。

Shader 与 Schema 等定义性内容需要作为一致的 Material 状态提交，不允许一次失败的修改留下部分更新结果。

## Phase 6.1 非目标

本阶段明确不做：

- GPU Parameter Buffer。
- Material Uniform。
- Brush Inspector 自动生成。
- 参数影响实际 Shader 渲染。
- Width 等现有 Stroke 数据模型修改。
- Shader reflection。
- WGSL 注释 DSL。
- 可视化 Schema Editor。
- Material Library。

## Phase 6.1 验收

- BrushMaterial 可以保存 Parameter Schema 和 Parameter Values。
- 不同 BrushMaterial 可以拥有不同的参数定义。
- Schema / Values 可以随 Layer BrushMaterial 导出和恢复。
- 旧 BrushMaterial 可以规范化到新的运行时结构。
- Material 参数修改进入统一 `contentchange` / autosave 语义。
- 参数框架的引入不改变现有 Paper 的渲染结果。

---

# Phase 6.2：Material Uniform + Brush Inspector

## 目标

将 BrushMaterial 参数接入 GPU，并将 Brush Popover 正式升级为 schema-driven Inspector。

完整链路：

```text
BrushMaterial.schema
      ↓
Inspector Renderer
      ↓
UI Controls
      ↓
BrushMaterial.values
      ↓
Material Parameter Buffer
      ↓
WGSL
```

UI 不应了解具体 BrushMaterial 类型，也不应为具体画笔硬编码参数控件。

## Material GPU 参数

Renderer 提供固定、由引擎管理的 Material 参数绑定。

不同 BrushMaterial 可以通过 Parameter Schema / Values 使用该参数区域，但不得自行声明任意 WebGPU bind group 或改变 Renderer 的资源布局。

参数值修改只更新对应 GPU 参数并重新渲染，不重新编译 Shader。

只有 WGSL Source 等需要改变 Pipeline 的内容才进入 Shader candidate compile 流程。

## 第一版默认参数

第一版默认 BrushMaterial 只声明一个 Material 参数：

```text
color
```

默认值为白色：

```text
[1, 1, 1, 1]
```

现有 StrokePoint 中的 color 数据保持不变。

默认 Shader 在渲染阶段组合两者：

```text
final color = StrokePoint.color × BrushMaterial.color
```

因此默认 Material 参数不会改变现有 Paper 的视觉结果；修改 Material Color 后，则允许当前 Layer 中已有笔画整体发生颜色变化。

本阶段不增加 `widthScale`，也不修改现有 StrokePoint width 或 Brush width 计算逻辑。

## Brush Inspector

Brush Popover 根据当前 BrushMaterial 的 Parameter Schema 自动生成参数控件。

第一批 Schema 类型对应基础 UI 控件，例如：

```text
f32    → numeric control
i32    → numeric control
bool   → checkbox
color  → color control
vec2   → x / y controls
enum   → select
```

具体 BrushMaterial 不在 React 中拥有专用 Inspector 实现。

Shader / Schema 修改后，Inspector 结构可以随新的 Schema 发生变化。

Shader 编辑入口继续位于 Brush Inspector 内。

## Phase 6.2 非目标

本阶段明确不做：

- Width Material 参数。
- 修改现有 StrokePoint 数据格式。
- texture。
- curve。
- layer input。
- previous frame input。
- 任意 WebGPU binding。
- Shader reflection。
- 可视化 Schema Editor。
- per-stroke Material。
- Material Library。

## Phase 6.2 验收

- Parameter Values 可以通过固定 Material GPU 参数区域供 WGSL 使用。
- 参数修改不触发 Shader Pipeline 重新编译。
- Brush Inspector 根据 Schema 自动变化。
- Inspector 不包含具体 BrushMaterial 的硬编码 React UI。
- 默认 BrushMaterial 只增加 `color` 参数。
- 默认状态下现有 Paper 的视觉结果保持一致。
- 修改 Material Color 后，当前 Layer 已有笔画可以随 Material 一起改变颜色。

---

# Phase 7：BrushMaterial Library

## 目标

提供全局 BrushMaterial 模板库。

BrushMaterial Library 是独立于 Paper 的模板集合。

```text
BrushMaterial Library
      ↓ copy
Layer BrushMaterial
```

## Copy Semantics

应用 BrushMaterial 时必须复制：

- type。
- version。
- shaderSource。
- schema。
- parameter values / defaults。
- metadata。

复制后双方无引用关系。

## BrushMaterial Library 操作

后续可提供：

- 新建模板。
- 从当前 Layer 保存为模板。
- 重命名。
- 删除。
- Duplicate。
- Apply to Current Layer。
- Import / Export BrushMaterial。

但不要引入“链接材质”“同步更新”“自动跟随模板版本”。

## Phase 7 验收

- 从库中应用 BrushMaterial 后 Paper 仍完全自包含。
- 删除库中模板不影响已有 Paper。
- 修改库中模板不影响已有 Layer。
- 修改 Layer BrushMaterial 不影响库中模板。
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
Phase 1.5
Object-based Layer API
        ↓
Phase 2
Layer BrushMaterial Runtime Model
        ↓
Phase 3
Per-Layer WGSL Rendering
        ↓
Phase 4
BrushMaterial Persistence
        ↓
Phase 5
Real Shader Editing
        ↓
Phase 6.1
BrushMaterial Parameter Model
        ↓
Phase 6.2
Material Uniform
+ Schema-driven Inspector
        ↓
Phase 7
Copy-based BrushMaterial Library
```

依赖原则：

- UI 可以提前 Mock。
- Layer 对象式公共接口必须早于 BrushMaterial 公共能力。
- BrushMaterial 数据模型必须早于真实 Shader 编辑。
- Shader 编译必须早于 Shader 持久化正式落地。
- Parameter Model 必须早于 GPU 参数与 Inspector。
- Inspector 必须晚于 Schema。
- Material 参数值修改不应要求重新编译 Shader。
- BrushMaterial Library 必须晚于 BrushMaterial 自身稳定。
- BrushMaterial Library 永远不改变 Paper 自包含原则。

---

# 最终目标

最终用户模型应收敛为：

```text
BrushMaterial Library
      |
      | COPY
      v
Paper
└─ Layer
   ├─ Stroke Data
   ├─ View
   └─ BrushMaterial
      ├─ Type
      ├─ Version
      ├─ WGSL Source
      ├─ Parameter Schema
      ├─ Parameter Values
      └─ Metadata
             ↑
             |
       Brush Inspector
             |
        Edit WGSL
```

Layer 负责拥有 BrushMaterial。

Brush 负责编辑 BrushMaterial。

Inspector 负责解释 BrushMaterial 参数。

BrushMaterial Library 负责提供可复制模板。

Paper 始终保存完整、独立、自包含的渲染状态。