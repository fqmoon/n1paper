[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Handoff：禁用图层的 App 层策略改造

## 状态

未开工。本文件是实施方案交付物，不含代码改动。

范围：App 层策略。SDK 不改（不新增校验、不改语义）。

## 背景与已核实的现状

- 图层的 `enabled` 只影响合成。SDK 的 `LayerManager.setEnabled()` 只改标志位，不动 `activeId`；`N1Paper` 侧的禁用只做失效、重绘与 `contentchange` 事件。
- `PaperLayers.activate()` 不检查 `enabled`，因此禁用图层可以是当前激活图层，且绘制输入会继续写入它（视觉上不可见）。
- PAPER 文件把每层的 `enabled` 与一个 `activeLayerId` 分别保存，两者独立，格式层不约束“至少一个启用图层”。旧文件或外部产出可以整篇禁用。
- App 中有两条修改 `enabled` 的入口，都通过 `packages/app/src/toolbar/use-layer-actions.ts`：
  - 图层侧栏 section 头部的眼睛按钮（`layer-sidebar.tsx`）；
  - 图层 Rail 弹出菜单里的 Disable Layer / Enable Layer（`layer-popover.tsx`，由 `layer-menu.tsx` 驱动）。
- 侧栏的参数面板（`LayerSection` 里的 `ShaderParamsPanel`）直接绑定该图层自己的材质，与激活状态无关。禁用图层仍可展开、改参数、进模板库、进 Shader Editor、移动、复制、删除。`layer-dock.test.tsx` 中「Header 的 Chevron、激活和 Eye 相互独立…」用例明确锁定了“禁用后可展开并写入参数”这一行为。
- Rail 中点击禁用图层会激活它并打开面板；`layer-rail.test.tsx` 的「active and disabled visual state is preserved」用例锁定了这一行为。
- 侧栏折叠状态是 `LayerDock` 内的局部状态 `collapsedLayerIds`（按图层 id 记录），不持久化。ADR `sidebar-responsive-state.md` 只约束侧栏面板本身的开关状态。
- 项目没有 toast 组件。现有反馈面为 `InlineFeedback`（就地）、`Notice` + `NoticeRegion`（区域级、手动关闭）、`Status`（短生命周期、`visible`/`fading`、卡片外观即浮层）、`BlockingFeedback`（全屏）。
- 图层操作不进入 undo/redo 时间线（该时间线只覆盖笔画的创建与擦除），因此“先激活再禁用”的两步 SDK 调用不需要合并为单一历史项。

## 已对齐的决策

- **D1 自动激活方向（A）**：优先接替被禁用层原位置的那一层，即 `items` 中索引更大的方向（列表上方）；若它也被禁用则继续向上找，向上找不到再向下找最近的启用图层。这与 SDK 删除图层时的继任规则一致（删除后由同索引的图层接替）。
- **D2 至少一个启用图层**：作为 App 层不变量，同时在禁用与删除两条路径上拦截。删除原本只拦“只剩一层”，现在还要拦“目标层是唯一启用层”。
- **D3 导入/外部数据**：不重写导入的 `enabled` 标志。整篇禁用的文稿原样呈现，禁用层只读不可激活，用户启用任意一层即恢复正常；不修改文件数据。

## 目标行为规格

### I1 不变量

> 由 App 可编辑路径产生的文稿状态，任何时刻至少有一个图层处于启用状态；且当前激活图层处于启用状态。

I1 由用户动作路径维持，不是对任意来源数据（导入、替换）的断言。D3 明确允许导入后暂时不满足。

### B1 禁用（决策点）

唯一判定点在动作层（`use-layer-actions.ts` 的 `toggleEnabled`），两个 UI 入口复用：

1. 目标是当前唯一启用图层 → 拒绝。不调用任何 SDK 变更，不调用 `onBeforeLayerMutation`，返回失败并产生一条 toast：`至少需要保留一个启用图层`。
2. 目标不是激活图层 → 直接 `setEnabled(false)`。
3. 目标是激活图层 → 先按 D1 选中继者并 `activate`，再 `setEnabled(false)`。顺序固定为先激活后禁用，避免出现“激活图层已禁用”的瞬时状态。

继任者选择（守卫已保证至少存在一个启用层）：

1. 从目标索引 +1 起向上（索引递增）找第一个 `enabled` 的图层；
2. 向上找不到，则从目标索引 -1 起向下（索引递减）找第一个 `enabled` 的图层。

两步 SDK 调用都在同一次动作作用域内完成，沿用现有的 `isCurrent` / 目标失效重检验逻辑。

### B2 折叠与展开

- 禁用图层强制折叠，不新增长期状态变量：section 的折叠推导为“用户折叠记录 或 图层已禁用”。用户的折叠记录保持原值，重新启用后恢复原展开/折叠状态。
- 折叠图层的展开按钮不可用；Rail 的“展开全部”同样跳过禁用图层（由 B2 第一条自然满足）。
- 禁用触发激活图层切换时，继任者按现有 `revealLayerSection` 逻辑滚动可见，这是期望行为。

### B3 禁用图层不可操作

- 侧栏不再渲染参数面板，因此模板库、编辑 Shader，以及面板内的上移、下移、复制、删除一并不可达。
- 激活按钮置为不可用，标题与 `aria-label` 保持“已禁用”表述。
- Rail 中禁用图层的按钮不激活、不打开面板，只保留“已禁用”的视觉与无障碍表述。
- 唯一可用动作是“启用”。推论：要删除一个禁用图层，必须先启用它。

### B4 启用

保持现状。侧栏与 Rail 菜单都可执行；不禁用、不改变激活图层、不改变用户的折叠记录。

### B5 删除守卫

- 现有规则保留：只剩一个图层时不可删。
- 新增规则：目标是“唯一启用图层”时不可删，即使还有其他禁用图层存在。否则 D2 会被删除路径绕过。
- 判定必须单点：在动作层暴露一个可删查询（供侧栏 `canDelete` 与 `LayerMenu` 的 `canDelete` 共用），不要让两个 UI 各自实现不变量。
- 反馈沿用现有的“按钮不可用”约定（侧栏删除按钮 `disabled`、菜单删除项不可用），不弹 toast。理由：删除的不可用语义已经存在，“禁用被拒绝”才是需要额外解释的动作。若希望两条路径反馈一致，可改为可点击 + toast，需另行确认。

### B6 激活守卫

动作层的 `activate` 拒绝禁用图层并返回失败；UI 侧同时置为不可用，形成双保险（防止拖拽、脚本点击等绕过）。

### B7 导入与外部数据

- 不重写 `enabled`，不因导入而改变文件内容。
- 全禁用文稿可以呈现；此时 A 侧栏所有 section 均折叠、所有激活与面板操作不可用，用户启用任意一层后按 B4 恢复。
- 由此暴露的不一致见开放问题 O1。

## 影响面清单

| 文件 | 需要的变更 |
| --- | --- |
| `packages/app/src/toolbar/use-layer-actions.ts` | 禁用守卫、继任者选择、先激活后禁用、`activate` 拒绝禁用层、删除守卫与共用可删查询、拒绝消息通道（toast） |
| `packages/app/src/paper-editor/layer-sidebar.tsx` | 折叠推导加入禁用条件、展开与激活按钮不可用、禁用层不渲染参数面板、toast 渲染点 |
| `packages/app/src/paper-editor/layer-dock.tsx` | 若 toast 由 Dock 统一渲染则在此接入；“展开全部”无需改动（由折叠推导覆盖） |
| `packages/app/src/toolbar/layer-menu.tsx` | 使用共用可删查询；禁用被拒绝时的 toast 渲染点 |
| `packages/app/src/toolbar/layer-rail.tsx` | 禁用图层不激活、不打开面板，补充无障碍状态 |
| `packages/app/src/style.css` | 仅在禁用态视觉或 toast 定位需要时调整 |

### 需要更新的既有测试

| 位置 | 现状断言 | 目标 |
| --- | --- | --- |
| `packages/app/src/paper-editor/layer-dock.test.tsx`「Header 的 Chevron、激活和 Eye 相互独立…」 | 禁用后可展开、可改参数、可复制、可删除，且可激活 | 改为禁用后无法展开、无法激活、无参数面板；启用后恢复 |
| `packages/app/src/paper-editor/layer-dock.test.tsx`「禁用的非激活 Layer 可以直接移动与确认删除，不自动激活」 | 禁用层可直接移动与删除 | 改为需先启用；删除唯一启用层被拒绝 |
| `packages/app/src/paper-editor/layer-dock.test.tsx`「操作前收尾若移除目标，后续动作不访问失效 Layer」「Rail 的菜单错误交给顶部回调…」 | 依赖现有失败分支 | 复核守卫不会提前短路这些用例（尤其拒绝时不得触发 `onBeforeLayerMutation`） |
| `packages/app/src/toolbar/layer-rail.test.tsx`「active and disabled visual state is preserved」 | 点击禁用层会激活并打开面板 | 改为点击禁用层不激活、不打开面板，视觉状态保留 |

## 反馈（toast）方案建议

- 不引入新的全局 toast 体系，复用 `Status`（短生命周期、卡片外观、`visible`/`fading` 两个阶段）作为浮层提示；由动作层维护单条瞬时消息，重复触发时复用同一条消息并重置计时。
- 渲染点在产生该动作的浮层容器内（侧栏与 Rail 菜单各自一处），跟随触发点，不与画布顶部 `NoticeRegion` 的持久警告混用。
- 无障碍：`role="status"`、`aria-live="polite"`，不抢占焦点。
- 文案：`至少需要保留一个启用图层`。

## 开放问题

**O1（需要决定）：导入后激活图层恰好是被禁用的那一层时怎么办。**

现状是绘制输入会写入这个不可见的图层，Rail 的参数面板也可以改它的参数，与 B3“禁用层不可操作”直接冲突。

- 方案 A（建议）：在打开文稿/导入的边界做归一化——若激活图层被禁用，则按 D1 的继任顺序把激活移到最近的启用层。只改运行时激活状态，不改写任何 `enabled` 标志；下次保存会自然持久化新的 `activeLayerId`。这与 SDK 导入边界已有的 `activeLayerId` 回退规则同构。
- 方案 B：保持现状，接受“禁用层仍可能是绘制目标”这一不一致。

**O2（可选推翻）：删除守卫生效时的反馈形态。** 本方案选择沿用“按钮不可用”，而禁用被拒绝用 toast（B5）。若希望统一为 toast，需要改动现有删除按钮的不可用约定与相关测试。

## 验收清单

1. 禁用非激活图层：只改变该层 `enabled`，激活图层不变。
2. 禁用激活图层：激活移到 D1 规则选出的图层，且被禁用图层立刻折叠、不可展开。
3. 禁用后该层无参数面板，模板库与 Shader Editor 不可达，上移/下移/复制/删除不可达；Rail 中点击它不激活。
4. 唯一启用图层不可被禁用：SDK 无任何变更，出现一次 toast。
5. 删除唯一启用图层被拒绝：图层数量与激活状态均不变。
6. 重新启用被禁用的图层：参数面板恢复，折叠状态回到用户此前的记录，不自动激活。
7. 向上方向全禁用时，继任者正确回退到向下的最近启用层。
8. 导入整篇禁用图层的文稿：原样呈现，所有图层不可激活、不可展开，用户启用任意一层后恢复；文件内容未被改写。
9. 全禁用状态下（如经导入），禁用守卫与删除守卫都不会造成新的非法状态或异常。

## 非目标

- 不修改 SDK：不禁用“所有图层都禁用”的合法性，不改 `activeId` 语义，不新增 SDK 侧校验。
- 不修改 PAPER 文件格式，不新增持久化字段。
- 不重构图层排序、复制、添加流程。
- 不把图层操作纳入 undo/redo 时间线。
- 不引入新的全局 toast 体系，不改变 `Notice` / `NoticeRegion` 的现有语义。

## 实施注意

- 运行测试前先读 `.agents/rules/testing.md`；常规测试在仓库根目录执行 `npm test`。
- 本仓库无 lint/typecheck 脚本；App 包可用 `tsc --noEmit` 自查。
- 所有代码改动留在工作区，不暂存、不提交。
