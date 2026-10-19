[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# App 公共 UI 契约与维护性

## 范围与状态

记录公共 UI 及其消费者中尚未处理、可以延后的维护风险和可选改进。现有源码支持下述观察，但没有充分证据表明这些风险已经造成当前业务故障；本次仅整理文档，没有修改实现或重跑测试。

长期职责与交互约定见 [公共 UI 开发说明](../../packages/app/src/components/README.md)。以下事项不要求一次性处理，也不预设必须新增组件、状态或公共 API。

## 跨组件焦点恢复依赖文案与 DOM 结构

[CurrentPaperEditor](../../packages/app/src/paper-editor/current-paper-editor.tsx)保存打开入口的 DOM 引用，并通过 `.layer-dock-toggle`、“画笔”的可访问名称、模板卡片的 `data-template-uuid` 和另存模板入口的 `data-slot` 查找后备或子弹窗焦点目标。旧 `layer-params-popover` 特殊处理已删除。修改文案或内部结构可能意外影响跨功能焦点恢复，尚不能据此认定当前焦点行为已出错。

后续可由入口提供 ref、回调或窄能力接口，保留目标卸载后的后备行为。功能内部按稳定模板 ID 查找卡片有合理用途，无需为消除所有 DOM 查询引入全局焦点注册表。

## Editor 外壳覆盖依赖 CSS 导入顺序

[公共 Dialog 样式](../../packages/app/src/components/dialog/Dialog.module.css)的 `.popup` 与 [Editor 样式](../../packages/app/src/shader-editor/shader-editor-window.module.css)的 `.modal` 在同一元素上以相同优先级设置背景和边框。当前半透明 Editor 外壳依赖公共样式先于业务样式导入。

后续可通过明确的优先级或外观接口表达覆盖关系，保持 Editor 的半透明表面及透明 backdrop，不因统一壳体改变其观察画布和关闭拦截语义。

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

## 局部清理候选

- [TemplateLibraryView](../../packages/app/src/template-library/template-library.tsx)的 `onError` 在当前生产消费者中没有接入，可结合实际消费者评估该扩展点。
- 模板库最新状态 ref 与 [CurrentPaperEditor](../../packages/app/src/paper-editor/current-paper-editor.tsx)的会话令牌 ref，可在状态归属调整时复核；它们承担异步结果隔离，不能因使用 ref 就认定冗余。
- [PaperDrawingRegion](../../packages/app/src/paper-editor/paper-drawing-region.tsx)对同目录 PaperCanvas 的导入仍经过 `../paper-editor/`，可在相关文件后续修改时顺手整理，无需单独重构。

## 已独立记录的业务问题

以下仍有效的问题继续由原记录承载；旧业务 Popover 的退出内容替换已因组件删除而关闭：

- [共享颜色 Popover 随父区域关闭或禁用直接卸载](popover-exit-content.md#待处理共享颜色-popover-随父区域关闭或禁用直接卸载)。
- [模板库状态提示引起卡片列数跳变](template-library-status-layout.md)。
- [持续 Hover 阻塞静态缩略图，以及 HUD 预览缺少指针输入](template-preview-readback-switching.md#已知问题持续-hover-阻塞其余静态缩略图生成)。同文的 readback 等待优化仍需性能证据，不列为必须修复的 UI bug。
