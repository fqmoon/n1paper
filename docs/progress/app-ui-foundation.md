[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# App UI Foundation 执行记录

依据：[实施方案](../idea/app-ui-foundation.md)。用户已要求执行；方案的非目标、业务状态归属和行为保留要求继续有效。

- Current：实现与自动化验证完成，等待人工交互及视觉验收。
- Next：人工确认移动触屏、短屏长内容、嵌套浮层及正式主题体验；正式主题设计仍是后续任务。
- 工作树：所有改动均保留在 Git Working Tree，未暂存、未提交；未改 SDK 源码、依赖或构建/测试配置。
- 自动化：完整回归 86 文件 / 1543 项通过；工具样式收尾后复验 5 文件 / 115 项通过；反馈布局收尾后复验 7 文件 / 72 项通过。最终类型检查与 App 构建通过。
- 人工验收：尚未进行，不将自动化验证视为人工确认。

## 1. 公共边界

Status: done

- 保留 `components/` 作为 App 内部公共 UI 入口，不新增 package。
- 工具浮层、模态栈及设置 Dialog 内帮助分别维持已有层级类别；外部点击和嵌套关闭机制沿用 Base UI，不增加全局拦截。
- 主题变量复用现有命名，集中至 `components/styles/tokens.css`；画布及用户 Shader 不消费 App 主题。
- [公共入口与职责约定](../../packages/app/src/components/README.md)已记录组件清单、层级与关闭基线。
- 独立盲重建能从最终代码恢复公共 UI、业务共享、业务状态及目标生命周期边界；指出的工具栏通用颜色遗漏已接入共享 tokens，并通过主题覆盖和工具交互复验。

## 2. 公共组件

Status: done

- 已新增公共 Popover、Dialog 结构、Feedback/Notice/Status 与 Switch，并由真实消费者使用。
- NumericControl、Menu、AlertDialog 既有交互机制保留；普通 Dialog 和确认 Dialog 保持各自语义。
- 新增浮层契约验证涵盖 Portal、层级、退出动画、Escape、焦点恢复及普通控件的外部点击传播。

## 3. 消费者迁移

Status: awaiting-human

- 工具面板、共享颜色参数、设置帮助及 Editor/模板 Dialog 已迁移到公共组合接口。
- 活动 Layer 与固定 Shader 会话目标的不同绑定、失效保护、工具互斥、跨 Paper 工具状态及草稿关闭策略已通过现有回归。
- 错误、警告及保存状态在共同提示区内正常流排列；保存状态保持右对齐、隐藏不占空间，360px 与桌面宽度下并存长消息不重叠。
- 可见操作弹窗承担本地失败；原会话已关闭或重新打开时，迟到失败提升到区域提示；重命名子弹窗关闭后由仍可见的模板库承接。相关成功/失败/重试与迟到失败用例通过。
- 独立静态启动失败出口保留，启动完成后的 React 渲染故障使用仍可用的 fallback；保存 presenter 已补订阅与计时器销毁。
- Remaining：移动真机触屏及嵌套弹层的视觉、键盘体验人工确认。

## 4. 归属修正

Status: done

- DrawingSurface、PaperCanvas 及现有测试迁入 `paper-editor/`，同步现有导入与测试 mock。
- 图层能力契约迁入 `toolbar/contracts.ts`；Shader 目标/诊断迁入 `shader-editor/contracts.ts`；Workspace 列表投影及运行期会话契约脱离视图和 hook 文件。
- Shader 参数 UI 已迁入 `shared/shader-parameters/`，OverlayStack 已迁入 `components/overlay/`；生产公共 UI 不反向导入 SDK、业务视图或服务。

## 5. 验证与主题验收

Status: awaiting-human

- 已按测试规则和 `tmp/testing-local.md`，使用 Windows Headless Chrome 155 的 Playwright browser server；测试服务仅本轮启动并在验证完成后清理。
- App 与 SDK 各自 session 的 WebGPU 探查均通过：Intel xe-2lpg 非 fallback adapter，bgra8unorm，实际 renderer 读回 `[255,0,0,255]`，无 validation error。后续两轮 App 定向复验亦分别运行并通过能力探查。
- 完整回归：`npm test -- --reporter=default --bail=1`，86 文件 / 1543 项通过。
- 工具样式收尾：5 文件 / 115 项通过，包含工具互斥、目标保护与公共主题验证。
- 反馈布局收尾：7 文件 / 72 项通过，包含 App 区域边界、工具状态、错误生命周期、保存状态销毁、样式及主题验证。
- 最终 `npm run typecheck --workspace=n1paper-app`、`npm run build --workspace=n1paper-app` 与 `git diff --check` 均通过。
- 临时主题覆盖验证 Button、Input、NumericControl、Switch、Feedback/Notice/Status、Popover、Menu、Dialog、AlertDialog 及工具表面；覆盖 Portal，并保持确认对话框语义。测试结束恢复变量，未持久化测试主题。
- 日志：`tmp/ui-foundation-full-test.log`、`tmp/ui-foundation-final-check.log`、`tmp/ui-foundation-feedback-check.log`、`tmp/ui-foundation-typecheck.log`、`tmp/ui-foundation-build.log`（本机临时文件，不纳入 Git）。
- Remaining：人工确认移动触屏、窄屏/短屏长内容与嵌套弹层视觉体验。正式品牌配色、动效及已独立记录的 Hardening 不在本次范围。
