[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Dynamic Layer Conflict Audit

未修改代码、测试或配置。

## 1. 当前真实 Layer 架构概览

真实 Layer 由 SDK 创建：

`N1Paper.create()` → `init()` → `WebGPURenderer.init()` → `_createLayer()` × 2

位置：`packages/sdk/src/n1paper.ts:97-102`

每个 `Layer` 独立持有 WASM stroke contexts、GPU render context、持久纹理、view uniform 和 opacity uniform。真实数据层的身份目前是运行时 `layers` 数组中的对象及其数组下标；没有稳定 Layer ID。

Toolbar 的 `LayerStrip` 则是独立 React Mock，不读取或修改 SDK 的真实 Layer。

---

## 2. 阻断真实 LayerStrip 对接的冲突

### [1] SDK 初始化与导入强制固定两层

文件：  
`packages/sdk/src/n1paper.ts:99-100, 244-255`

类别：  
A. 固定 Layer 数量  
G. 生命周期假设

当前行为：  
初始化直接创建两个 Layer；导入 PAPER 文件时拒绝任何非两层文档。

冲突原因：  
真实 LayerStrip 的增删必须改变 SDK 数据、渲染和保存结果，但 SDK 当前没有动态 Layer 生命周期，且无法加载第三层。

影响范围：  
`N1Paper.create()`、初始化空白文档、workspace 导入、导出后重新导入、所有 App Paper 切换流程。

后续修改方向：  
应将运行时 Layer 集合与导入校验改为面向动态集合，并建立受控的创建、删除及替换生命周期。

---

### [2] Layer 没有稳定身份，顺序是唯一真实标识

文件：  
`packages/sdk/src/n1paper.ts:53-54, 136-145`  
`packages/sdk/src/paper-file/paper-file.ts:43-49, 53-103`  
`docs/adr/paper-file-format.md:38-39`

类别：  
B. Layer 顺序承载业务语义  
F. Storage / Serialization 固定双 Layer

当前行为：  
SDK 通过 `activeLayerIndex` 和数组位置定位 Layer。PAPER 文件仅保存 `layers` 的显示顺序及 payload 映射；不持久化 Layer ID 或角色。

冲突原因：  
目标模型要求稳定 ID 与显示顺序分离。当前删除、重排或导入后无法用稳定身份恢复“当前激活 Layer”或关联工具/UI 状态。

影响范围：  
`setActiveLayer()`、笔画写入、undo/redo/clear、文件加载、未来 LayerStrip 的 key 和选择状态。

后续修改方向：  
应以显式稳定身份表达 Layer，并将显示顺序作为独立关系持久化；不应继续将数组下标作为 Layer 身份。

---

### [3] Toolbar 工具预设固定选择 Layer 0 或 1

文件：  
`packages/app/src/app.tsx:17-35, 53-60, 204`

类别：  
C. Tool 与固定 Layer 耦合

当前行为：  
黑色 Pen 与第一橡皮擦固定 Layer 0；红色 Pen 与第二橡皮擦固定 Layer 1。点击 preset 会同时切换真实 active Layer 和 brush。右键擦除按当前 index 查找 `eraser0` 或 `eraser1`，第三层会抛错。

冲突原因：  
工具选择隐式决定 Layer，且工具集合仅覆盖 0、1。目标模型要求 Pen/Eraser 原则上作用于当前激活 Layer。

影响范围：  
Toolbar → `selectPreset()` → SDK `setActiveLayer()` / `setBrush()` → 输入状态机 → `beginStroke()` → active Layer。

后续修改方向：  
应解除 preset 与 Layer index 的绑定，使工具选择和当前激活 Layer 选择成为独立状态；擦除 brush 不应以 Layer 序号查找。

---

### [4] LayerStrip 与真实 Paper 完全脱节

文件：  
`packages/app/src/toolbar/layer-strip.tsx:11-53, 68-110`  
`packages/app/src/toolbar/toolbar.tsx:45`

类别：  
非真实数据冲突 / 已知 Mock  
H. Tests 固化旧行为

当前行为：  
组件内部固定从两个 `MockLayer` 开始；新增、删除、选择均只修改 React 本地数组。其 `id` 是本组件会话内递增数字，不进入 SDK 或文件。

冲突原因：  
这不是旧 SDK Layer 架构本身，却是对接真实 LayerStrip 的直接阻碍：UI 所见 Layer、UI active Layer 与真实绘制目标可以完全不一致。

影响范围：  
Toolbar 展示、Layer 选择、Layer 增删入口、workspace 切换后的 UI 状态。

后续修改方向：  
待底层真实动态 Layer 与稳定 ID 可用后，LayerStrip 应由真实文档状态驱动，不能保留本地模拟 Layer 集合。

---

### [5] View 操作永久绑定第二层

文件：  
`packages/sdk/src/n1paper.ts:99-100, 195-227, 253-255`

类别：  
B. Layer 顺序承载业务语义  
E. View transform 与 Layer index 耦合

当前行为：  
`_mutableViewer` 在初始化和导入后总是指向 `layers[1].viewer`。`getView()`、pan、wheel zoom、pinch zoom 和 `transformView()` 均修改该 Viewer。

冲突原因：  
“不响应 View 变换”的 Layer 是通过“不是第二层”这一隐式位置语义实现的。删除、重排或插入 Layer 会改变职责；active Layer 也不会改变 View 目标。

影响范围：  
App 输入 → `InteractionMachine` → `getView()` / `pan()` / `transformView()` → SDK 第二 Layer Viewer → Layer render → GPU draw。

后续修改方向：  
应以显式 Layer 行为属性或文档级 View 策略表达该差异，不能以数组 index 表达。

---

## 3. 非阻断但必须后续处理的冲突

### [6] SDK 对外暴露可变 `layers` 数组，但没有动态生命周期 API

文件：  
`packages/sdk/src/n1paper.ts:53, 229-278`

类别：  
G. 生命周期假设

当前行为：  
Renderer、resize、导出和 destroy 会遍历数组，外部技术上可直接修改 `layers`；但没有受控 add/remove/reorder API，也不会同步 active index、Viewer 指针或资源生命周期。

冲突原因：  
直接 `push`/`splice` 看似可用，但删除 Layer 1 会使 `_mutableViewer` 指向已销毁对象；删除 active Layer 可能使 `activeLayerIndex` 越界。导入仍固定要求两层。

影响范围：  
动态增删、销毁、导入替换、当前 Layer 状态。

后续修改方向：  
应将 Layer 集合变更收敛在 SDK 生命周期操作中，并同步维护 active Layer 与 View 关联。

Potential bug：若通过公开数组直接删除真实 Layer 后自行销毁该 Layer，下一次 View 操作可能访问已销毁的 Viewer 所属 Layer。

---

### [7] 测试固化双 Layer 与第二层 View

文件：  
`packages/sdk/src/n1paper.test.mjs:74-81, 100, 202-224, 229-259`  
`packages/app/src/toolbar/layer-strip.test.tsx:38-44, 88-166`

类别：  
H. Tests 固化旧行为

当前行为：  
SDK 测试 helper 固定构造两层，并固定第二层作为 `_mutableViewer`。LayerStrip 测试断言初始两个 Mock Layer，并覆盖其本地增删和按位置选择规则。

冲突原因：  
这些测试会阻碍动态模型改造，但其中 LayerStrip 测试验证的是 Mock UI 行为，不应误判为真实数据层行为。

影响范围：  
SDK 编辑器测试、Toolbar UI 测试。

后续修改方向：  
在真实 Layer 模型确定后，改为验证任意数量、稳定 ID、真实 active Layer 和明确 View 行为。

---

## 4. 固定双 Layer 假设清单

| 位置 | 类别 | 当前假设 | 严重度 | 是否阻断 |
|---|---|---|---|---|
| `sdk/src/n1paper.ts:99-100` | A | 初始化永远创建两个 Layer | BLOCKER | 是 |
| `sdk/src/n1paper.ts:247` | A / F | 导入只接受两个 Layer | BLOCKER | 是 |
| `sdk/src/n1paper.ts:100,254` | B / E | 第二层承载可变 View | BLOCKER | 是 |
| `app/src/app.tsx:17-35,53-60` | C | Pen/Eraser preset 固定指向 0、1 | BLOCKER | 是 |
| `app/src/app.tsx:204` | C | 右键 Eraser 仅有 `eraser0/eraser1` | HIGH | 是 |
| `app/src/toolbar/layer-strip.tsx:11-53` | Mock / H | UI 从两个本地 Mock Layer 开始 | HIGH | 是 |
| `sdk/src/paper-file/paper-file.ts:43-103` | F | 文件只保存顺序，无稳定 ID | HIGH | 是 |
| `sdk/src/n1paper.ts:53,229-278` | G | Layer 集合可被外部改动但无同步生命周期 | MEDIUM | 否 |
| `sdk/src/n1paper.test.mjs` | H | 测试夹具固定两个 Layer、第二层 View | MEDIUM | 否 |
| `app/src/toolbar/layer-strip.test.tsx` | H / Mock | 测试固定 Mock 两层 | LOW | 否 |

---

## 5. Tool / Layer 耦合

### Pen

当前调用链：

Toolbar preset  
→ `App.selectPreset()`  
→ `setActiveLayer(preset.layer)`  
→ `setBrush(preset.brush)`  
→ 普通 Pointer input  
→ `N1Paper.beginStroke()`  
→ `activeLayer.strokeStart()`

因此 Pen 最终写入当前 active Layer，但 active Layer 是由 preset 中写死的 `layer: 0/1` 决定的，而非 LayerStrip。

### Eraser

Toolbar 橡皮擦调用链：

Toolbar preset  
→ `App.selectPreset()`  
→ 固定切换至 0 或 1  
→ 以 eraser Brush 开始 stroke  
→ 当前 active Layer

右键橡皮擦调用链：

右键 Pointer  
→ `InteractionMachine`  
→ `getEraserBrush()`  
→ `createEraserBrush(paper.activeLayerIndex)`  
→ `N1Paper.beginStroke(point, brush)`  
→ 当前 active Layer

结论：SDK 的 Stroke 目标由 active Layer 决定；但 App 以固定工具 preset 和 `eraser0/eraser1` 约束 active Layer，因此整体仍属于固定 Layer 耦合。

---

## 6. View / Layer 耦合

完整调用链：

App 输入  
→ `InteractionMachine.pan()` / `zoomAt()` / `transformView()`  
→ `N1Paper._requireViewer()`  
→ `_mutableViewer`  
→ `layers[1].viewer`  
→ `Layer.render()` 写入该 Layer 的 view uniform  
→ WebGPU draw

特判发生在 SDK，不在 App 或 Renderer：

- `Layer 1` 接收交互 View transform；
- `Layer 0` 保留自身 Viewer，因此不跟随这些操作；
- Renderer 对所有 Layer 一视同仁，使用各 Layer 自己的 Viewer，并无 index 特判。

其它依赖行为：

- 文件格式逐 Layer 保存 View；
- 导入后 `_mutableViewer` 再次固定到第二 Layer；
- active Layer 切换不会切换 View 操作目标。

---

## 7. Renderer 与动态 Layer 的兼容程度

Renderer 本身基本兼容任意数量 Layer：

- `resize()` 遍历所有 Layer；
- `_renderOnce()` 遍历所有 Layer；
- `compositeLayers()` 对传入的可迭代 Layer 按顺序合成；
- 每个 Layer 独立分配 GPU buffers、uniform、persistent texture 和 bind group；
- 未发现固定两个 GPU slot、固定两次 draw call 或固定 index 矩阵。

位置：  
`packages/sdk/src/n1paper.ts:229-270`  
`packages/sdk/src/webgpu-renderer.ts:389-424`  
`packages/sdk/src/layer.ts:69-113, 707-754`

结论：Renderer 可自然绘制第三个已正确创建、注册和生命周期管理的 Layer；硬限制在 `N1Paper` 的创建、导入、View 指针和缺失的动态管理接口，而非 GPU 合成循环。

---

## 8. Storage / File Format 兼容程度

PAPER 格式本身支持第三层：

- 编码接受任意非空 `layerFiles`；
- 解码接受任意非空 descriptor.layers；
- 顺序由 descriptor `layers` 数组定义。

位置：  
`packages/sdk/src/paper-file/paper-file.ts:43-103`

因此，**仅为支持第三层数量不需要升级 PAPER 容器格式**。

但格式不保存稳定 Layer ID、角色或功能属性：

- Layer 顺序是唯一持久化关系；
- Layer 文件不包含自身位置或角色；
- stable ID 与显示顺序分离的目标，不能由现有数据表示。

位置：  
`docs/adr/paper-file-format.md:38-39`

结论：数量兼容；稳定 ID 和显式 Layer 属性不兼容，后续需要扩展持久化语义。当前 SDK 导入层的 `length !== 2` 检查仍会拒绝合法的三层格式文件。

---

## 9. 推荐解除顺序

稳定 Layer 身份与动态集合  
→ 导入/导出与 Layer 生命周期  
→ active Layer 状态  
→ View 行为从 index 解耦  
→ Tool 与 Layer 解耦  
→ 真实 LayerStrip 对接  
→ 测试迁移

---

## 10. 无冲突项

- 单个 `Layer` 的 WASM history/drawing/segment contexts 独立。
- 单个 `Layer` 的 GPU stroke buffer、View uniform、opacity uniform、持久纹理独立。
- Renderer 的合成循环没有固定双 Layer draw 顺序。
- SDK 的 `beginStroke`、undo、redo、clear 都作用于当前 active Layer，而非硬编码 Layer 0/1。
- Paper 文件容器已可编码、解码任意非空数量的 Layer 文件。
- WASM 接口未暴露固定 Layer 数量、Layer index 或特定 Layer 角色；它只处理单个 stroke context。
- Workspace 管理多个 Paper，不限制 Paper 数量；它不维护自己的 Layer 模型。

---

## 特别问题答复

1. **真实 Layer 在哪里创建？**  
   SDK 的 `N1Paper.init()`，`packages/sdk/src/n1paper.ts:99`。

2. **为什么数量固定为 2？**  
   初始化显式创建两个，导入显式要求恰好两个；这是当前 SDK 的阶段性设计。

3. **稳定身份目前使用什么表示？**  
   没有稳定 ID；运行时使用数组位置/index。LayerStrip 的数字 ID 仅是 UI Mock。

4. **active Layer 是否真实存在于数据层？**  
   存在于 SDK 运行时状态：`activeLayerIndex`。但它不是稳定 ID，且不写入文件。

5. **Pen 写入哪个 Layer？由谁决定？**  
   写入 SDK 当前 active Layer；App 的 preset 选择会预先把 active Layer 固定设为 0 或 1。

6. **Eraser 作用于哪个 Layer？由谁决定？**  
   写入 SDK 当前 active Layer；Toolbar eraser preset 固定切到 0/1，右键擦除按 active index 选择仅支持 0/1 的 eraser brush。

7. **不响应 View 的 Layer 在哪里特判？**  
   SDK `N1Paper` 的 `_mutableViewer = layers[1].viewer`；Renderer 没有 index 特判。

8. **Renderer 能自然处理第三个 Layer 吗？**  
   GPU 渲染与合成循环可以；完整 SDK 运行时当前不可以自然创建、导入和管理第三层。

9. **Storage / Paper 文件格式支持第三个 Layer 吗？**  
   格式支持；`N1Paper.importPaperFile()` 当前拒绝。

10. **删除真实 Layer 会破坏哪些假设？**  
    active index、固定第二层 Viewer、导入两层校验、工具 preset 的 0/1 映射、以及无受控资源注销的生命周期假设。

11. **LayerStrip 对接前必须先解除什么？**  
    动态 Layer 生命周期、稳定 ID、真实 active Layer、导入限制、固定 View index、Pen/Eraser 的固定 index 绑定。

12. **哪些可晚于 LayerStrip 对接？**  
    Renderer GPU 合成无需为数量扩展而重构；Mock UI 测试迁移、Layer 名称/排序等交互细节可在真实数据对接后处理。
