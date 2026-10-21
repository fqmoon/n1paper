[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Implementation Plan：Shader 本层笔画元数据与 App 输入策略

## Goal

允许 Shader 作者声明当前效果是否使用本层笔画。SDK 解析并公开这项元数据，保留原有绘制、激活和调度行为；App 据此控制图层入口、自动选层、笔画输入和提示。图层显示序号统一从 0 开始，新建 Paper 的笔画层显示为图层 1。

业务实现与自动化验证已完成，待人工触摸与视觉验收。

## Progress

- Current: awaiting-human；主体实现与既有完整验证已完成。Rail 空状态已按本轮反馈改为警告色 CircleAlert，悬停和点击均可打开公共 Popover；本轮针对性自动化验证通过，详见 Validation。
- Next: 在移动设备人工确认双指转换、200 ms 提示窗口、CircleAlert 警告色与气泡、Sidebar/Rail 激活反馈；依据反馈调整局部交互或完成验收。
- Semantic regression: 已通过独立盲重建核对 SDK/App 职责、合法激活状态、输入拦截与视图操作边界，未发现重要语义漂移。

## Relevant Intent / Gate / Constraints

1. 标识只表示“当前 Shader 效果是否使用本层笔画”。处理前面图层的图像、读取 Pointer、持续动画等能力与此独立。
2. 元数据属于 Shader 源码，不是独立的 Layer 设置，也不是用户可调的 Shader 参数。不根据函数调用静态推断、不生成参数控件或 WGSL 读取函数。
3. SDK 不依据此标识拒绝笔画、修改已有笔画、改变激活合法性、过滤图层或改变渲染调度。调用 SDK 仍能激活并向该层写入笔画。
4. App 的 layer rail 隐藏不使用本层笔画的层；sidebar 保留全部层，但这些层没有主动激活入口及激活反馈，仍可展开、编辑 Shader、调整参数、排序、复制、清空、删除和启用/禁用。
5. Paper 中没有任何使用本层笔画的层时，rail 显示占位 ICON。允许这样的 Paper 存在，不自动创建笔画层。
6. 图层增删等操作确实需要自动选择图层时，优先选择使用本层笔画的层，找不到再回落。不使用本层笔画的层处于激活状态是合法状态，不进行全局纠正。
7. App 在不使用本层笔画的激活层上阻止书写输入并提示；本次最终需求覆盖此前“只提示、保留写入”的讨论。现有 disabled（enabled=false、未参与合成的图层）的笔画拦截也补充提示，与 Shader 标识导致的拦截共用手势判定和反馈机制，但区分原因。橡皮擦同样属于被阻止的笔画输入，避免修改不可见内容。
8. 视图操作仍可用。移动设备常见的“先单指接触，随后加入第二指”必须顺利转成双指平移/缩放；提示不能在第一指落下时立即出现。
9. 图层显示序号为完整图层集合中的零基索引。隐藏层不参与 rail 显示，但不导致剩余图层重新编号。新建 Paper 默认激活索引 1。
10. 所有代码改动只留在 Git Working Tree，不暂存、不提交；不安装依赖，不修改环境、锁文件或测试基础设施。遵守源文件 SPDX 头、UI 组件和测试规则。

## Current State

### SDK

- `packages/sdk/src/shader-abi.ts` 的 `scanShaderParameters()` 解析单个 `/* @n1paper params` 块，提供内建动画配置、自定义参数定义及诊断；当前 Shader API v14，兼容 v13。
- `packages/sdk/src/brush-material.ts` 是每层 Shader 源码与应用状态的所有者。公开自定义参数及诊断，但内建配置仅通过内部读取接口提供。
- `packages/sdk/src/layer.ts` 在编译、导入时准备候选，再提交源码与材质状态。可恢复编译失败保留源码，同时使用默认 Pipeline、默认动画配置和默认渲染参数；公开自定义参数为空。
- `PaperLayer.getBrushMaterial()` 已提供从 Layer 访问材质的路径，无需再给 Layer 复制一份标识。
- `packages/sdk/src/paper-layers.ts` 保证就绪 Paper 始终有激活层。`layer-manager.ts` 删除激活层时默认选删除后同索引的层，越界选前一层；不检查 Shader 或 enabled。
- `N1Paper.layers.add()` 只添加，App 再主动激活；`duplicate()` 在 SDK 内复制并激活副本。导入恢复文件的激活层，缺省时沿既有 SDK 回落路径处理。
- PAPER/LAYER 和模板已保存 Shader 源码；元数据可以从源码恢复，不需要独立持久化字段。

### App

- `toolbar/use-layer-actions.ts` 共享 Rail/Sidebar 的动作、异步复制保护和订阅。其快照只比较图层对象、active、enabled 和 viewLinked；材质变更事件本身不足以保证 rail 重渲染。
- `toolbar/layer-rail.tsx` 渲染全部图层，显示 `index + 1`，键盘导航也使用完整数组；当前 radio 的 Tab 入口依赖激活层可见。
- `paper-editor/layer-sidebar.tsx` 的材质快照独立绑定各层，激活轨道是 `LayerActivationRail`；展开、参数修改和 Shader 编辑无需激活。Section 外层和滚动揭示逻辑也消费 active 状态。
- `paper-editor/current-paper-editor.tsx` 的 Shader fallback / 版本提示也使用 `index + 1`，需一并调整。
- `paper-background.ts` 已创建纸张、默认笔画、HUD 三层，且 `activeLayerIndex: 1`。纸张和 HUD 的源码位于 `packages/app/src/shaders/`；系统模板引用这些相同源码。
- `input/interaction-machine.ts` 当前仅按 active.enabled 阻止笔画，尚无相应提示。`blocked-draw` 已能转成双指拖动；视图权限独立按 `viewLinked || active.enabled` 判断，所以 disabled 层在 Link 开启时仍可平移/缩放，Unlink 时仍受既有权限限制。
- `input/canvas-input.ts` 持有 Pointer 捕获和输入机器，并独立发布 Shader Pointer 快照。`endActiveStroke()` 会清除接触点，但机器当前仅在 drawing 状态收尾；新增 blocked 提示后必须同时处理被阻止手势和计时器。
- `PaperCanvas` 随输入绑定销毁 `CanvasInput`，`DrawingSurface` 则跨文稿切换保持挂载。相同 N1Paper 对象也可能加载另一文稿，不能只依赖 React 的 paper 对象变化清理反馈。
- 公共 `Notice` / `NoticeRegion` 支持区域提示；其显示、撤销和超时应由业务持有，不引入全局通知系统。

## Impact / Change Map

| 传播路径 | 修改与边界 |
| --- | --- |
| Shader 声明 → 扫描结果 → 已提交 Material → public API | 增加只读源码元数据；与编译 fallback 的有效动画配置区分 |
| Material 变更 → contentchange → App 快照 → rail/sidebar | 快照纳入标识变化，保证编辑 Shader 后立即更新入口和反馈 |
| 图层动作 → SDK 原操作 → App 自动选择 | SDK 激活规则保留；App 在必要的自动选层路径补充优先级 |
| Pointer → CanvasInput → InteractionMachine → SDK 笔画入口 | App 在调用 SDK 笔画入口前阻止输入，保持双指视图转换与 Pointer 发布 |
| 输入判定 → React 业务回调 → NoticeRegion | 增加短暂手势识别计时和单条提示生命周期，随手势/目标/文稿失效清理 |
| UI 完整图层索引 → 编号及诊断 | 零基显示；稳定 Layer id、顺序和文件格式不变 |

影响级别：**Cross-module**。新增公共元数据 contract 和 App 瞬时反馈生命周期，但沿现有 SDK / App、材质提交、输入机器和反馈组件边界传递；不改变笔画存储所有权、GPU ABI 布局或持久化结构。

## Technical Direction

### 1. 声明与读取

采用声明：

```wgsl
/* @n1paper params
n1_layer_accept_strokes bool false
*/
```

- 缺省为 `true`，普通笔画 Shader 可省略；内置纸张和 HUD 显式声明 `false`。
- 只接受 `bool true` / `bool false`，沿用现有重复声明、非法类型、未知属性和行号诊断规则。不接受 `control/min/max`，不占用自定义参数名额或 Uniform 槽位。
- 在扫描结果中增加独立、不可变的 metadata，至少包含 `acceptStrokes: boolean`；不要把此标识放入影响动画调度的有效参数集合。声明、public API 字段、App contract、读取条件、拦截原因及测试统一使用 accept strokes 命名。
- `BrushMaterial` 增加 `getShaderMetadata()` 返回已提交源码对应的只读元数据，App 通过 `layer.getBrushMaterial().getShaderMetadata().acceptStrokes` 读取；公开的元数据类型、扫描结果与 App 最小 contract 使用相同字段。局部类型名可在实施时按现有风格确定。
- 元数据随源码原子提交：异步准备期间保持旧值；资源准备等不可恢复失败不更新；重复应用相同源码不产生新的状态变化。
- **fallback 约定**：读取的是已应用源码的声明，不是兜底 Pipeline 的推断。声明扫描成功时，即使 WGSL 编译失败使用默认 Pipeline，仍保留声明值。声明块本身存在诊断、无法可靠作为完整声明集使用时，metadata 采用默认 `acceptStrokes: true`，并沿用编译诊断。不要从默认动画配置覆盖源码元数据。
- 不为 App 在高频 Pointer 处理中重复扫描源码；派生值在 Material 提交时保存，Getter 只读。

### 2. 版本与兼容

- 新声明纳入 Shader API v15；更新相应版本常量、Pipeline key 版本预期和用户指南标题。
- 此次增加声明不破坏 v13/v14 的现有函数、参数或数据布局，继续兼容 **v13、v14、v15**，不能机械把“兼容前一版本”改为只接受 v14 而丢失 v13。调整兼容判断和相关注释、测试，仍拒绝未来版本与原先不兼容的旧版本。
- Material 仍为 v4，PAPER/LAYER/PNTS/STRK 格式不变。Shader 源码是唯一持久化来源，模板记录也不新增独立标识。
- 不迁移既有用户模板或文稿中的旧纸张/HUD 源码。它们缺省为 true；应用更新后的内置模板或编辑源码后才获得 false 声明。

### 3. App 显示与自动选择

- 在 `LayerBrushMaterial` 和输入所需的最小 contract 中接入 Getter；不维护另一份可写 Layer 标识。
- 在现有稳定快照中比较标识，并确保材质、参数定义均无可见变化时，单独修改元数据也能触发视图更新。
- Rail 先建立包含原始零基序号的行，再过滤 acceptStrokes。方向键、Home/End 和焦点定位使用可见行；展示序号始终来自完整集合。
- 如果当前激活层被隐藏，但 rail 仍有笔画层，允许所有可见层暂时均未选中，并让首个可见层成为 Tab 入口；获得焦点本身不隐式激活。用户通过点击/键盘选择后再激活。
- 没有笔画层时，以 lucide 静态占位图标呈现“无笔画图层”，提供可访问文本；不伪装成图层、不提供激活行为。保留 Link/Unlink、添加图层和打开 sidebar 的入口。
- Sidebar 不使用笔画的层不渲染 `LayerActivationRail`，其卡片在原轨道位置保留统一对齐；不把真实 active 暴露为该层的选中高亮或激活揭示反馈。删除确认等业务逻辑仍可知道它确实是 SDK 激活层。
- UI 动作层的主动 `activate` 拒绝 false 目标，防止旧控件事件绕过隐藏；自动回落直接使用合法的 SDK activate 路径，不把 false 目标视为操作错误。
- 启用/禁用语义与这个标识独立。本轮不实施 `docs/handoff/disabled-layer-policy.md` 中尚未落地的其他策略，也不添加“至少一个笔画层”的约束。

自动选择规则：

| 场景 | 规则 |
| --- | --- |
| 新建 Paper | 保留现有索引 1 的默认笔画层；显示为图层 1 |
| 添加普通层 | 默认 Shader 使用笔画，保留当前添加并激活行为 |
| 删除非激活层 | 保持当前激活层，即使它不使用笔画 |
| 删除激活层 | 从删除位置向后找 acceptStrokes=true；向后没有则向前找最近的 true；全部没有时保留 SDK 原回落结果 |
| 复制使用笔画的层 | 保留 SDK 激活副本的行为 |
| 复制不使用笔画的层 | SDK 仍照常复制并激活；App 优先恢复复制前仍有效且 acceptStrokes=true 的激活层，否则从副本位置向后、再向前寻找 true；找不到时保留副本激活 |
| 排序、清空、修改参数、切换 enabled | 这些操作本身不需要选新层，不额外切层 |
| 替换 Shader 导致 true/false 改变 | 更新 UI 和后续输入策略，不仅因标识变化强制切层 |
| 打开/导入/恢复文稿 | 保留 SDK 恢复结果，允许恢复的激活层为 false；不增加导入归一化或文件解析路径 |

自动选择在共享动作层完成，沿用当前目标有效性、异步复制令牌和操作前收尾保护；不能把普通主动激活守卫复用到允许 false 回落的内部路径。无需为 SDK 的中间激活事件增加事务机制；确保同次 App 操作最终状态正确。

### 4. 阻止输入与延后提示

- **复用现有 `blocked-draw` 状态及其转入双指拖动的路径**，不为 Shader 非笔画层另建输入状态机。允许笔画的条件扩展为当前层已启用且 metadata.acceptStrokes=true。
- App 输入机器从第一笔采样起拦截被阻止手势，不调用 `beginStroke` / `addStrokePoint` / `endStroke`，也不写入或擦除内容、推进历史或清空 redo 分支；draw 和 erase 共用守卫。
- 区分 `layer-disabled` 与 `shader-does-not-accept-strokes` 两种阻止原因，两者均使用本次延迟提示机制。两项条件同时不满足时优先提示图层已禁用，避免将禁用误报为 Shader 能力问题；一次手势只显示一条原因提示。
- 不把 metadata 条件加入 `_canChangeView()`。保持当前 enabled / viewLinked 对视图操作的既有限制：启用的非笔画层在 Link/Unlink 下均可操作视图；disabled 层仅在 Link 开启时可操作视图，本次只增加书写提示，不放开 Unlink 下的视图权限。
- 在 `InteractionMachine` 内拥有手势识别计时器和本次被阻止手势状态，初始识别窗口取 **200 ms**。这是实施初值，可在人工触摸验收后微调，不新增设置项。
- 进入因 disabled 或 metadata 阻止的单指手势时，均启动同一个识别窗口，第一指落下不立即提示；正常笔画层不因此增加输入延迟。
- 窗口内升级双指：取消计时，清除本手势提示，立即进入现有双指拖动路径。双指变回单指时沿用 dragging-one，不重新判定书写或重启提示。
- 到期仍为同一目标上的被阻止单指手势：发出一次提示，不随 move 或合并采样重复发送。
- 正常单指在窗口内抬起：在手势结束、已确认未转成双指后提示一次；pointercancel、失焦或被操作强制收尾不提示。
- 第二指晚于识别窗口到来：仍立即进入双指手势，并撤销本手势已显示的提示。
- 计时与反馈绑定原始 Layer / Material / metadata 身份、enabled 状态、阻止原因和手势；在显示前重检目标归属和最新策略。启用状态或阻止原因变化时清除旧提示，不把旧原因带入后续手势。避免同一 N1Paper 加载另一文稿后收到旧提示。
- `reset()`、`destroy()`、失去 Pointer 捕获、`endActiveStroke()`、切层/删除/材质替换、文稿切换或加载开始均撤销未决提示和相关计时器。特别修正 blocked 状态下强制收尾仍需归零的路径；不能只清空 CanvasInput 接触点而保留机器的 blocked 状态。
- `CanvasInput` 保持 PointerTracker 和 Shader Pointer 快照发布，无论笔画是否被阻止；不在 canvas pointerdown 顶层一概停止传播来实现这条规则。
- 如需监听 contentchange/viewchange 清理旧目标，由 CanvasInput 随实例管理订阅；只在目标/策略改变时失效，不因任意内容事件强行切换当前状态。

### 5. 提示呈现

- 从输入机器通过回调，经 `CanvasInput → PaperCanvas → DrawingSurface → PaperDrawingRegion` 传给 `CurrentPaperEditor`，在现有画布 `NoticeRegion` 中复用 `Notice tone="info"`。
- 根据阻止原因选择文案：disabled 层为 `当前图层已禁用，请启用图层或切换到其他可绘制图层后书写。`；Shader 非笔画层为 `当前图层效果不使用本层笔画，请切换到笔画图层后书写。` 不将合法激活状态显示为 SDK 错误。
- 业务只持有一条瞬时提示，使用 `role="status"` / polite live region，不抢焦点、不打开模态框、不遮挡手势输入；约 2.5 秒自动清除并允许关闭。重复有效书写复用此消息并刷新展示时长，不堆叠。
- 输入机器负责判定何时 show / clear，React 业务负责可见消息的生命周期。两者不分别维护一套手势判断。
- 回调使用最新引用，不能因为 React 提示状态更新就销毁重建 CanvasInput；业务清除也须校验本次手势/消息身份，避免旧回调清除新消息。
- 新增提示是独立业务状态，不复用 runtimeError，不覆盖已有 Shader/设备错误或持久化提示。

## Phases

### Phase 1：SDK 声明、读取与兼容

Status: done

Result：声明、metadata 扫描与 Getter、v15/v13/v14 兼容和指南已实现；SDK 类型检查、debug 构建通过。声明/fallback/async/文件往返及直接 SDK 写入用例在最终完整测试中全部通过。

Purpose：让源码声明成为可读取、可恢复、与 SDK 行为独立的元数据。

Changes：

- 修改 `packages/sdk/src/shader-abi.ts`、`brush-material.ts`、`index.ts`；必要时同步 `layer.ts` 的类型接线、版本兼容注释与提交路径。
- 实现 `n1_layer_accept_strokes`、扫描结果 metadata、Material Getter 与原子提交语义，区分源码 metadata 和 fallback 的有效渲染配置。
- Shader API 升为 v15，保留 v13/v14 兼容。
- 更新 `packages/sdk/src/shader-api.md`，只描述声明语法、默认值、作者可观察的含义、诊断和完整可用示例；SDK Getter、App 初始化或内部 fallback 状态设计不写入该用户指南。
- 扩展现有 `shader-abi.test.mjs`、`brush-material.test.mjs` 和合适的真实 Layer/Paper 测试，覆盖声明、提交、导入与 SDK 行为未被拦截。

Gate：

- 缺省 true；false 不占自定义定义、值或 Uniform，不生成同名 WGSL 函数。
- async 准备期间旧元数据可读；提交、不可恢复拒绝、可恢复编译失败均符合前述约定。
- SDK 直接激活、书写、擦除在 false 层仍合法，原有数据与调度语义不变。
- 源码导出再导入后声明一致；旧无声明 Shader 默认 true；v13/v14 继续加载而不因本次版本调整进入 fallback。

### Phase 2：App 图层投影、编号和自动选择

Status: awaiting-human

Result：Rail 过滤/占位/焦点、Sidebar 激活投影、删除/复制优先级、内置 Shader 声明和零基编号已实现；包括操作前收尾改变声明的守卫在内，相关自动化测试、App 类型检查及生产构建全部通过。本轮按用户反馈将 Rail 空白区域改为 CircleAlert 警告按钮，使用现有 warning 背景与前景 token，复用公共 Popover 在悬停或点击时提示“没有可以绘制的图层，建议新增图层。”；新增可显示图层后按钮与气泡一起卸载，相关桌面、键盘及独立触摸验证通过。

Remaining：人工确认警告图标与气泡、窄屏布局和非笔画层隐藏激活反馈的视觉效果。

Purpose：让图层入口和自动选层正确使用元数据。

Changes：

- 在 `packages/app/src/shaders/grid-paper.wgsl`、`hud.wgsl` 的现有参数块增加 false 声明；保留默认笔画层的 true 行为与 `paper-background.ts` 中索引 1 的激活配置。
- 修改 `toolbar/contracts.ts`、`use-layer-actions.ts`、`layer-rail.tsx`，以及 `paper-editor/layer-sidebar.tsx` / `layer-dock.tsx` 的必要接线和业务样式。
- 扩展图层快照，补齐元数据单独变化的订阅；实现 Rail 过滤、静态占位、键盘焦点和 Sidebar 激活入口/反馈隐藏。
- 动作层实施主动激活守卫和删除/复制的自动选择规则，保留异步目标重检。
- Rail、Sidebar、辅助文本、删除确认、Shader fallback / 版本提示中的图层序号统一为零基；审视 `current-paper-editor.tsx` 的相关映射。源码编辑器行号等无关序号保持原语义。
- 扩展现有 `layer-rail.test.tsx`、`layer-dock.test.tsx`、`layer-sidebar-parameters.test.tsx`、`paper-background.test.ts`、`templates/system-shader-templates.test.ts`，在合适的宿主覆盖诊断编号。

Gate：

- 新 Paper 有层 0/1/2，Rail 只显示图层 1 且默认激活；Sidebar 保留三层。
- true → false → true 的 Shader 替换立即更新 UI，即使 active、Layer 对象和可调参数均未变化。
- 全 false 时显示占位 ICON，无 radio 假选中或虚构 Layer，仍可新增和管理图层。
- active=false 且存在可见层时有可用 Tab 入口，但不自动纠正 active。
- 删除/复制优先选择 true；不存在 true 时保留 SDK 合法回落；删除非激活层、排序或修改 Shader 不强制切层。
- 非笔画层仍可直接编辑自身参数、模板和 Shader，操作目标不跟随其他层的激活变化。

### Phase 3：输入守卫与手势识别

Status: awaiting-human

Result：复用 blocked-draw 完成两类守卫、200 ms 提示判定、双指撤销与目标失效清理；可控计时、Canvas 事件及真实 SDK 写入拦截/Unlink 缩放测试全部通过。

Remaining：在移动设备确认第二指加入、晚到第二指撤销提示及双指变单指的实际手感，按反馈微调识别窗口。

Purpose：阻止无反馈的笔画写入，同时保留移动设备缩放手势。

Changes：

- 修改 `input/interaction-machine.ts` 的最小输入 contract，复用现有 `blocked-draw` 与双指转换；增加阻止原因、两类拦截共用的延迟提示判定与清理。
- 修改 `input/canvas-input.ts` 的回调接线、策略失效监听和收尾，保持独立 Pointer 发布。
- 优先在 `interaction-machine.test.ts` 使用可控计时测试状态转换，在 `canvas-input.test.ts` 覆盖 Pointer 捕获、真实事件接线、实例销毁和同 runtime 替换；需要真实 SDK 数据证明时复用 `pointer-integration.test.mjs`。

Gate：

- false 层和 disabled 层的 draw / erase 均不进入 SDK 笔画生命周期，不影响已有内容、undo/redo 或提交事件。
- 两种阻止原因均覆盖延迟、短单指、cancel 和双指转换测试；两条件同时不满足时仅出现 disabled 原因提示。
- 对启用的非笔画层，以及 Link 开启的 disabled 层，200 ms 内加入第二指：无提示、无笔画写入，平移和缩放均有实际变化；Unlink 下的 disabled 层仍不操作视图，也不把双指手势误报为书写。
- 持续单指只在窗口之后提示一次；短单指抬起提示一次，cancel 不提示。
- 窗口后加入第二指仍可缩放并撤销提示；双指抬起一指不会再触发书写提示。
- reset/destroy/endActiveStroke、切层、改变 enabled / Shader 和替换文稿后无悬挂 timer、陈旧提示或卡死 blocked 状态。
- 普通笔画层仍即时绘制；disabled 的既有笔画与视图权限保持不变，仅新增提示。鼠标平移/缩放和 Shader Pointer 输入保持可用。

### Phase 4：提示接入与完整验证

Status: awaiting-human

Result：提示回调链与 NoticeRegion 接入完成；两类文案、2.5 秒清除、跨文稿失效、与错误共存及回调更新不重建输入的测试全部通过。最终完整测试 97 个文件、1783 项全部通过，退出码 0；本轮 Windows browser server 已清理。证据为 `tmp/shader-stroke-tests-final.log` 与 `.exit` 文件。

Remaining：人工触摸和视觉验收；尚未进行 iOS/Safari 真机验证。

Purpose：将输入结论呈现为明确、短暂且不干扰手势的反馈，并核对全部用户场景。

Changes：

- 在 `paper-canvas.tsx`、`drawing-surface.tsx`、`paper-drawing-region.tsx`、`current-paper-editor.tsx` 接入输入反馈，复用公共 Notice / NoticeRegion。
- 覆盖回调更新不重建输入、跨文稿同 runtime 复用、两种阻止原因的文案与切换、消息到期/关闭与晚到双指撤销。
- 按项目规则执行验证；新增公共组件能力仅在真实缺失时进行，并同步验证公共组件和已有消费者。

Gate：

- 提示不抢焦点、不阻断视图手势、不覆盖其他错误消息；同手势不反复播报。
- 完整真实 Paper 验证：新建默认层 1、应用纸张/HUD、全非笔画占位、删除继任、复制、保存再打开、恢复合法 false 激活层、两种笔画拦截及对应提示、disabled 层在 Link/Unlink 下的双指权限。
- 交付清楚记录自动化结果、尚未执行项和触摸设备限制。

## Validation

实施期验证要求如下；实际执行状态以上方 Progress 和各 Phase 的 Result 为准。

### 已执行证据

- Rail 空状态反馈补充验证：App 类型检查通过；最终 Rail 与 App WebGPU 共 32 项通过（`tmp/layer-rail-warning-desktop-final.log`），公共 Button / Popover、Settings 和 LayerDock 的 123 项相关用例通过（`tmp/layer-rail-warning-desktop.log`）。首次桌面检查发现新增测试在 Hover 气泡退出动画结束前开始键盘操作，补齐退出生命周期等待后通过；业务未增加焦点补丁。
- 独立触摸上下文（同一 Windows Playwright provider，`hasTouch: true`）的 6 项针对性用例通过，另 26 项未选中；覆盖空状态、气泡点按开关、窄屏、按压取消及新增，App WebGPU 探查通过。证据：`tmp/layer-rail-warning-touch-final.log`。此前一次 `isMobile: true` 扩展试跑为 30 通过、3 失败：旧桌面 Hover 断言要求触摸环境出现 Hover 底色，另两项 CDP 点按/按压受移动页面缩放影响；最终移除额外页面缩放后，两项触摸用例通过，桌面专属用例已在桌面环境通过。本轮未重跑全套测试，也未进行 iOS/Safari 真机验收；测试服务已清理。

以下为主体实现此前的完整验证证据：

- `npm run typecheck --workspace=n1paper`、`npm run typecheck --workspace=n1paper-app`：通过。
- `npm run build:debug --workspace=n1paper`、`npm run build --workspace=n1paper-app`：通过；构建含各自既有产物校验。
- `node tmp/testing-local.mjs --reporter=verbose`：按本机规则运行全部根测试项目，97 个文件、1783 项全部通过，退出码 0。完整日志 `tmp/shader-stroke-tests-final.log`，退出状态 `tmp/shader-stroke-tests-final.exit`。
- App 与 SDK browser session 各自的 WebGPU 强制测试均通过：Windows HeadlessChrome 155、Intel xe-2lpg 硬件 adapter，安全上下文、设备/context 配置、真实 renderer 渲染与读回正常；validationError 为 null，探针像素为 `[255, 0, 0, 255]`。
- 独立语义盲重建与原需求比对后，SDK 只提供元数据、App 控制入口与输入、合法非笔画激活状态及独立视图权限均保持一致。额外输入生命周期审查未发现阻塞缺陷；已核对 SDK 解绑事件无存活断言，销毁清理路径可用。
- `git diff --check`：通过；未暂存、未提交。


1. 运行前阅读 `.agents/rules/testing.md`，浏览器测试前检查 `tmp/testing-local.md`，按当前机器 provider 和 `docs/dev/browser-test-environment.md` 执行；需要浏览器自动化时先读取项目 `playwright-cli` skill。
2. 先用针对性既有测试验证各阶段 contract，避免为简单编号替换添加镜像测试；重点增加元数据提交/fallback、过滤后的焦点、异步复制有效性及真实手势边界断言。
3. 最终在根目录执行 `npm test`，覆盖 App browser、SDK browser 和 SDK node。不得与同项目其他测试进程并行。每个 browser session 的强制 WebGPU 探查都必须执行；失败后继续其余测试并据实汇总，不能跳过或更换基础设施规避。
4. 执行 `npm run typecheck --workspace=n1paper`，按现有 SDK 构建脚本刷新 App 实际消费的 SDK 类型与构建产物，再执行 `npm run typecheck --workspace=n1paper-app`；SDK 构建与 App 类型检查必须顺序执行。检查导出类型与源码同步，不手工编辑 dist。
5. 浏览器交互检查至少覆盖桌面键盘和独立触摸环境：Rail 过滤与 Tab/方向键、Sidebar 非激活层编辑、无笔画层占位、两种拦截原因的延迟单指提示及清除、无即时提示的双指转换，以及 disabled 层在 Link/Unlink 下的既有视图权限。桌面注入触摸事件不能声称完成 iOS/Safari 真机验收。
6. 人工触摸验收重点检查第二指加入的实际时差、识别窗口附近的提示闪现及双指变单指；识别窗口/消息停留时间为局部可调实现值，不改变 SDK 或需求语义。

## Deferred / Out of Scope

- 不根据 metadata 优化笔画上传、渲染失效、空间索引、合成或动画调度。
- 不限制 SDK 激活/写入，不增加 Layer 类型、锁定状态或第二套可写标识。
- 不删除该层已有笔画，不迁移旧用户 Shader、模板或文稿；旧源码缺省 true 是兼容行为。
- 除本次明确增加的 disabled 书写提示外，不实施历史禁用图层 handoff 中的其他策略；不扩展文稿导入激活归一化，不将合法 false 激活状态当作损坏数据。
- 不新增全局 toast / 通知队列或新的设置项，不重构 PointerTracker、手势识别或 Shader Editor 会话目标模型。
- 不更改文件格式、数据库 schema、Material 版本、依赖或测试 provider。

## Execution Notes

- 执行 Agent 必须在完成任何阶段性任务后主动调用 `progress`，将实际结果与下一步原地登记到本 Implementation Plan（`docs/progress/shader-layer-stroke-metadata.md`）；进入人工验收前登记 `awaiting-human`，人工验收结束后依据用户反馈再次调用 `progress` 更新状态。每次返回用户前，若有尚未登记的阶段性进展，必须先调用 `progress` 同步。用户也可以手动调用 `/progress`。无实质状态变化时不重复写入。不要求为进度登记中断连续执行或另开 Agent。
- 各阶段状态和 Result 仅记录实际结果；下面的 Gate 和验证矩阵在得到证据前仍是待执行要求。
- 源码、现行 AGENTS 和本次会话确认优先于历史 Plan/ADR 中已失效的实现描述。特别不要将旧禁用策略文档中的不变量混入本任务。
- 新增或编辑 `.js/.mjs/.c/.h/.wgsl/.md` 时添加/保留项目要求的 SPDX 头；TS/TSX 也沿用现有版权头风格。
- UI 实施前复读 `.agents/rules/ui-components.md` 和 `packages/app/src/components/README.md`，使用公共 Button / Feedback；公共组件若变化，验证其契约和业务消费者，不用业务 CSS 绕过通用交互反馈。
- 本次实现已获用户 `go` 授权；按阶段推进业务修改和验证，不自动暂存或提交。
