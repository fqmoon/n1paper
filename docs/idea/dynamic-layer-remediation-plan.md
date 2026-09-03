[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 动态图层遗留问题处理计划

## 目标

完成动态图层改造后的文档、公开 API 与实现收尾：文档准确描述任意非空图层集合；SDK 以稳定 Layer ID 为唯一图层业务身份；清除未发布 SDK 中全部 deprecated API。

## 范围与原则

- 保持当前 App 使用 `paper.layers` facade 和 Layer ID 的方式，不引入 App 侧兼容调用。
- SDK 尚未发布且没有外部使用者；App 已使用 `layers` facade 和 Layer ID，因此无需保留或经历 deprecated API 的迁移窗口。
- 第一阶段修正文档，并直接清除全部 deprecated API 及其内部兼容路径。
- 第二阶段清理其余死代码，并将导入后的视图变更判断改为按稳定 ID 比较。
- 图层数组的顺序仍是显示、合成和插入位置的顺序；不得将业务身份或跨状态匹配建立在数组下标上。
- `sortAt ?? createdAt` 是既有数据迁移兼容逻辑，不纳入本计划的修改范围。

## 第一阶段：文档与 deprecated API 清除

### 1. 更新架构文档

修改以下 ADR，使其描述与当前实现一致：

- `docs/adr/sdk-app-boundary.md`
  - 将“SDK 管理固定双图层”改为“SDK 管理任意非空图层集合”。
  - 明确 SDK 负责图层稳定 ID、顺序、活动层与生命周期；App 通过受控的图层 facade 按 ID 操作图层。
  - 保留导入候选图层全部成功后原子替换当前文稿的约束。
- `docs/adr/paper-file-format.md`
  - 删除“App 只接受恰好两个图层”的运行时限制。
  - 改为要求 PAPER 至少包含一个图层，并允许任意数量图层；`layers` 数组顺序仍定义显示和合成顺序。
  - 核对背景、决定、示例及校验描述，确保没有“固定双图层”“恰好两个图层”或等价表述残留。

### 2. 直接清除 deprecated API

修改 `packages/sdk/src/n1paper.ts`：

- 删除 `activeLayerIndex` getter，以及 `addLayer`、`removeLayer`、`moveLayer`、`setActiveLayerId` 和 `setActiveLayer` 五个已标记 `@deprecated` 的公开方法。
- 保留唯一的公开图层操作入口 `layers` facade；内部调用和测试分别使用 `layers.add()`、`layers.remove()`、`layers.move()`、`layers.setActive(id)` 与 `activeLayerId`。
- 删除仅被 `setActiveLayer(index)` 使用的 index 运行时状态更新路径，确保所有正常路径都按 Layer ID 更新活动层。

修改 `packages/sdk/src/layer-manager.ts`：

- 删除 `setActiveIndex`，因为其唯一调用者随公开 deprecated API 一并删除。
- 保留内部需要的按顺序访问，但不得暴露或建立按 index 设置活动层的接口。

更新 SDK 测试：

- 删除针对已移除 API 的测试，改为断言 `layers` facade 和 `activeLayerId` 的等价行为。
- 在类型检查或 API surface 测试中确认上述成员不再从 `N1Paper` 的声明中导出。

### 3. 第一阶段验收

- 两份 ADR 不再包含将图层数量限制为两个的陈述。
- `N1Paper`、`LayerManager` 与 SDK 类型声明中不再导出 deprecated API 或按 index 设置活动层的接口。
- App 和 SDK 源码没有对 `activeLayerIndex`、`setActiveLayer(index)` 或 `setActiveIndex(index)` 的调用。
- 运行 `npm run typecheck --workspace=n1paper`；随后运行 `npm run test --workspace=n1paper`。

## 第二阶段：其余实现收尾

### 1. 用 Layer ID 判断导入后的视图变化

修改 `packages/sdk/src/n1paper.ts` 的 `importPaperFile()`：

- 在替换 manager 前，从旧图层构造以 Layer ID 为键的查找结构。
- 对每个导入候选图层按其 ID 查找旧图层，并比较对应的 `viewer`；仅当 ID 不存在或对应 viewer 不相等时认定 `viewChanged`。
- 不用候选数组与旧数组的同一下标配对，避免仅重排图层时把不同图层错误比较，进而漏发或误发 `viewchange`。
- 维持当前事务性：候选构造失败不替换当前 manager，且候选资源仍被正确释放。

补充 `packages/sdk/src/n1paper.test.mjs`：

- 导入相同 Layer ID、相同视图但顺序重排的文稿时，不触发 `viewchange`。
- 导入发生顺序重排且某个相同 ID 图层视图改变的文稿时，触发一次 `viewchange`。
- 导入新增 ID 的图层时，触发 `viewchange`。
- 既有 `contentchange: load`、活动 Layer ID 保留与 runtime opacity 更新断言继续成立。

### 2. 移除无使用者的类型别名

修改 `packages/sdk/src/runtime-types.ts`：

- 删除已废弃且全仓库无使用者的 `WasmExports` 类型别名。
- 保留实际使用的 `N1PaperRuntimeExports`，不改变其导出形状或运行时行为。

### 3. 审计 index 风格匹配

在修改完成后，对 SDK 和 App 的图层相关逻辑再次搜索：

- 将跨版本、导入前后、选择、删除、重排和事件判断中的图层匹配统一为 Layer ID。
- 保留纯显示序号、遍历计数、插入位置以及按顺序合成所需的 index；这些不是身份访问。
- 不保留公开 index API；发现时改为 ID API，并移除相应兼容实现和测试。

### 4. 第二阶段验收

- 图层重排不再影响同一 Layer 的导入前后视图比较结果。
- 导入事件语义由测试覆盖，且不改变 load 导致的 `contentchange` 行为。
- `N1Paper`、`LayerManager` 与 SDK 类型声明中不再导出 deprecated API 或按 index 设置活动层的接口。
- `WasmExports` 没有任何残留导入或导出。
- 运行 `npm run typecheck --workspace=n1paper` 和 `npm run test --workspace=n1paper`。
- 手动验证 App：载入、创建和切换含 1 层及 3 层的文稿后，autosave 不因纯图层重排产生意外写入；真实视图变化仍能进入既有事件处理路径。

## 交付顺序

1. 完成第一阶段并通过 SDK 类型检查和测试，再提交评审。
2. 以第一阶段代码为基线完成第二阶段实现和新增回归测试。
3. 执行 SDK 全量测试及 App 手动回归，记录任何 autosave 事件语义差异。
