[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# App UI Foundation 重构方案

- 状态：实现与自动化验证完成，移动设备、短屏及嵌套浮层专项人工验收待确认（非 ADR）
- 日期：2026-10-18
- 目标分支：dev
- 调查依据：[App 组件体系扫描与组织建议](../investigations/app-component-organization.md)
- 适用范围：`packages/app/src`

## 1. 背景与目标

App 已有 Button、Input、NumericControl、DropdownMenu、DialogContent、AlertDialog 等公共封装，但覆盖不完整。Layer、Eraser、Layer Params、颜色及设置帮助等业务组件直接组合 Base UI Popover，重复承担 Portal、Positioner、层级、标题、尺寸及样式等通用职责。部分业务组件自行实现按钮、Switch、反馈视图。与此同时，业务共享的 Shader 参数组件位于 toolbar 目录，绘图业务组件则位于通用 components 目录。

**本方案的目标是建立 App 内部公共 UI 层，使通用交互、结构和视觉规则集中维护，方便后续统一套用 UI 主题。**

核心验收原则：

> 修改通用 UI 的视觉或通用交互规则，原则上仅修改 UI Foundation，而不必逐一修改业务组件。

本方案不创建独立发布的 UI Package。UI Foundation 是 App 的内部模块；不是另造一套 Base UI。

## 2. 设计边界

### 2.1 职责分工

| 层次 | 职责 | 示例 |
| --- | --- | --- |
| Feature | 决定业务内容、目标、状态与操作 | Layer 管理、Shader 编辑、模板应用 |
| Business Shared UI | 将共享业务定义转换为可组合控件，不选择业务目标 | Shader 参数定义与控件映射 |
| UI Foundation | 实现通用控件结构、交互接入、基础样式 | Button、Popover、Dialog、Menu、Feedback |
| Primitive | 处理底层交互机制 | Base UI、react-colorful、原生 DOM |
| Theme Tokens | 为 UI Foundation 提供视觉参数 | surface、text、border、radius、shadow |

Theme Tokens 是样式依赖，不是单独的 React 运行时层。非 UI 的 Session、Controller、输入、保存、存储与 SDK 保持原有分界。

依赖约束：

1. UI Foundation 不导入 Paper／Layer／Material 实例或 Workspace、Toolbar、Shader Editor、存储服务。
2. UI Foundation 通过 props、callbacks、refs 接受业务状态与动作，只保留必要的局部交互草稿。
3. Business Shared UI 可理解 Shader 参数定义，但不自行选择活动 Layer 或读取 IndexedDB。
4. Feature 负责对象有效性、操作确认、异常生命周期、业务互斥、实际持久化。
5. 特殊业务场景可直接使用底层原语，但需说明不能使用公共组件的具体原因。
6. 不追求封装每个 DOM 元素，不为消除所有重复而创造万能抽象。

### 2.2 非目标

- 不修改 SDK、渲染流水线、CanvasInput、Paper 数据模型。
- 不重排 Toolbar、Sidebar、绘图区等产品布局。
- 不引入另一套 UI 框架、全局状态库、全局 Dialog Manager 或通知中心。
- 不在本轮确定品牌主题的最终配色与动效。
- 不因组件化重新定义业务状态来源。
- 不将所有业务目录一次性重命名为 features。
- 不将本轮与全 App 视觉改版合并实施。

## 3. 现有组件处置

| 组件族 | 当前情况 | 本轮动作 |
| --- | --- | --- |
| Button | `components/button`，封装 Base UI | 保留；规范 variant、size、交互视觉 |
| Input | 已有公共封装 | 保留；与数值/代码输入保持不同边界 |
| NumericControl | 已有复杂数值交互 | 保留拖动/滚轮/键盘/读回等语义，统一主题接口 |
| DropdownMenu | 已封装 Trigger、Content、Item | 保留菜单键盘语义，统一浮层接入 |
| Popover | 业务直接使用 Base UI | **优先新增公共组合组件** |
| Dialog | `DialogContent` 主要管理 Portal、backdrop、层级 | 补齐通用标题、正文、底部、关闭结构 |
| AlertDialog | 已有确认组件族 | 保留确认语义、统一通用样式 |
| Switch | 业务自行呈现 | 提取通用布尔交互组件 |
| Feedback / Status | 错误、提示、状态分散 | 新增呈现组件，不新增通知状态中心 |
| OverlayStack | 位于 dialog 目录，Dialog、Menu、颜色层使用 | 明确为 overlay 基础设施 |
| Surface / Panel | 背景、边框、圆角、阴影有重复 | 先统一 CSS 契约，不强制创建 React 壳组件 |

迁移优先级由真实消费者、公共职责与回归风险决定。未列出真实消费者的抽象不提前实现。

## 4. 重点组件契约

### 4.1 Popover

建议组合接口：`PopoverRoot`、`PopoverTrigger`、`PopoverContent`、`PopoverTitle`、`PopoverClose`；接口名称可按现有组件命名风格调整。

公共职责：

- Portal、Positioner、anchor 与 viewport 内定位约束。
- 统一背景、边框、阴影、标题、关闭入口与基础过渡效果。
- OverlayStack 接入以及父子浮层的层级关系。
- 受控 `open`、关闭原因、焦点进入/恢复、Escape 与外部点击的机制接入。
- 保留 Base UI 的 `triggerId`、`actionsRef`、取消事件、`initialFocus`/`finalFocus` 等必要扩展能力。

业务仍负责工具面板互斥、活动目标、异步状态、参数写入和失效保护。

**行为变更门槛：** 当前“点击外部关闭并可能同时命中背后组件”、嵌套颜色面板同时关闭等行为不能仅通过提取组件默默改掉。先记录基线；是否要求“第一次点击只关闭最上层、不得触发底层控件”应作为独立可测试的交互决定，且需覆盖画布输入与其它控件的差异。

代表性试点：一个工具面板 + Shader 颜色子面板或 Settings 内嵌帮助浮层。覆盖嵌套、Portal、Dialog 内 Portal、锚点删除、退出动画、焦点恢复。

### 4.2 Dialog 与 AlertDialog

在现有 `DialogContent` 基础上补足 Root、Content、Header、Title、Description、Body、Footer、Close 等组合结构；名称和拆分粒度由真实使用情况确定。

- 共享技术壳体及层级机制，**不合并**普通 Dialog 与确认 AlertDialog 的语义。
- 保留 Shader Editor 透明 backdrop、分页、尺寸、未应用草稿与拒绝关闭策略。
- 保留模板命名、清空 Workspace 等各自的业务确认流程。
- 不通过统一 `onClose` 绕过业务拦截。

### 4.3 Feedback、Notice 与 Status

以展示职责划分，而非简单按错误级别划分：

- `InlineFeedback`：字段校验、局部操作失败。
- `Notice` 或提示区：画布/编辑区域的警告、运行错误、回退提示，支持正常流式排列。
- `Status`：保存、加载、Shader 应用中与结果的状态呈现。
- 编译诊断保留 Shader Editor 专有详情展示，可复用公共样式。

公共展示不自行决定业务错误存续期、重复上报、自动清除、全局消息队列。操作发起方优先承担可处理错误的显示责任；区域级错误需要明确提升规则。

启动 `index.html` 的静态失败出口保持独立；启动完成后的 React 渲染失败需有仍可用的 fallback，不可仅依赖被移除的启动屏。该行为修复可单独实施，但不能在迁移中丢失。

### 4.4 Switch 与特殊控件

将通用布尔交互从 Shader 参数 UI 中提取；Shader 定义校验、值转换及目标有效性仍由业务共享/业务层负责。

NumericControl、代码 TextEditor、文件选择等特殊输入，不为视觉统一而强制改用通用 Input/按钮。MenuItem 不用普通 Button 替代，以保留菜单导航语义。

## 5. 推荐目录与迁移边界

目标布局示例：

```text
packages/app/src/
  ui/
    button/
    input/
    numeric-control/
    menu/
    popover/
    dialog/
    switch/
    feedback/
    overlay/
    styles/
      tokens.css
      foundation.css
  shared/
    shader-parameters/
  toolbar/
  sidebar/
  paper-editor/
  shader-editor/
  template-library/
  settings/
  ...
```

- `ui/` 可以先沿用当前 `components/` 名称，待接口稳定后整体更名。
- `drawing-surface.tsx` 和 `paper-canvas.tsx` 应迁回绘图业务归属，不再放公共 UI。
- `shader-params-panel.tsx` 应进入 `shared/shader-parameters/`，供工具面板和编辑器使用。
- 跨功能类型与能力接口应归属 contracts/会话模型，不由某个业务视图文件输出公共类型。
- 非 UI 的 Session、Controller、Store、CanvasInput 等暂不整体迁移。
- 避免在同一个提交中同时进行目录大搬迁、交互变更和视觉重做。

## 6. Theme 样式契约

采用语义化 CSS Variables，由 UI Foundation 消费；业务 CSS 以布局和特有视觉为主。

初始建议变量名称（**不代表最终主题值**）：

```css
:root {
  --ui-surface: #ffffff;
  --ui-surface-raised: #f8f8f8;
  --ui-text: #202020;
  --ui-text-muted: #737373;
  --ui-border: #dedede;
  --ui-accent: #2563eb;
  --ui-danger: #c2413b;
  --ui-radius-sm: 6px;
  --ui-radius-md: 10px;
  --ui-shadow-popover: 0 8px 24px rgb(0 0 0 / 12%);
}
```

实施时优先复用现有设计变量，避免制造并行 token 体系。只抽取确实跨组件稳定共享的值，不把全部数字都升级为全局 token。

App Theme 仅作用于应用交互外观；不得隐式修改 Paper、Layer 或用户 Shader 的实际渲染结果。

## 7. 分阶段实施

| 阶段 | 任务 | 完成条件 |
| --- | --- | --- |
| 1. 公共边界 | 确认依赖规则、公共组件清单、Overlay 层级契约与最小 tokens | 保留业务行为；有明确消费者与基础测试 |
| 2. 公共组件 | 优先 Popover，再 Dialog、Feedback/Status、Switch | 试点消费者不再重复实现通用 Portal/Positioner/壳体 |
| 3. 消费者迁移 | 逐个迁 Layer、Eraser、Layer Params、颜色、Settings 帮助、Editor/模板 Dialog 与反馈 | 业务状态 owner、焦点及目标保护不变 |
| 4. 归属修正 | 迁 Shader 共享参数 UI、绘图组件和相关 contracts，整理 CSS ownership | 公共 UI 不反向依赖 Feature/SDK |
| 5. 主题适配验收 | 使用临时测试主题切换主要 token，检查全部公共组件 | 大多数通用视觉修改不需要调整业务 JSX |

各阶段可以拆分成更小的、可独立评审的改动；目录机械移动可以延后。主题正式设计属于下一项任务，不与本次重构混合。

## 8. 回归与验证

关键行为必须保持：

1. 工具浮层互斥；首次关闭面板的画布输入不产生意外笔画。
2. 嵌套颜色/菜单/确认对话框的层级、Escape、焦点恢复与关闭关系稳定。
3. 删除 Layer 后失效锚点与旧目标不得继续响应。
4. Shader 参数活动 Layer 绑定与 Shader Editor 固定会话目标严格区分。
5. 工具选择与橡皮宽度跨 Paper 切换继续保留。
6. Shader Editor 草稿确认和关闭拦截正常。
7. 状态提示不重叠，错误显示 ownership 清晰，启动与运行期故障恢复路径保留。
8. 移动端、窄屏及短屏仍可操作；既有布局断点不强制归一。

执行验证前阅读 [测试规则](../../.agents/rules/testing.md)；按变更范围进行单元、浏览器与必要人工交互验收。浏览器测试不得绕过项目规定的 WebGPU 能力探查。

自动化验证与人工验收分别记录，局部验证不代表最终验收全部完成。

当前已确认的局部修复与验证：

- 公共焦点色统一为 `#6f7fc7`，计算确认与当前主要浅色背景的对比度为 3.34–3.79:1。
- Button 的外观与尺寸样式已分离，禁用按钮不再出现 hover 背景变化或按下位移。用户已确认图层浮层中禁用的上移、下移按钮 hover 颜色修复通过。
- Windows Headless Chrome 155 中，Button、图层栏、公共主题及同一 browser session 的 WebGPU 能力检查共 36 项测试通过；能力检查包含真实渲染与像素读回。图层栏测试输出 React `act(...)` 警告，无失败。本次未运行全量测试。

- Dialog 层级注册已移入 Portal 内组件，跟随实际挂载生命周期保留到退出动画结束；调用方接口保持不变。新增浏览器回归覆盖子弹窗及遮罩退出期间保留层级、其他弹窗不复用退出中的层级、卸载后释放，以及退出中重新打开。在 Windows Headless Chrome 155 中，Dialog、AlertDialog、OverlayStack、Popover、模板库、公共主题及同一 session 的 WebGPU 能力检查共 40 项测试通过；能力探查确认非 fallback Intel adapter、真实渲染与预期像素读回，无 validation error。App 类型检查通过。新增测试完成异步动画收尾调整后，Dialog 与同一 session 的 WebGPU 能力检查另行复跑 3 项通过，无 React `act(...)` 警告。相关回归中的部分既有交互测试仍输出该警告，无失败；未运行全量测试。颜色子面板随父面板关闭时直接卸载的问题仍保留在 [Hardening](../hardening/popover-exit-content.md#颜色子面板随父面板关闭时直接消失)，本次未修复。

- 模板库重命名 Dialog 的 Root 保持挂载，打开时经过 Base UI 进入状态；公共居中 Dialog 与遮罩样式已补齐 `data-starting-style`，沿用 120ms 的透明度与缩放过渡。关闭时保留目标信息，退出完成后才清理；异步保存结果按打开会话隔离，避免旧结果关闭新弹窗或写入其错误状态。Windows Headless Chrome 155 中，Dialog、AlertDialog、OverlayStack、模板库、公共主题与同一 session 的 WebGPU 能力检查共 42 项通过，包含实际透明度过渡、取消／Esc／保存成功退出、退出期间层级、焦点恢复及退出中重新打开。能力探查确认 Intel adapter、真实渲染与预期像素读回，无 validation error；App 类型检查与 diff 空白检查通过。测试仍有 React `act(...)` 警告；未运行全量测试，实际动效观感待人工确认。颜色子面板直接卸载问题仍保留在 Hardening。

- AlertDialog 已移除非受控打开状态镜像，遮罩拒绝关闭反馈直接使用 Base UI Backdrop 渲染接口提供的实际 `open` 状态；受控与非受控用法均保留。AlertDialogContent 的独立 `open` 覆盖入口及公共 DialogContent 已不参与行为的 `open` 参数一并移除，消费者同步调整。新增回归覆盖非受控初始打开、Trigger 打开、拒绝 Escape／取消按钮关闭后仍可触发遮罩反馈，以及接受关闭后退出期间不再触发反馈。Windows Headless Chrome 155 中，Dialog、AlertDialog、OverlayStack、模板库、公共主题及同一 session 的 WebGPU 能力检查共 46 项通过；能力探查确认非 fallback Intel adapter、真实渲染与预期像素读回，无 validation error。App 类型检查与 diff 空白检查通过；测试仍有 React `act(...)` 警告，未运行全量测试。

- DialogHeader 与 DialogFooter 已使用普通 `div` 容器，避免将弹窗头尾暴露为页面级 banner / contentinfo 地标；保留现有类名、结构标记及 Base UI 标题和描述关联。新增角色与可访问名称／描述回归，覆盖无多余地标、标题和操作按钮仍可访问；模板库布局测试改为按结构标记定位头部。Windows Headless Chrome 155 中，Dialog、AlertDialog、OverlayStack、公共主题、模板库、Settings、Shader Editor 与同一 session 的 WebGPU 能力检查共 76 项通过。能力探查确认非 fallback Intel adapter、真实渲染与预期像素读回，无 validation error；App 类型检查与 diff 空白检查通过。部分既有交互测试仍输出 React `act(...)` 警告，无失败；未运行全量测试。角色查询回归不替代真实无障碍树及屏幕阅读器验收，两者仍待确认。

移动设备、短屏及嵌套浮层专项人工验收仍待确认。

## 9. 最终验收

- 主要通用 UI 控件有明确的公共入口和样式归属。
- 公共 UI 不依赖 Paper/SDK 及业务服务，业务共享 UI 不依赖某个具体调用位置。
- Popover、Dialog、Menu 的公共交互接入与层级关系明确。
- 主题 token 能集中影响公共组件的主要视觉样式。
- 无需改动业务操作逻辑，即可开始主题视觉设计。
- 不引入新的全局业务状态、不破坏现有生命周期与目标有效性保护。

**最终交付是一套 App 内部的 UI Foundation，而不是一次性重写业务界面。**
