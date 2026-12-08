[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# App 公共 UI 契约与维护性

## 范围与状态

记录公共 UI 及其消费者中尚未处理、可以延后的维护风险和测试稳定性问题。各节区分已观察到的现象与仍需验证的风险；测试失败不等同于业务故障。

长期职责与交互约定见 [公共 UI 开发说明](../../packages/app/src/components/README.md)。以下事项不要求一次性处理，也不预设必须新增组件、状态或公共 API。

## 跨组件焦点恢复依赖文案与 DOM 结构

[CurrentPaperEditor](../../packages/app/src/paper-editor/current-paper-editor.tsx)保存打开入口的 DOM 引用，并通过 `.layer-dock-toggle`、“画笔”的可访问名称、模板卡片的 `data-template-uuid` 和另存模板入口的 `data-slot` 查找后备或子弹窗焦点目标。旧 `layer-params-popover` 特殊处理已删除。修改文案或内部结构可能意外影响跨功能焦点恢复，尚不能据此认定当前焦点行为已出错。

后续可由入口提供 ref、回调或窄能力接口，保留目标卸载后的后备行为。功能内部按稳定模板 ID 查找卡片有合理用途，无需为消除所有 DOM 查询引入全局焦点注册表。

## Editor 外壳覆盖依赖 CSS 导入顺序

[公共 Dialog 样式](../../packages/app/src/components/dialog/Dialog.module.css)的 `.popup` 与 [Editor 样式](../../packages/app/src/shader-editor/shader-editor-window.module.css)的 `.modal` 在同一元素上以相同优先级设置背景和边框。当前半透明 Editor 外壳依赖公共样式先于业务样式导入。

后续可通过明确的优先级或外观接口表达覆盖关系，保持 Editor 的半透明表面及透明 backdrop，不因统一壳体改变其观察画布和关闭拦截语义。

## 浮层高度上限与安全区尚未统一

- 公共 [AlertDialog](../../packages/app/src/components/dialog/AlertDialog.module.css)没有高度上限。确认类文案目前都很短，触发不到；一旦出现长文案，极矮视口下会重演设置弹窗那次上下被截断。需要时把 `dvh` 上限加在确认弹窗自己的壳体上，并把关闭入口固定。
- [版本说明面板](../../packages/app/src/release-notes/release-notes-panel.module.css)的正文焦点环用 `outline-offset: 2px`，而它的弹窗同样 `overflow: hidden`，环会被裁掉。设置弹窗用的是向内 2px，可作参照。
- [index.html](../../packages/app/index.html) 的 viewport 仍未带 `viewport-fit=cover`，因此整套浮层不吃 `env(safe-area-inset-*)`。等 PWA 落地时与上面两处一并补安全区内边距，不要只给某一个弹窗加。

## 隐藏态占位有两套实现

[公共 Feedback 样式](../../packages/app/src/components/feedback/Feedback.css)已经保证 inline 外观的隐藏态不占位。[业务样式](../../packages/app/src/style.css)的 `.paper-operation-status` 仍用 `display: none` 加 `:is(.ui-status--visible, .ui-status--fading)` 自行实现同一件事，服务于 Canvas 上的操作状态槽（不带 inline 外观）。这正是公共规则里禁止的写法，但两者的形态与定位都不同：内嵌的一行文字和画布上右对齐的操作提示不能套同一条规则。

若要收敛，需要先把「隐藏态不占位」拆成按外观生效的公共契约，再确认 Canvas 操作槽的 `align-self`、宽度限制与对齐方式仍能表达。现状不影响功能，不建议只为消除重复而直接改。

## 模板库正文尚未接入键盘滚动

[模板库正文](../../packages/app/src/template-library/template-library.module.css)的 `.libraryBody` 只设了 `overflow: auto`，容器没有 `tabIndex`，列表无法用方向键或翻页键滚动；设置弹窗与[版本说明面板](../../packages/app/src/release-notes/release-notes-panel.module.css)的正文都已可聚焦并带焦点环。

公共规则把「正文可聚焦」列为滚动形态的要求，而模板库正好被当作参照之一，容易被读成三者等价。补上需要同时处理焦点环样式、Tab 顺序对卡片操作的影响，属独立改动。

## 公共组件接口边界

- [Button](../../packages/app/src/components/button/Button.module.css)的 `action` 外观包含满宽、对齐等布局属性，与 `size="icon"` 组合会得到满宽图标按钮。需明确支持的组合及布局归属。
- [Status](../../packages/app/src/components/feedback/Feedback.tsx)的 `visible` 与 `fading` 允许同时为真，当前由 CSS 的渐隐规则胜出；[保存状态 presenter](../../packages/app/src/paper-status-panel.ts)还需复刻相同类名组合。后续应明确组合语义，或评估单一状态表达，保留现有状态事件来源及清理契约。
- 多个公共组件在默认 `data-slot` 后展开消费者属性，允许覆盖标记，生产消费者也有覆盖用法。需明确它是可覆盖的默认值，还是稳定的结构标识，不能直接禁止覆盖而破坏现有消费者。
- [Popover](../../packages/app/src/components/popover/Popover.tsx)默认 `layer="tool"`；在 Dialog 内漏传层级可能落到遮罩下。现有消费者已显式传值，这是未来误用风险。
- PopoverContent 未暴露 Portal 的 `keepMounted`；绕过类型传入时会进入 Popup 属性透传。后续应明确支持边界，若增加支持，需保持关闭及目标失效后不能继续交互的保护。

## Feedback 样式与主题契约

[Feedback](../../packages/app/src/components/feedback/Feedback.tsx)使用全局 `ui-*` 类名及副作用 CSS 导入，其他控件主要使用 CSS Modules；[业务样式](../../packages/app/src/style.css)直接依赖 Notice 类名字符串，仅 Status 有[共享类名常量](../../packages/app/src/components/feedback/feedback-classes.ts)。类名重命名和组件内部结构变化的影响边界尚不统一。

[tokens.css](../../packages/app/src/components/styles/tokens.css)存在取值重复和选中态表达分散，例如 Sidebar 与实色表面、quiet 与 Paper 选中背景。可在正式主题设计时按语义整理；相同取值本身不是功能错误，不应只为消除重复而合并含义不同的 token。

## 错误文案转换规则分散

[应用 runtime](../../packages/app/src/app-runtime.ts)、[当前文稿编辑区域](../../packages/app/src/paper-editor/current-paper-editor.tsx)和[模板库](../../packages/app/src/template-library/template-library.tsx)各自处理 Error、字符串、带 message 的对象及未知错误兜底；[Shader Editor](../../packages/app/src/shader-editor/shader-editor-window.tsx)有相似转换，但使用 Shader 应用失败的兜底文案。[图层操作层](../../packages/app/src/toolbar/use-layer-actions.ts)、[Layer Sidebar](../../packages/app/src/paper-editor/layer-sidebar.tsx)和[预览控制器](../../packages/app/src/template-library/preview-controller.ts)则直接使用 Error.message 或 String 转换，空 message、非 Error 值及未知对象的结果可能不同。

这是重复维护与策略分歧风险，目前没有证据表明已造成用户可见的文案错误。后续若统一，应先明确这些输入的预期结果，允许调用方提供操作相关兜底，并保留静态启动失败路径的独立性。转换只负责得到文案，展示位置、错误提升和存续期仍由业务决定；不因提取助手而隐式改变已有显示内容。

## 渲染故障定位

[AppErrorBoundary](../../packages/app/src/app-error-boundary.tsx)已有运行期 fallback，但没有使用 `componentDidCatch` 提供的组件栈。React 19 当前生产包默认输出捕获的错误，该路径没有显式记录单独提供的组件栈；需要组件级定位时可补充。

fallback 已提示刷新重试，增加重载按钮属于可选恢复体验，不表示当前缺少运行期故障出口。

## 模板库关闭测试未等待异步卸载

[Shader Editor 测试](../../packages/app/src/shader-editor/shader-editor-window.test.tsx)中的 `stacks a library opened after the editor above it and keeps the editor usable after close` 用例，在点击关闭模板库后只等待两次微任务，就断言弹窗 DOM 已消失。Base UI 的关闭与卸载具有异步生命周期；断言执行时，弹窗可能已带有 `data-closed`、`data-ending-style`，但仍留在 DOM 中。

Slider 改动的完整回归中，1728 项通过、该用例失败；随后单独运行该文件和 App WebGPU 能力检查，31 项全部通过。现有证据指向检查时机不稳定，尚未证明模板库存在无法关闭的业务故障。

该问题影响测试稳定性，不阻塞 Slider 对齐与文案调整，暂缓修复。后续应等待弹窗实际卸载，再检查入口焦点恢复和 Editor 可操作性，保留原有层级、命中及关闭后的交互断言。

## Android 原生长按中断当前触摸与菜单残留反馈

用户在 Android 手机上观察到：长按菜单项约 1～2 秒后震动，当前这次触摸随后不再响应；抬手后重新点按正常。此前同时反馈菜单项填充色停留，看起来像 Hover 残留。具体设备、浏览器及版本尚未记录，残留背景究竟来自临时按压、焦点还是导航高亮也未通过真机状态确认。该现象不表示抬手后页面仍持续失去触摸能力。

目前更符合原生长按识别后中断当前手势的路径，而不是 App 自己的长按计时器。App 源码没有振动调用；[Chromium 的长按处理](https://github.com/chromium/chromium/blob/main/third_party/blink/renderer/core/input/gesture_manager.cc)会在上下文菜单路径中合成鼠标移动并处理焦点，[Android 层](https://github.com/chromium/chromium/blob/main/content/public/android/java/src/org/chromium/content/browser/GestureListenerManagerImpl.java)会对已处理的长按执行系统震动反馈。这支持调查方向，但不是对该手机实际事件顺序、浏览器实现或系统菜单是否出现的确认。

[公共菜单项](../../packages/app/src/components/menu/DropdownMenu.tsx)已在松手、取消、移出、捕获丢失、失焦及禁用时清除临时按压状态；[菜单样式](../../packages/app/src/components/menu/DropdownMenu.module.css)仍会为焦点和 `data-highlighted` 绘制独立填充，没有直接用 `:hover` 绘制菜单项背景。当前 Base UI 的菜单导航会响应鼠标移动及焦点，并在触摸指针离开时跳过导航高亮清理。因此原生长按建立焦点／高亮、随后取消触摸的情况下，临时按压即使已清除，视觉填充仍可能保留；也需排查结束事件未送达造成临时按压滞留的分支，不能仅凭颜色外观定因。

已用 Windows Chrome 155 的独立移动端触摸环境验证普通项与危险项，确认无 Hover、粗指针输入。10 个手势场景覆盖短按、按住 900ms／1800ms、长按后取消，以及 Chrome 手势合成的 1200ms 长按；均未复现持续填充色。两轮实际浏览器 session 的 WebGPU 能力检查通过。测试没有产生 `contextmenu`，没有验证到 Android 原生长按分支；模拟未复现不能视为真机问题已排除。已有按压测试允许保留原语的焦点填充，也不能替代这个场景的验收。

按用户决定暂缓处理：当前没有设备可继续验证，且已确认抬手后新触摸恢复正常。后续有设备时，应先记录设备与浏览器版本，并抓取震动前后 `contextmenu`、指针松手／取消／移出／捕获丢失及焦点事件，关联菜单项的临时按压、焦点、导航高亮和实际背景色，确认系统接管点与残留色来源。原生取消当前手势本身可能是平台行为，应区分需要接受的手势终止与需要清理的界面残留，不预设必须恢复同一次触摸。

若后续修复，需验证原生长按结束或取消后不会遗留临时按压、不会误执行菜单动作，抬手后新触摸继续可用，并保留正常点击、滚动及键盘导航所需的焦点反馈。不以全局禁止滚动、提前提交动作或隐藏所有焦点／高亮作为替代。

## 局部清理候选

- [TemplateLibraryView](../../packages/app/src/template-library/template-library.tsx)的 `onError` 在当前生产消费者中没有接入，可结合实际消费者评估该扩展点。
- 模板库最新状态 ref 与 [CurrentPaperEditor](../../packages/app/src/paper-editor/current-paper-editor.tsx)的会话令牌 ref，可在状态归属调整时复核；它们承担异步结果隔离，不能因使用 ref 就认定冗余。
- [PaperDrawingRegion](../../packages/app/src/paper-editor/paper-drawing-region.tsx)对同目录 PaperCanvas 的导入仍经过 `../paper-editor/`，可在相关文件后续修改时顺手整理，无需单独重构。

## 已独立记录的业务问题

以下仍有效的问题继续由原记录承载；旧业务 Popover 的退出内容替换已因组件删除而关闭：

- [共享颜色 Popover 随父区域关闭或禁用直接卸载](popover-exit-content.md#待处理共享颜色-popover-随父区域关闭或禁用直接卸载)。
- [模板库状态提示引起卡片列数跳变](template-library-status-layout.md)。
- [持续 Hover 阻塞静态缩略图，以及 HUD 预览缺少指针输入](template-preview-readback-switching.md#已知问题持续-hover-阻塞其余静态缩略图生成)。同文的 readback 等待优化仍需性能证据，不列为必须修复的 UI bug。
