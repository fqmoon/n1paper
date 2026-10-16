[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# App 组件体系扫描与组织建议

## 1. 报告范围与阅读方式

本报告分析 -1paper App 当前的组件职责、复用关系、依赖方向、交互基础设施及样式归属，并提出组织建议。它是调查报告，不是已经批准的架构决定，也不代表已执行重构。

扫描基线为 Git `5b5d593`，日期为 2026-10-16。开始扫描时 Working Tree 无改动。范围包括：

- `packages/app/src` 下全部 32 个生产 TSX 文件，包括文件内的非导出组件。
- 影响组件 ownership 和 lifecycle 的运行时、会话、输入、保存、预览及状态呈现模块。
- 全部 14 个源目录 CSS 文件，以及 `packages/app/index.html` 中的启动界面。
- 已有布局、SDK/App 边界 ADR，以及相关 Hardening 记录。

源目录另有 40 个生产 TS 文件，共 72 个生产 TS/TSX 文件；这些数字描述文件数量，不代表独立组件数量。一个组件族可能包含多个结构子组件，一个文件也可能包含多个业务组件。测试文件作为已有约束的辅助证据，不计入生产组件清单。

本次采用静态源码调查及独立交叉扫描，没有运行 App、浏览器视觉验收、构建或测试。文中区分三类结论：源码确认的组织现状、已有记录确认的用户可见问题、需要后续场景验证的风险。不能由“重复实现”直接推断所有位置都已有行为缺陷。

术语在本报告中的含义：

| 术语 | 含义 |
| --- | --- |
| 基础交互组件 | 表达按钮、菜单、弹窗、输入等交互语义的公共组件，不执行 Paper、Layer、模板或存储操作。 |
| 业务共享组件 | 被多个功能使用、但仍理解 Shader 参数等业务含义的组件。它们不等于通用 UI。 |
| 区域组件 | 在最近公共父级协调某个业务区域的视图、状态和操作。 |
| 展示容器 | 负责视觉、排版、内容区域与滚动等展示规则，不自动拥有业务状态。 |
| Controller／Session／Service | 非视图对象，负责输入、会话、资源或持久化等行为；不因被组件使用就归入 UI 组件库。 |

以上术语只用于描述组件组织，不修改项目领域词汇表。

## 2. 主要结论

**当前 App 已有有效的业务分区，但公共 UI 的覆盖和职责收口不完整。样式分歧是结果之一，维护问题主要在于公共职责仍由各业务组件重复承担。**

下表是后续讨论的快速索引；详细证据见第 6 节，完整消费者见第 4 节。

| 发现 | 优先级 | 核心处理方向 |
| --- | --- | --- |
| F1–F3：Popover、浮层接入、普通 Dialog 结构 | P1 | 补公共交互组件和展示结构，保留各类原语语义。 |
| F4–F5：反馈体系及展示 ownership | P1 | 按局部／区域／诊断／状态／阻断职责组织，明确错误显示责任。 |
| F6–F7：共享 UI 与公共类型归属 | P1 | 纠正依赖方向，迁出视图文件承载的跨功能契约。 |
| F8–F10：基础控件覆盖、feature 内拆分、CSS ownership | P2 | 按真实变化原因和复用规则逐步收口。 |
| F11–F13：状态 presenter 清理、错误文案转换、焦点接口 | P2 | 完善生命周期和显式组件契约。 |
| F14：相似订阅与参数适配 | P3 | 有维护需求再提取机制，保留不同业务目标。 |
| F15：启动与运行期渲染故障出口 | P2 | 分离静态启动失败与启动完成后的错误边界展示。 |

具体表现为：

1. Menu、确认弹窗、按钮、文本输入、数值交互已有公共实现；Popover、普通弹窗结构、错误警告反馈和若干控件尚未形成同等完整的组件接口。
2. `components` 同时容纳无业务含义的 UI 和带 SDK／工具状态的绘图区组件；`toolbar` 又容纳跨功能共享的 Shader 参数 UI，目录含义与真实依赖不一致。
3. 浮层层级、Portal、标题、关闭入口、错误展示、动画、可用空间约束由不同层次分别处理，业务作者需要自行组合这些公共规则。
4. 当前领域数据和会话的 ownership 不能在统一组件时被抹平。活动 Layer 参数面板与固定编辑目标的参数面板，外观和控件可以共享，目标绑定语义应分别保留。
5. 优先补齐公共边界，再逐处迁移；无需引入新 UI 库、全局状态库、全局弹窗管理器或统一的巨型配置驱动组件。

建议以五个职责层次组织：应用装配与运行时、应用布局、业务功能、业务共享 UI、通用 UI。非 UI 的服务、存储和输入处理维持独立。

## 3. 当前组件与状态关系

```mermaid
flowchart TD
    Main[启动入口与 BootErrorBoundary] --> App[App 应用装配]
    App --> Runtime[useAppRuntime：SDK 与保存生命周期]
    App --> Stack[OverlayStackProvider]
    App --> Workspace[WorkspaceArea]
    App --> Editor[CurrentPaperEditor]
    App --> Settings[SettingsDialogHost]
    Workspace --> Sidebar[Sidebar 布局与响应式状态]
    Workspace --> WorkspaceHook[usePaperWorkspace：文稿操作]
    Sidebar --> PaperList[PaperListPanel]
    PaperList --> PaperItem[PaperListItem 与两类菜单]
    Editor --> Drawing[PaperDrawingRegion：工具浮层互斥]
    Drawing --> Surface[DrawingSurface：工具选择与橡皮宽度]
    Surface --> Canvas[PaperCanvas：输入与尺寸适配]
    Surface --> Toolbar[Toolbar]
    Drawing --> Layers[LayerRail]
    Toolbar --> ToolPopovers[渲染效果与橡皮擦面板]
    Layers --> LayerPopover[图层面板]
    Editor --> Shader[ShaderEditorSessionWindow]
    Editor --> Library[模板库与模板命名]
    Shader --> Params[ShaderParamsPanel]
    ToolPopovers --> Params
    Library --> Preview[TemplatePreviewController]
```

此图表示主要装配和使用关系，不把所有 props 或类型引用画成状态归属关系。

### 3.1 应保留的已有边界

| 当前边界 | 价值及组织要求 |
| --- | --- |
| `App` 与 `useAppRuntime` | App 组装区域和共享资源，运行时负责 SDK、工作区会话、保存、设备丢失等生命周期。不要把所有组件状态提升到这里。 |
| `WorkspaceArea` 与 `CurrentPaperEditor` | 前者负责 Workspace 操作，后者负责当前文稿的 Shader、模板及绘图区协调。公共 UI 提取不应重新合并两者。 |
| `PaperDrawingRegion` 的单一浮层槽位 | 图层、渲染效果和橡皮擦互斥，由最近公共父级控制；不能改成三个互不关联的内部布尔值。 |
| `DrawingSurface` 的持续挂载 | 工具选择和橡皮宽度跨 Paper 切换保留；迁目录或拆组件时需保持挂载身份。 |
| `PaperCanvas` 与 `CanvasInput` | React 负责宿主 canvas、绑定和销毁，输入控制器处理高频 PointerEvent。无需把全部输入过程搬入 React state。 |
| `ShaderEditorSession` | 草稿和编辑目标有明确的会话来源；视图读取会话，避免再复制一套草稿状态。 |
| `TemplatePreviewController` | 预览资源、播放和异步帧处理属于专门控制器；卡片组件只承担呈现和交互接入。 |
| Sidebar 的宽屏／窄屏状态 | 长期布局偏好与临时覆盖层状态语义不同，已有 ADR 明确区分，不能为减少变量而合并。 |

依据：[App](../../packages/app/src/app.tsx)、[运行时](../../packages/app/src/app-runtime.ts)、[绘图区](../../packages/app/src/paper-editor/paper-drawing-region.tsx)、[Sidebar ADR](../adr/sidebar-responsive-state.md)、[SDK/App 边界](../adr/sdk-app-boundary.md)。

## 4. 全量 React 组件清单

以下覆盖全部 32 个生产 TSX 文件；文件内部组件、结构子组件与别名在同一行列出，避免把导出数量当作业务组件数量。

### 4.1 入口、布局与区域装配：9 个文件

| 文件与组件 | 当前职责 | 建议归属与处理 |
| --- | --- | --- |
| [main.tsx](../../packages/app/src/main.tsx)：`BootErrorBoundary` | 挂载 React，捕获渲染异常并调用启动错误出口。 | 应用启动层；启动后的运行期故障出口需另外明确，见 F15。 |
| [app.tsx](../../packages/app/src/app.tsx)：`App` | 资源装配、设置值、DPR、区域接线、全局故障和忙碌展示。 | 应用装配层；优先提取展示组件，不新增全局状态中枢。 |
| [workspace-area.tsx](../../packages/app/src/paper-workspace/workspace-area.tsx)：`WorkspaceAreaImpl`／`WorkspaceArea` | 接入文稿操作 hook，组合 Sidebar 和 Paper 列表。 | Workspace 功能入口；memo 包装是现有隔离边界。 |
| [sidebar.tsx](../../packages/app/src/sidebar/sidebar.tsx)：`Sidebar` | 布局切换、显示偏好、Escape、画布点击拦截、焦点及触发按钮 Portal。 | 应用布局；不放进通用 UI，也不简单替换成模态 Dialog。 |
| [current-paper-editor.tsx](../../packages/app/src/paper-editor/current-paper-editor.tsx)：`CurrentPaperEditor` | 当前文稿视图、Shader 会话绑定、模板操作、确认流程、错误警告和保存状态接入。 | 文稿编辑功能入口；可逐步拆业务子协调器及反馈视图，保留跨功能协调。 |
| [paper-drawing-region.tsx](../../packages/app/src/paper-editor/paper-drawing-region.tsx)：`PaperDrawingRegion` | 工具浮层互斥、画布点击关闭、结束当前笔画、绘图区与图层栏装配。 | 绘图功能区域。 |
| [drawing-surface.tsx](../../packages/app/src/components/drawing-surface.tsx)：`DrawingSurface` | 维持当前工具、橡皮宽度，组合 Canvas 和 Toolbar。 | 从通用 `components` 移到绘图功能；保持持续挂载。 |
| [paper-canvas.tsx](../../packages/app/src/components/paper-canvas.tsx)：`PaperCanvas` | 创建／销毁 CanvasInput，调整渲染尺寸，暴露结束笔画能力。 | 绘图功能的 SDK／DOM 适配组件。 |
| [settings-dialog-host.tsx](../../packages/app/src/settings/settings-dialog-host.tsx)：`SettingsDialogHost` | 隔离设置弹窗的打开状态，并提供命令式打开入口。 | 设置功能入口；无需为接口风格统一而强制改成全局 store。 |

### 4.2 公共基础组件：6 个文件

| 文件与组件族 | 已统一的职责 | 缺口或保留事项 |
| --- | --- | --- |
| [Button.tsx](../../packages/app/src/components/button/Button.tsx)：`Button` | Base UI 按钮语义、variant、图标尺寸、focus、disabled 等。 | 现有使用不全面；工具切换、关闭和操作行不能只做机械替换。 |
| [Input.tsx](../../packages/app/src/components/input/Input.tsx)：`Input` | 文本输入外观和基础语义，支持 `aria-invalid`。 | 不应吞并数值交互或代码编辑的特殊输入过程。 |
| [NumericControl.tsx](../../packages/app/src/components/numeric-control/NumericControl.tsx)：`NumericControl` | 拖动、滚轮、键盘步进、文本草稿、外部变更失效与同步读回。 | 已是有效的行为复用；范围、归一化和目标有效性由调用方提供。 |
| [DropdownMenu.tsx](../../packages/app/src/components/menu/DropdownMenu.tsx)：`DropdownMenu`、`DropdownMenuTrigger`、`DropdownMenuContent`、内部 `DropdownMenuPositionedContent`、`DropdownMenuItem` | 菜单原语、Portal、定位、浮层层级、菜单项与危险项。 | 是公共组件组织较完整的范例；可补元信息区规范，保留菜单键盘语义。 |
| [Dialog.tsx](../../packages/app/src/components/dialog/Dialog.tsx)：`DialogContent` | 公共 Portal、backdrop、popup 以及成对的层级分配。 | 目前是技术容器，尚未统一普通弹窗的标题、正文、关闭入口与底部结构。 |
| [AlertDialog.tsx](../../packages/app/src/components/dialog/AlertDialog.tsx)：`AlertDialog`、Content／Header／Footer／Title／Description／Action／Cancel | 确认交互、结构样式、动作组合和与浮层层级的衔接。 | 业务条件、异步操作、确认目标和失效判断继续由业务拥有。 |

### 4.3 UI 基础设施：1 个 TSX 文件

| 文件与组件／hook | 当前职责 | 建议 |
| --- | --- | --- |
| [OverlayStack.tsx](../../packages/app/src/components/dialog/OverlayStack.tsx)：`OverlayStackProvider`、`useOverlayStackLayer` | 根据挂载顺序分配 backdrop／popup 层级，供 Dialog、Menu、颜色面板使用。 | 提升为通用 overlay 基础设施；明确它只管理层级，不等于焦点、互斥或业务会话管理器。 |

### 4.4 Workspace 列表：4 个文件

| 文件与组件 | 当前职责 | 建议 |
| --- | --- | --- |
| [paper-list-panel.tsx](../../packages/app/src/paper-list-panel/paper-list-panel.tsx)：`PaperListPanel` | 列表装配、打开的条目菜单、行内编辑目标、删除确认。 | 保留 Workspace 内的业务复合组件。 |
| [paper-list-item.tsx](../../packages/app/src/paper-list-panel/paper-list-item.tsx)：`PaperListItem` | 单条文稿展示、重命名草稿、输入焦点与校验。 | 保留局部草稿；不能和全局当前文稿数据混成同一状态。 |
| [paper-list-item-menu.tsx](../../packages/app/src/paper-list-panel/paper-list-item-menu.tsx)：`PaperListItemMenu` | 重命名、副本、置顶、导出、删除菜单。 | 继续使用公共 Menu；动作属于 Workspace。 |
| [workspace-menu.tsx](../../packages/app/src/paper-list-panel/workspace-menu.tsx)：`WorkspaceMenu` | 导入、导出、清空；文件选择和输入确认短语。 | 保留业务流程；可拆出清空确认视图，但不强制统一成普通删除确认。 |

### 4.5 绘图工具与参数：7 个文件

| 文件与组件 | 当前职责 | 建议 |
| --- | --- | --- |
| [toolbar.tsx](../../packages/app/src/toolbar/toolbar.tsx)：`Toolbar` | 历史操作、工具切换、宽度入口及两个工具 Popover 触发器。 | 绘图功能组件；交互区域用公共控件组合，工具切换行为保留。 |
| [width-control.tsx](../../packages/app/src/toolbar/width-control.tsx)：`WidthControl` | 把宽度单位、范围和拖动规则接入 NumericControl。 | 保留轻量业务适配层，不把宽度策略搬进 NumericControl。 |
| [layer-rail.tsx](../../packages/app/src/toolbar/layer-rail.tsx)：`LayerRail` | Layer 订阅、选择、增删复制移动、视图链接和删除确认。 | 绘图／图层业务；公共 Paper／Layer 能力类型迁出视图文件。 |
| [layer-popover.tsx](../../packages/app/src/toolbar/layer-popover.tsx)：`LayerPopover` | 图层操作面板，内容由 props 提供。 | 保留业务面板；壳体、标题、操作行和反馈可由公共 UI 组合。 |
| [eraser-popover.tsx](../../packages/app/src/toolbar/eraser-popover.tsx)：`EraserPopover` | 清空活动 Layer、目标确认和错误展示。 | 保留业务目标保护，使用公共 Popover 和确认结构。 |
| [layer-params-popover.tsx](../../packages/app/src/toolbar/layer-params-popover.tsx)：`LayerParamsPopover` | 读取活动 Layer 材质、写入参数、会话失效保护和模板／编辑器入口。 | 绘图功能适配；参数控件来自业务共享层。 |
| [shader-params-panel.tsx](../../packages/app/src/toolbar/shader-params-panel.tsx)：`ShaderParamsPanel`、内部 `NumericParameter`、`ColorParameter`、`ColorPositioner` | 按参数定义呈现数值、布尔、颜色，校验定义／值，组合数值和颜色编辑。 | 整体移入 Shader 参数共享模块；颜色位置器的公共浮层职责下沉。 |

### 4.6 设置、Shader Editor 与模板库：5 个文件

| 文件与组件 | 当前职责 | 建议 |
| --- | --- | --- |
| [settings-dialog.tsx](../../packages/app/src/settings/settings-dialog.tsx)：`SettingsDialog` | 设置字段、两个帮助浮层、两个范围输入、普通选择框。 | 设置视图保留；重复的说明触发器与字段结构可先在本功能内复用。 |
| [shader-editor-window.tsx](../../packages/app/src/shader-editor/shader-editor-window.tsx)：`ShaderEditorSessionWindow`、`ShaderEditorWindow` | 前者订阅会话并接入参数；后者组合代码／参数分页、应用状态、诊断、关闭策略和弹窗。 | 明确适配层与视图层；优先拆诊断和底部反馈，保留编辑器专有布局。 |
| [shader-editor-parameters.tsx](../../packages/app/src/shader-editor/shader-editor-parameters.tsx)：`ShaderEditorParameters` | 为固定会话目标读取／写入已应用材质参数，验证目标有效性。 | 保留 Editor 业务适配；复用共享参数 UI，不能改成总是读取活动 Layer。 |
| [text-editor.tsx](../../packages/app/src/shader-editor/text-editor.tsx)：`TextEditor` | 受控 textarea、行号、滚动与尺寸同步。 | 当前可留在 Shader Editor；出现第二个真实消费者后再提升为公共源码编辑控件。 |
| [template-library.tsx](../../packages/app/src/template-library/template-library.tsx)：`TemplateNameDialog`、`SaveAsTemplateDialog`、`RenameTemplateDialog`、内部 `PreviewImage`、`ShaderTemplateLibrary`、`ShaderTemplateLibraryDialog` | 命名复用、预览展示、分组卡片、菜单、应用与删除状态、弹窗和预览控制器生命周期。`TemplateLibrary` 为已有别名。 | 在 feature 内按命名、卡片、反馈和弹窗拆分；保留预览与菜单联动及受控模板集合。 |

## 5. 非 React 模块的组织位置

组件整理必须同时识别非 UI 模块，否则容易把服务迁入公共 UI，或者为了统一状态而复制数据。

| 模块组 | 当前文件 | 建议归属 |
| --- | --- | --- |
| 运行与启动 | `app-runtime.ts`、`boot.ts`、`debug-paper.ts` | 应用 runtime／bootstrap；debug 能力不进入 UI 组件接口。 |
| 保存与页面生命周期 | `autosave-scheduler.ts`、`autosave-page-lifecycle.ts` | 应用服务，保留原有序列化和页面退出处理。 |
| 工作区与当前绑定 | `paper-workspace.ts`、`current-paper-session.ts`、`use-paper-workspace.ts` | Workspace 服务与 React 适配；当前持久化绑定继续由 CurrentPaperSession 负责。 |
| Shader 会话与应用 | `shader-editor-session.ts`、`apply-shader-template.ts` | Shader 编辑功能模型和跨模板应用协调。 |
| 模板集合 | `templates/` 下 store 接口、manager、模板类型、系统模板、用户存储及 index | 应用模板服务；模板库 UI 只消费集合与动作，不再维护一套集合。 |
| 模板预览 | `preview-controller.ts`、`preview-strokes.ts`、`template-library/types.ts`、`template-library/index.ts` | 模板库的控制器、数据定义和公开入口；预览资源继续局部创建／销毁。 |
| 浏览器存储与文件 | `storage/`、`file/`、`archive/workspace-archive.ts` | 非 UI 基础设施；组件通过能力或回调接入。 |
| 输入处理 | `input/` 下 canvas-input、gesture、interaction-machine、position-hindsight-filter、position-smoothing、speed-smoothing、stroke-processing-state、stroke-radius-estimator、viewport-speed-estimator | Canvas 交互服务；按输入频率与生命周期处理，不搬进通用组件库。 |
| 设置值 | `settings/app-settings.ts` | 设置模型与持久化适配。 |
| 纸张背景 | `paper-background.ts` 及 WGSL | 绘图配置与渲染资源。 |
| 数值与编辑辅助 | `numeric-format.ts`、`invalid-input-feedback.ts`、`text-line-geometry.helpers.ts` | 跟随对应公共控件／编辑器，不创建杂项 utils 集合。 |
| 保存状态呈现 | `paper-status-panel.ts` | 当前是直接操作 DOM 的 presenter；后续可用局部 hook／组件接入公共状态反馈，保留事件生产者边界。 |

## 6. 发现的问题与影响

优先级表示组织工作的建议顺序，不等于线上故障严重度。P1 为优先确定并收口的公共边界，P2 为随后整理的复用和结构，P3 为有真实需求再做的提升。

### F1. Popover 缺少应用级公共组件，业务直接承担浮层基础职责〔P1〕

**证据**：`layer-popover.tsx`、`eraser-popover.tsx`、`layer-params-popover.tsx`、`shader-params-panel.tsx` 与 `settings-dialog.tsx` 共声明 6 处 Popover Popup；Toolbar、LayerRail 还直接使用其触发器和动作类型。公共组件目录没有 Popover 封装。

当前按用途有操作面板、编辑面板、说明浮层三类 Popover。加上 Workspace、Paper 和模板操作的 Menu，完整的锚定浮层应按四类用途登记，不能只搜索名字包含 popover 的文件。

**影响**：定位、Portal、层级接入、容器约束、标题和动画规则分散。共享 CSS 只减少部分视觉重复，不能保证结构与行为的一致接入。

**建议**：建立公共 Popover 组件族，提供 Root／Trigger／Content／Title／Close 等必要组合入口；Content 承接定位、Portal、可用尺寸和应用浮层规则。业务面板继续拥有打开状态、活动目标、确认状态及写入保护。保留 Trigger ID、actions ref、Base UI 事件取消和初末焦点等必要能力，避免封装后业务绕回底层。

### F2. 浮层层级和展示容器的职责未完全统一〔P1〕

**证据**：`DialogContent` 使用 OverlayStack；Menu 与颜色面板也注册动态层级。工具面板固定 `z-index: 400`，颜色面板还有 `450` 后备值，设置帮助挂在对话框内并使用局部 `z-index: 1`。全局状态、错误、忙碌及设备故障又在全局 CSS 各自设层级，启动界面使用 `10000`。

这些实现不自动构成 bug。设置帮助进入所属 Dialog 的 Portal 容器、画布工具面板低于模态弹窗，可能正是所需行为；目前缺少的是明确的层级类别和接入接口。

**建议**：把 OverlayStack 从 `dialog` 下提升为 overlay 基础设施，明确普通区域浮层、模态弹窗及其子浮层、阻断状态、静态启动屏的关系。动态顺序和静态层级类别分别处理。公共内容组件接收父容器或层级上下文，业务不直接分配数值。

**后续验证**：嵌套菜单／颜色面板、确认弹窗叠加、退出动画仍挂载时的层级、Escape 和焦点恢复。不能仅把所有 z-index 改成同一个值。

### F3. 普通 Dialog 只统一了技术容器，结构和关闭入口仍分散〔P1〕

**证据**：设置、模板库、模板命名、Shader Editor 都使用 `DialogContent`，但分别组合 Root、Title、头部、关闭按钮、正文和底部。AlertDialog 则已经有较完整的结构组件族。

**建议**：逐步补普通 Dialog 的公共 Root／Title／Description／Close／Header／Body／Footer 或等价组合接口。先统一壳体与重复结构，保留尺寸和内容布局变体。

Shader Editor 的 backdrop 当前保持透明，服务于编辑时观察画布；不能在共享弹窗视觉时强制加上其他弹窗的遮暗和模糊。设置帮助的 Portal 进入自身 Dialog，也应保留可表达这一父子关系的接口。

Shader Editor 的全屏适配、分页、拒绝关闭反馈和未应用草稿确认属于编辑器语义；不能让一个通用 `onClose` 默认路径绕过它们。模板命名的表单和异步提交，也不能在通用 Dialog 内写死。

### F4. 错误、警告、状态和诊断缺少公共展示体系〔P1〕

**证据**：局部错误分布在图层栏、三个工具面板、Shader 参数、模板应用和命名中；全局运行错误和两个 Shader 警告直接写在 CurrentPaperEditor 中；Editor 的诊断、模板库回退提示、保存状态及全屏故障分别实现。

**建议按展示职责组织，而非按严重程度创建重复组件**：

| 展示类别 | 适用内容 | 公共职责 | 业务保留职责 |
| --- | --- | --- | --- |
| 局部反馈 | 输入校验、参数写入失败、局部操作失败 | 语义、排版、图标／文案区域、与输入的关联接口 | 校验规则、失败原因、何时清除 |
| 提示条／提示区 | 文稿版本警告、运行错误、回退提示 | 标题／正文／操作／关闭布局，统一在区域内排列 | 显示条件、关闭有效期、业务恢复动作 |
| 诊断块 | Shader 参数警告、编译诊断 | 严重程度容器、详情排版及滚动插槽 | 行列位置、诊断来源、代码专有格式 |
| 操作状态 | 保存／加载、Shader 应用中与结果 | 忙碌／成功／失败状态呈现及播报能力 | 操作是否结束、结果是否可自动消失 |
| 阻断状态 | 文稿加载失败、device lost、Workspace 忙碌 | 遮罩内容结构、作用域和交互阻断展示 | 可否恢复、保存结果、导航是否可用 |

`severity`、`role`、是否可关闭、是否带动作、作用范围是相互独立的维度。错误不必全局弹出，警告也不必一律使用强制播报。公共组件不自动新增消息队列、全局 store 或超时清除。

**特别注意**：AlertDialog 是操作确认组件，不承担以上全部反馈职责。

### F5. 反馈放置与错误上报的 ownership 不够明确〔P1〕

**证据**：画布运行错误和 Shader 回退警告都使用顶部 `20px` 的绝对定位，版本警告另设 `76px`。同一错误也可能经过多条路径：CurrentPaperEditor 的模板操作先设置全局错误并重新抛出，模板库／命名视图再捕获并显示局部错误。

**影响**：多个提示缺少按真实高度排列的容器；错误既作为业务失败返回，又作为 UI 提示上报，展示责任可能重复。前者存在长文案或并存时的重叠风险；后者是源码可见的双路状态更新，不等于已经确认发生重复播报。

**建议**：操作发起处优先拥有可处理错误的展示；只有影响整个区域或没有局部承载点的错误才提升。区分“返回失败／记录错误”与“向用户显示错误”。编辑区域使用统一提示区排列并存信息，业务分别决定消息生命周期，不用固定 top 偏移模拟堆叠。

### F6. 通用目录混入业务装配，共享业务 UI 又被具体入口占有〔P1〕

**证据**：`components/drawing-surface.tsx` 依赖 Toolbar、SDK Brush 并保存工具状态；`components/paper-canvas.tsx` 直接接入 CanvasInput。另一方面，ShaderEditorParameters 从 `toolbar/shader-params-panel` 导入跨功能共用的参数面板。

**建议**：前两者移入绘图 feature；ShaderParamsPanel 及其参数控件移入明确的业务共享模块，例如 `shared/shader-parameters/`。共享模块只依赖通用 UI 和参数定义，不反向依赖 Toolbar、Shader Editor 或 Workspace。

这主要是 ownership 和依赖方向问题，不能仅靠把所有文件移进同一目录解决。

### F7. 公共能力类型定义在具体视图中〔P1〕

**证据**：LayerRail 文件导出 LayerBrushMaterial、LayerStripLayer、LayerStripPaper 等能力接口，Toolbar、橡皮擦和参数面板依赖它；ShaderEditorParameters 的目标类型来自 ShaderEditorWindow 文件，后者又装配前者。

**建议**：将跨组件能力接口放入对应 feature 的 `contracts.ts`，共享参数读写接口放入共享参数模块；Shader 编辑目标归会话模型或独立 contracts。继续使用最小能力接口或 SDK 类型的明确裁剪，不为统一类型而让所有视图接收整个 N1Paper。

同类问题还包括 `PaperListEntry` 定义在 PaperListPanel 视图中，却被 PaperListItem 和 usePaperWorkspace 引用；CurrentPaperEditor 从 app-runtime 模块导入 WorkspaceSession 类型。列表投影类型应归 Workspace contracts，跨区域运行时能力类型应归独立应用契约，不要求区域为使用一个类型依赖上层 hook 实现文件。

当前有些依赖是 `import type`，不构成运行时循环。此处结论是语义 ownership 倒置，不宣称已有循环初始化故障。

### F8. 基础控件体系覆盖不均衡，业务自行重建交互外观〔P2〕

**证据**：Workspace／模板命名主要使用公共 Button 和 Input；Sidebar、Toolbar、Editor 底部及多处关闭按钮使用原生 button 和各自样式。Shader 布尔参数自行实现 switch；设置使用原生 select 和 range；颜色输入与选择器来自 react-colorful。

**建议**：优先复用已有 Button 的动作、图标和危险变体，并明确 Toolbar 触发器如何组合；提取稳定的关闭入口、操作行和 Switch 边界。需要 MenuItem 的地方继续用 MenuItem，不用普通 Button 代替其导航语义。

不把“原生元素存在”本身视为错误。NumericControl 的内部 input／button、TextEditor 的 textarea、文件选择的隐藏 input 都有明确角色，应由所属控件继续封装。Select、Range、通用 Field 在只有一个实际功能消费者时可先做局部组合，待规则稳定再提升，避免提前设计大表单系统。

### F9. 大业务组件的变化原因较多，适合按职责拆分〔P2〕

**证据**：CurrentPaperEditor 同时接入模板集合、固定编辑目标、确认 Promise、多个警告和状态 presenter；template-library.tsx 包含命名、预览图像、卡片菜单、库内容和弹窗；shader-editor-window.tsx 包含会话适配、分页、诊断和应用反馈。

**建议**：按独立变化原因拆分，不按行数拆分：

- CurrentPaperEditor：保留编辑区协调；提取文稿提示视图及模板集合／操作适配，再评估 Shader 会话绑定是否值得独立。
- Template Library：分离命名视图、模板卡片／菜单、预览图像、库内容、对话框与控制器接入。
- Shader Editor：分离会话适配、诊断视图、应用状态和底部动作；布局和关闭策略仍可留在主窗口。
- Settings：先抽本地说明和字段重复结构，不急于创建通用设置框架。

上述提取应减少不同职责共同修改同一文件的机会，不要求每一个 JSX 区块都变成独立文件。

### F10. CSS ownership 与组件 ownership 不匹配，视觉变量尚不完整〔P2〕

**证据**：style.css 同时包含设计变量、App 布局、Sidebar、Paper 列表容器、画布、全局反馈、保存状态和响应式规则。toolbar.module.css 同时管理 Toolbar、宽度、LayerRail 和工具浮层。颜色面板和工具面板结构接近，但圆角、背景、颜色来自不同来源；警告／成功色、阴影和动效存在局部固定值。局部使用 Geist，body 使用 Arial，也存在字体来源差异。

**建议**：全局样式只保留基础重置、字体、设计变量和真正跨区域的规则；布局样式跟随布局，业务样式跟随 feature，公共控件外观跟随公共组件。补齐 surface、warning／success、shadow、spacing／density 和 motion 的少量稳定变量。

减少重复值服务于公共契约，不应把每一个数字都变成全局变量。工具栏 40／44px 命中区、编辑器分页断点、模板卡片尺寸等仍由具体场景决定。

### F11. 命令式 presenter 的清理契约不完整〔P2〕

**证据**：CurrentPaperEditor 在 effect 内创建 PaperStatusPanel，未返回清理；该类使用匿名监听器注册状态事件并持有定时器，没有销毁接口。

**建议**：后续整理保存状态时，补明确的订阅与计时器清理契约，或改为局部 React 适配。继续沿用现有状态事件生产者，避免为展示组件引入第二套保存状态模型。

这是可从源码确认的清理接口缺口；当前 App 是否会在实际操作中重复挂载并产生重复监听，需要场景验证，不把潜在路径写成已复现泄漏。

### F12. 错误转为用户文案的规则重复且存在不同策略〔P2〕

**证据**：app-runtime、CurrentPaperEditor、Template Library 的错误转换助手都处理 Error、字符串、带 message 的对象及兜底文案；Shader Editor 有相似逻辑和不同的兜底文案。LayerRail、预览控制器以及数个内联 catch 又使用较简单的 Error／String 转换；main.tsx 有启动专用转换。

**建议**：收口普通运行期错误的取文案规则，允许调用方明确提供操作相关兜底；保留启动静态路径的独立性。统一前先列出非 Error 值、空 message 和未知对象的预期结果，不能把不同转换器合并成一个纯改名提交却悄悄改变显示内容。

这与反馈组件是两件事：转换助手负责得到合适文案，展示组件负责承载，业务 owner 决定在哪里以及显示多久。

### F13. 跨组件焦点恢复依赖 DOM 文案与结构查询〔P2〕

**证据**：CurrentPaperEditor 使用 `[aria-label="画笔"]` 查找入口，使用 `data-slot="layer-params-popover"` 判断焦点来源，使用模板 UUID 和另存模板的 data-slot 找恢复目标，并以活动图层按钮的 aria 属性作为后备目标。模板库内部也按 UUID 查找卡片。

**影响**：业务焦点恢复与用户文案、可访问名称及其他组件内部 DOM 结构绑定。修改入口名称、调整结构或迁移组件时，可能意外破坏焦点返回；这比视觉不一致更直接反映了跨组件契约尚未显式化。

**建议**：跨 feature 的入口通过 ref、回调 ref 或窄能力接口提供稳定的焦点恢复目标；公共浮层只负责调用恢复能力及处理目标已卸载的情况。feature 内按稳定业务 ID 查找局部卡片可继续保留，不需要为了消灭所有 DOM 查询引入全局焦点注册表。data-slot 继续可用于测试和样式，不应成为未说明的跨区域 API。

### F14. 相似订阅与参数适配值得收集，但不宜立即合并成万能 hook〔P3〕

**证据**：Toolbar、LayerRail、两个工具适配器及 Editor 参数适配都订阅 Paper 的 contentchange／viewchange；两个参数适配器都维护定义／值快照、revision、同步有效性检查和受保护写入。

**建议**：如果后续维护确需统一事件接入，可先提取注册与清理的小函数；快照选择、稳定性和订阅范围仍由业务负责。参数适配可以评估提取不含目标选择策略的小型机制，但必须先证明它表达得了活动目标与固定会话目标的不同失效条件。

相似代码不是足够的合并理由。当前优先共享参数 UI、纠正 contracts 归属，再决定是否需要共同的绑定机制；不应因减少几段代码引入更宽订阅、复杂配置或新的状态来源。

### F15. 启动错误出口与运行期渲染错误边界尚未分层〔P2〕

**证据**：main.tsx 的 BootErrorBoundary 一直包裹 App；发生渲染异常后设置 hasError、渲染 null，并调用 showBootError。boot.ts 的 finishBoot 在启动完成后移除静态 overlay。之后 showBootError 再查询节点时，overlay 身份变化会重置内部终态，但 overlay／status 已不存在，因此错误出口直接返回。该场景的缺口是展示节点已移除，单独重置终态不能恢复错误展示。

**影响**：从静态控制路径看，启动完成后若子树发生可被该边界捕获的 React 渲染异常，App 会被边界移除，但启动错误出口不会重新显示。此处没有发现独立的运行期渲染失败 fallback。未通过故障注入复现实际画面；也不能将 React 错误边界描述为能够捕获所有事件回调和异步操作异常。

**建议**：区分静态启动失败与启动后 React 子树故障。前者继续由独立 HTML 路径兜底，后者需要仍可用的应用级或区域级 fallback 及明确恢复方式。边界放置应依据故障隔离和恢复能力决定，不能为了每个 feature 形式一致而到处添加边界，也不能把 SDK／操作错误全交给 React ErrorBoundary。

## 7. 推荐的目标组织

### 7.1 职责分层与依赖方向

```mermaid
flowchart TD
    App[应用装配与运行时] --> Layout[应用布局]
    App --> Features[Workspace／绘图／Shader Editor／模板库／设置]
    Features --> Shared[业务共享 UI：Shader 参数]
    Features --> UI[通用 UI]
    Layout --> UI
    Shared --> UI
    UI --> Primitives[Base UI／React／react-colorful 等底层能力]
    App --> Services[会话／输入／保存／存储／SDK 适配]
    Features --> Services
```

实际约束：

1. 通用 UI 不导入 Workspace、Toolbar、Shader Editor、SDK Paper 实例或存储模块。
2. 业务共享 UI 可以理解 Shader 参数定义，但不主动选择活动 Layer、查找当前 Paper 或读写 IndexedDB。
3. feature 之间通过公共入口、能力接口或上层协调连接；不从另一 feature 的内部视图借类型。
4. 业务状态留在最近拥有它的区域、会话或服务；公共 UI 只拥有必要的交互草稿和展示状态。
5. App 保持装配根，避免变成所有局部通知、菜单和输入值的所有者。

### 7.2 目录建议

以下为目标职责示例，可分阶段落地；不是要求一次性迁移全部路径。

| 建议路径 | 内容 | 迁入／保留来源 |
| --- | --- | --- |
| `src/app/` | App 装配、运行时、启动接入、应用级反馈适配 | app.tsx、app-runtime.ts、boot.ts、main.tsx 的相关职责；入口文件可继续留根目录 |
| `src/layout/` | Sidebar 与 App 区域布局 | sidebar、全局布局样式 |
| `src/ui/` | Button、Input、NumericControl、Menu、Popover、Dialog、AlertDialog、反馈展示、overlay 基础设施 | 现有公共 components；按交互组件族组织 |
| `src/shared/shader-parameters/` | 参数面板、数值／布尔／颜色参数适配、参数能力契约 | toolbar/shader-params-panel 及相应样式 |
| `src/features/workspace/` | WorkspaceArea、Paper 列表、菜单、重命名和 Workspace 操作适配 | paper-workspace、paper-list-panel 的业务内容 |
| `src/features/drawing/` | 绘图区、PaperCanvas、DrawingSurface、Toolbar、LayerRail、各工具面板、相关 contracts | paper-editor 的绘图区部分、components 中两个业务组件、toolbar |
| `src/features/paper-editor/` | 当前文稿协调、提示适配、Shader／模板的跨功能流程 | current-paper-editor |
| `src/features/shader-editor/` | 会话适配、窗口、参数目标绑定、代码编辑与诊断视图 | shader-editor |
| `src/features/template-library/` | 模板库、命名、卡片、菜单、预览控制器 | template-library |
| `src/features/settings/` | 设置 host、dialog、局部字段与帮助组合 | settings |
| `src/services/` 或维持现有语义目录 | autosave、template manager、Workspace session、输入、存储、文件 | 非 UI 模块；不强制把全部模块再包一层目录 |
| `src/styles/` | 设计变量、reset、字体及少量全局行为规则 | style.css 的全局部分 |

近期可以保留 `components/` 名字，并明确它只放通用 UI；`ui/` 是语义更清楚的可选命名。优先纠正归属和依赖，统一大小写或路径风格放在后面，避免仅改名产生大量无价值 diff。

### 7.3 公共组件应形成的最小集合

| 组件族 | 建议能力 | 明确边界 |
| --- | --- | --- |
| Button／Icon Action | 普通、安静、边框、危险、图标操作，focus 与 disabled | 不执行领域命令；关闭入口若需扩大命中区可组合，而非新增全局状态。 |
| Input／NumericControl | 文本输入与复杂数值交互分别维护 | 不把文字草稿解析、拖动归一化和持久化合为一个万能输入。 |
| Menu | 现有组合接口、定位和非交互元信息区域约定 | 保留菜单导航和关闭语义。 |
| Popover | 定位内容、标题、关闭、Portal／层级、尺寸约束 | 不内置活动 Layer、工具互斥或目标失效规则。 |
| Dialog／AlertDialog | 普通弹窗结构与确认弹窗结构，共用 overlay 接入 | 编辑器、命名和清空工作区分别保留业务关闭／确认逻辑。 |
| Surface／Panel 样式契约 | 背景、边框、圆角、阴影、标题与内容间距 | 初期可以是共享 CSS／tokens，不必立刻导出一个无语义的 React 包装。 |
| Inline Feedback／Notice／Status | 局部反馈、区域提示和操作状态的展示接口 | severity 与作用域独立；不默认建立通知中心。 |
| Switch | 明确布尔参数交互和 focus／disabled 外观 | 首个消费者是 Shader 参数；是否全局提升取决于复用规则稳定程度。 |

这里的名称用于讨论职责，不规定最终 API。应由代表性消费者检验接口，而不是先批量创建空组件。

## 8. 关键状态与生命周期契约

### 8.1 状态归属

| 状态／数据 | 权威来源或合理 owner | 公共组件可拥有的部分 |
| --- | --- | --- |
| Paper 内容、Layer 集合、参数值 | SDK Paper／Layer／Material | 展示派生值、短期输入草稿；不得复制为长期状态。 |
| 当前保存绑定 | CurrentPaperSession | 状态反馈只展示操作结果。 |
| Shader 草稿与目标 | ShaderEditorSession 与编辑绑定 | 代码编辑器仅接收受控值；不能从当前活动 Layer 重新推导固定目标。 |
| 模板集合 | AppTemplateStore／manager，经编辑区域投影 | 模板库只拥有选择、菜单、命名草稿和局部 busy。 |
| 工具选择与橡皮宽度 | DrawingSurface | 保持跨文稿切换的挂载生命周期。 |
| 工具面板互斥 | PaperDrawingRegion | Popover 接收 open，不各自重新持有一份业务打开状态。 |
| Sidebar 宽屏偏好／窄屏临时状态 | Sidebar | 保留两种语义，不提升为单个全局 visible。 |
| 错误与警告的有效期 | 操作或业务区域 owner | 展示组件可管理焦点或测量，不能自动决定业务错误何时失效。 |

### 8.2 参数编辑的两种业务绑定必须保留

活动 Layer 参数面板随当前活动目标变化；Shader Editor 参数绑定到会话打开时的固定目标，并展示已应用材质。两者已经使用相同的 ShaderParamsPanel，进一步提取时应共享“参数定义到控件”的映射，不把两种绑定合成一个默认读取活动 Layer 的 hook。

现有同步读取、revision、上下文 ref 和失效检查用于阻止旧 DOM、旧拖动、旧输入草稿向已更换目标写入。公共组件整理不能删除这些保护，只因它们在两个适配器中看起来相似。

### 8.3 焦点、关闭和输入传播

- Menu、Popover、普通 Dialog、AlertDialog 保留各自的原语语义，不合成一种万能 Overlay。
- 从工具面板打开模板库／Editor 时，原触发器可能在退出后消失；焦点恢复需要业务入口提供稳定目标。
- 从 Popover 打开确认框时，原面板是否保留由当前流程决定；确认结束后仍需验证 Paper／Layer 或 Shader 会话是否有效。
- 删除 Layer 后触发锚点消失，当前强制卸载顺序承担实际保护；公共封装应能表达该需求，迁移前不能移除。
- 关闭 Sidebar 或工具面板的首次画布 pointerdown 会被拦截，不能在统一事件处理时变成一次绘制。
- 输入内容内的 Escape 取消草稿、浮层 Escape 关闭和编辑器拒绝关闭是不同层次的操作，需按当前语义传播。

### 8.4 启动和阻断界面

启动界面写在 index.html，并能在 React bundle 加载失败时工作。它必须继续独立于 React 组件库和运行时依赖；可以共享设计取值或规范，不能为“所有 UI 都组件化”而删除静态后备路径。

Paper 加载失败只阻断编辑区域，Workspace 导航仍可能用于恢复；device lost 是全应用运行故障；Workspace busy 是操作中的临时阻断。可共享展示结构，但作用域、恢复路径和显示条件不同。

## 9. 已有问题与本次新识别风险的区别

| 项目 | 证据状态 | 对组织方案的要求 |
| --- | --- | --- |
| Popover 退出时内容被新活动 Layer 替换 | 已有 Hardening，包含用户真机确认 | 公共壳体不自动解决业务展示快照问题；迁移需保留记录并单独设计退出数据语义。 |
| 模板提示导致卡片列数变化 | 已有最小 Chromium 布局复现记录 | 提示区和网格滚动区的边界需纳入设计；只换颜色或提示组件无法保证稳定。 |
| 画布提示顶部位置冲突 | 源码确认位置相同；实际重叠待场景验证 | 采用按内容高度排列的提示区，验证并存和长文案。 |
| 局部与全局错误双路更新 | 源码确认存在，用户可见重复播报未验证 | 明确展示 owner，与上报／异常传播分开。 |
| PaperStatusPanel 无清理接口 | 源码确认接口缺口；实际重复挂载影响未验证 | 提供销毁或局部订阅清理，不制造新的保存状态来源。 |
| 启动后渲染异常仍转交启动错误出口 | 源码确认边界渲染 null，而启动屏已移除、错误出口在节点缺失时直接返回；未注入故障复现 | 为运行期 React 故障定义独立 fallback 和恢复语义。 |
| 浮层层级混合 | 源码确认多种机制；不代表每种机制有错 | 先定义层级类别和父子关系，再迁移并验证嵌套场景。 |

已有记录：[Popover 退出内容](../hardening/popover-exit-content.md)、[模板库状态布局](../hardening/template-library-status-layout.md)。其中前者仍使用历史 Brush Popover 路径，当前对应实现已是 layer-params-popover；报告据当前代码定位，不把旧路径当作当前文件。

## 10. 分阶段整理顺序

每个阶段应形成可独立评审的 Working Tree 变更；不把目录迁移、公共 API、业务目标改动和视觉重做混成一次变更。

| 阶段 | 工作 | 完成条件 |
| --- | --- | --- |
| 1. 确认公共契约 | 明确 UI／业务共享／feature 边界，定义浮层类别、反馈展示 owner 和最小能力接口位置。 | 代表性菜单、工具面板、设置帮助和编辑器能映射到同一职责模型，保留特殊语义。 |
| 2. 收口锚定浮层 | 引入 Popover 公共组件，以一个简单工具面板和一个嵌套颜色／帮助场景验证接口，再迁移其余消费者；统一 overlay 接入。 | 业务文件不重复实现通用 Portal／Positioner／Popup 样板；工具互斥、焦点、删除锚点和子浮层行为保持。 |
| 3. 收口反馈 | 引入局部反馈、提示区、诊断展示和状态展示；明确局部与全局上报、启动后渲染故障出口；补保存 presenter 清理。 | 所有现存错误／警告／状态都有明确展示 owner，画布提示不靠固定 top 值排列，运行期渲染失败不再只依赖已移除的启动屏。 |
| 4. 补普通弹窗和控件结构 | 普通 Dialog 结构、重复关闭入口、操作按钮和布尔参数控件；保留特殊输入语义。 | 新普通弹窗不再复制基础壳体；确认与编辑策略仍在业务。 |
| 5. 纠正共享模块与类型归属 | 迁出 Shader 参数 UI 和视图内公共 contracts，迁出 components 中的绘图组件；显式传递跨功能焦点目标。 | 业务共享层不反向依赖具体入口；UI 层不依赖 Paper／存储；改用户文案不影响焦点恢复。 |
| 6. 拆 feature 内职责 | 按变化原因拆模板库、Editor 和当前文稿协调；迁移对应 CSS。 | 文件修改原因更集中，状态来源和订阅数量没有无故增加。 |
| 7. 整理视觉规范 | 在稳定组件边界下统一基础视觉、密度、字体、警告／成功色、阴影和动效。 | 新功能能通过组件组合获得一致外观，业务 CSS 主要处理场景布局。 |

阶段并非严格串行依赖链。公共类型迁出等小改动可按当前消费者提前完成；大规模路径重命名适合在行为契约稳定后做。

## 11. 后续实施的验证重点

本报告不执行测试。实施前必须先阅读项目[测试规则](../../.agents/rules/testing.md)，按具体 change surface 选择检查，避免为纯目录迁移另建一套与实现同构的测试。

| 场景 | 应保护的行为 | 现有证据入口 |
| --- | --- | --- |
| 公共组件与区域边界 | App 不因局部草稿／面板变化承担不必要订阅；Workspace 与当前编辑区边界维持 | app-boundaries.test.tsx、app-tool.test.tsx、app-ui.test.tsx |
| 工具面板 | 三者互斥、首次画布点击只关闭、换 Paper 或设备失效关闭 | toolbar.test.tsx、layer-rail.test.tsx、app-boundaries.test.tsx |
| 目标有效性 | 参数写入不落到旧 Layer／Material；固定编辑目标保持；关闭／隐藏停止交互 | layer-params-popover.test.tsx、shader-params-panel.test.tsx、shader-editor-parameters.test.tsx |
| 数值交互 | 拖动、滚轮、键盘、直接输入、同步读回、外部变化取消 | NumericControl.test.tsx、numeric-format.test.ts |
| 嵌套浮层 | 菜单、颜色、确认框层级和 Escape／焦点恢复，锚点删除后的卸载 | OverlayStack.test.tsx、AlertDialog.test.tsx、layer-rail.test.tsx、shader-editor-window.test.tsx |
| Workspace | 菜单操作、行内重命名、输入确认、导航与动作禁用区分 | paper-list-panel.test.tsx、use-paper-workspace.test.tsx、sidebar.test.tsx |
| 模板库 | 菜单与预览播放联动、删除／命名焦点、异步 busy、控制器销毁 | template-library.test.tsx、preview-controller.test.ts |
| 提示与故障 | 并存长提示、局部／全局错误责任、保存状态销毁、加载失败可恢复导航、device lost、静态启动失败 | app-ui.test.tsx、paper-status-panel.test.mjs、boot.test.mjs；新增验证只覆盖实际变更缺口 |
| 布局 | 至少 360 CSS px；弹窗外部留白、内部滚动和主要操作可命中 | app-responsive-layout ADR 及现有布局测试 |

自动化检查不能替代视觉和键盘验收。对公共浮层和反馈变更，应人工覆盖：菜单到确认框、工具面板到模板库、Editor 到颜色面板、短屏长内容和多个提示并存。

不同组件的断点服务于不同布局需求，已有 ADR 明确不要求合并。不能把统一组件理解为统一所有断点、所有尺寸或所有滚动策略。

## 12. 当前无需引入的机制与待定事项

当前证据支持公共组件补齐和职责归位，尚不支持为了整理而引入以下机制：全局通知中心、全局弹窗配置表、通用命令总线、万能表单引擎、统一所有 SDK 订阅的 hook、批量将控制器 React 化，或替换已有底层 UI 库。

真正值得在实施前明确的产品／交互选择包括：

- 编辑面板是否普遍需要显式关闭按钮，说明浮层是否继续支持 hover 与点击；这些是交互约定，不应由提取组件偶然决定。
- 画布运行错误、版本警告和回退警告允许同时展示哪些内容，以及用户关闭后的有效期。
- 局部操作失败是否需要同时进入区域级提示；若需要，怎样避免内容和播报重复。
- 公共 surface 的视觉基准及密度；先选规范，再统一固定值。
- 当前两个已记录 Hardening 是随相关组件迁移处理，还是保持独立任务；本报告不默认扩大成一次性修复。

这些选择不阻碍先确认依赖方向、盘点消费者和提取无争议的基础职责。实现应保持可逐步迁移，禁止因抽象不方便而削弱目标保护、保存语义或现有恢复路径。
