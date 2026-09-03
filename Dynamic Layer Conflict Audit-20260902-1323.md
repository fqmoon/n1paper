[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Dynamic Layer Conflict Audit

本审计记录的动态图层冲突已完成收口：SDK 支持任意非空层数和稳定 `LayerId`，App 的工具不再选择图层，`LayerStrip` 已接入 SDK 图层门面。默认两层只是空白文稿的默认值，不是协议或运行时上限。

## 1. 当前真实 Layer 架构概览

真实 Layer 由 SDK 创建并由 `LayerManager` 持有：

`N1Paper.create()` → `init()` → `LayerManager.createInitial()` → `_createLayer()` × 2（默认）

每个 `Layer` 独立持有 WASM stroke contexts、GPU render context、持久纹理、view uniform 和 opacity uniform。SDK 以稳定 `LayerId` 标识图层；`layers.ids` 的数组顺序只表示显示/合成顺序。

`N1Paper.layers` 是 App 使用的唯一图层数据来源，提供 `ids`、`count`、`activeId` 以及按 ID 的 `add()`、`remove()`、`move()`、`setActive()`。`LayerStrip` 读取这些快照并订阅 `contentchange` / `viewchange`，不再维护图层数组、active 图层或递增 ID。

## 2. 冲突处理结果

### [1] 已解除：默认两层但接受任意非空层数

文件：`packages/sdk/src/layer-manager.ts`、`packages/sdk/src/n1paper.ts`、`packages/sdk/src/paper-file/paper-file.ts`

- 空白文稿仍默认创建 2 层，但这不是上限；
- PAPER 导入支持 1、2、3、N 层；
- 导入先构造并验证全部候选 Layer，成功后原子替换旧集合；失败时释放候选资源并保留原状态；
- 导出和重新加载保留实际图层顺序与稳定 ID；
- 因此本项不再是 BLOCKER。

### [2] 已解除：Layer 身份、顺序和生命周期已分离

`LayerManager` 以 `{ id, layer }` 条目持有真实 Layer，以 `activeLayerId` 表达当前层。数组顺序定义显示和合成顺序；`activeLayerIndex` 和按 index 的选择接口仅作为 deprecated compatibility API。

`N1Paper.layers` 提供受控的增删、重排和按 ID 切换。删除活动层时优先选择原位置的后继层，删除末层时选择前一层；文稿始终至少保留一层。操作会拒绝活动笔画期间的状态变更，并正确释放被删除 Layer 的 WASM/GPU 资源。

### [3] 已解除：Toolbar 工具不再耦合 Layer 0/1

文件：`packages/app/src/app.tsx`

- preset 不再携带 `layer` 字段；
- `selectPreset()` 只设置 Brush，不调用 `setActiveLayer()`；
- Pen 和 Eraser 都作用于 SDK 当前 `activeLayer`；
- 右键擦除使用一个与图层无关的通用 eraser Brush，不再按 `activeLayerIndex` 查找 `eraser0` / `eraser1`。

调用链现在是：

`Toolbar preset` → `App.setBrush` → `beginStroke` → SDK 当前 `activeLayer`

### [4] 已解除：LayerStrip 使用真实 SDK 状态

文件：`packages/app/src/toolbar/layer-strip.tsx`、`packages/app/src/toolbar/toolbar.tsx`

- 没有本地 Layer 数组、active Layer、递增 ID 或 Mock Layer；
- 列表、顺序、active ID 和数量均读取 `paper.layers`；
- 选择调用 `paper.layers.setActive(id)`；添加调用 `add()` 后以返回的 ID 调用 `setActive()`；删除调用 `remove(activeId)`，由 SDK 决定删除后的活动层；
- SDK 的 `contentchange` / `viewchange` 通知驱动 UI 刷新，因此 workspace 导入或切换 Paper 后会跟随 SDK 状态更新；
- `openLayerId` 仅是 Popover 开关状态，不是图层数据状态。

### [5] 已解除：View 始终绑定当前 active Layer

`getView()`、pan、zoom、pinch zoom 和 `transformView()` 每次通过当前 active Layer 取得其 `viewer`。默认值仍为两层，但运行时和导入均支持任意非空层数；View 不再固定绑定第二层。

活动层实际改变时，SDK 发送一次 `viewchange / layeractive`；重复选择同一 ID 不发送事件。兼容的 index API 也使用相同通知逻辑。

### [6] 已解除：SDK 图层集合由受控生命周期 API 管理

新增、删除、重排和切换都经过 idle 检查，统一更新运行时状态并请求重绘。导入时完整候选集合成功后才替换 manager，旧集合随后销毁。SDK 不向 App 暴露可写的 Layer 集合。

### [7] 已解除：测试不再把双层 Mock 当作协议

回归覆盖包括：

- 单层导入、导出、再加载；
- 三层导入、显示顺序和稳定 ID；
- 1/2/3 层保存→加载回环；
- LayerStrip 使用真实 SDK contract/facade 的单层与三层行为；
- LayerStrip 选择、添加、删除和 facade 外部状态通知；
- `layers.setActive()` 及兼容 index API 的活动层事件。

## 3. Renderer 与文件格式

Renderer 遍历传入的 Layer 集合进行 resize、render 和 composite，没有固定两个 GPU slot、draw call 或 index 矩阵。PAPER 容器也已支持任意非空数量，`layers[].id` 保存稳定身份，数组顺序保存显示/合成顺序；数量扩展不需要升级容器格式。

格式不保存活动层、图层角色、名称、opacity 或 visibility。导入时若当前活动 ID 仍存在则尝试保留，否则回退到第 0 层；active Layer 本身仍是运行时状态。

## 4. 固定假设清单（更新后）

| 位置 | 当前事实 | 状态 |
|---|---|---|
| `sdk/src/n1paper.ts` | 空白文稿默认两层，运行时可增删为任意非空数量 | 非阻断默认值 |
| `sdk/src/n1paper.ts` / `paper-file` | 导入、导出支持任意非空层数和稳定 ID | 已完成 |
| `app/src/app.tsx` | Pen/Eraser 只选择 Brush，不选择 Layer | 已完成 |
| `app/src/toolbar/layer-strip.tsx` | 列表和 active 状态来自 SDK facade | 已完成 |
| `sdk/src/n1paper.test.mjs` | 覆盖单层、三层、回环和活动层事件 | 已完成 |
| `app/src/toolbar/layer-strip.test.tsx` | 覆盖单层、三层、真实 facade 操作和外部通知 | 已完成 |

## 5. 后续仅保留的风险与扩展项

- active Layer 不直接持久化；导入时仅按稳定 ID 尝试保留，缺失则回退第 0 层；
- `activeLayerIndex` 和 index API 仍是 deprecated compatibility API，App 不应依赖；
- 图层名称、角色、opacity、visibility 尚不是 PAPER 持久化内容；
- 其它架构文档若仍写“固定双图层”，应在后续文档一致性工作中同步更新。

## 6. 结论

SDK 任意层数、稳定身份、受控生命周期、工具解耦、真实 LayerStrip 接入及单层/三层回归均已完成。默认双层不再构成 App 工具或 UI 的绑定，也不再限制 PAPER 文档的实际图层数量。
