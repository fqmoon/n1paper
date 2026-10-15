[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Implementation Plan: Shader Editor 纯文本帮助入口

## Goal

将 Shader Editor 的帮助入口改为固定在代码编辑框右上角的问号图标链接，点击后在浏览器新标签页中原生展示现有 Shader API 文档的纯文本。移除编辑器内部的帮助面板与切换行为。

## Progress

- Current: 独立 MD 资源与 UTF-8 响应已实现；构建、类型检查、21 项定向测试、开发 / 生产真实导航通过，Phase 2 为 awaiting-human。
- Next: 用户确认独立 MD 新标签页体验；完整根测试的 31 项失败及 1 个未处理错误已记录，未扩大修复范围。

## Relevant Intent / Gate / Constraints

- 帮助入口没有常驻文案，仅显示问号图标，保留无障碍名称和提示文字。
- 图标位于代码编辑框右上角，与上边、右边留出合适间距；相对于编辑框固定，不随代码滚动，也不固定到浏览器视口。
- 按钮直接叠加在文本框右上角，不为它单独占一行或预留顶部空间；允许遮挡代码内容。
- hover 保持背景透明，以图标变色反馈；用户已要求还原滚动条避让，按钮维持原右侧位置，不要求完整点击区域避开滚动条。
- 桌面与手机都通过浏览器新标签页展示帮助；编辑器不再打开内嵌面板或切换到帮助视图。
- 帮助内容就是现有 Shader API 文档的原始文本，以独立 `.md` 文件通过 HTTP(S) 提供并在新标签页直接访问；不渲染 Markdown，不新增自定义帮助页面，不再生成 Blob URL。
- 原标签页的草稿、文本选择及滚动位置不因打开帮助而重置；关闭编辑器后，已打开帮助中的已加载文本仍可阅读。
- 不新增依赖，不修改 SDK API、文档内容、持久化或编辑会话逻辑。
- 用户已授权本 Plan 的实施及后续将 Blob 改为独立 MD 文件；修改范围包括编辑器组件、样式、相关测试、App 现有产物验证脚本、Vite 开发 / 预览的 MD 编码响应及本 Plan。

## Current State（实施前基线）

- `packages/app/src/shader-editor/shader-editor-window.tsx` 已通过 `n1paper/shader-api.md?raw` 导入文档全文，用组件本地的 `showHelp` 状态控制头部“帮助／编辑”按钮及内部 `aside`。
- `packages/app/src/shader-editor/shader-editor-window.module.css` 在宽屏并排显示代码和帮助，在小于 `56rem` 时通过隐藏编辑区切换到帮助；小于 `40rem` 的弹窗全屏规则独立存在。
- 当前 `textarea` 直接作为 `.editorPane` 中的伸缩项；其后是应用状态、参数警告和编译诊断。只有代码编辑框需要增加固定入口，状态和警告仍在框外。
- SDK 的文档来源为 `packages/sdk/src/shader-api.md`，包已导出 `./shader-api.md`。继续沿用现有导入即可获取构建所用 SDK 对应版本的文档。
- App 是 Vite 客户端应用，已使用 `vite/client` 类型；无需增加页面路由或修改构建配置。
- `packages/app/src/shader-editor/shader-editor-window.test.tsx` 包含帮助面板切换测试、模板库关闭后再次使用帮助的测试，以及两项涉及旧帮助入口的 `360px` 布局测试；这些断言需要随行为更新。
- 检索到的旧帮助入口引用均局限于上述编辑器组件、样式和测试，没有向编辑会话、SDK 或持久化层传播。
- 项目未发现既有 Execution Plan 存放约定，采用 `docs/progress/`。

## Technical Direction

### 变化范围

这是局部 UI 调整：文档来源保持不变，移除一项组件状态及面板，增加一个只读文档 URL 和编辑框外壳，更新对应测试。数据 ownership、编辑会话 lifecycle 和持久化 contract 都不改变，不需要额外调用 `impact`。

### 浏览器原生文本展示

- 使用 `n1paper/shader-api.md?url&no-inline` 导入独立文档地址，移除原始文本导入及模块级 Blob 创建；文档仍只有 SDK 中的一份维护来源。
- Vite 开发服务器直接提供 MD 文件；生产构建将它输出到 `assets/shader-api-<hash>.md`，资源 URL 自动适配部署 base，`no-inline` 保证未来文件缩小时也不会退化为 Data URL。
- 使用原生 `<a href="…" target="_blank" rel="noopener noreferrer">` 作为图标入口，不设置 `download`，不通过异步回调或 `window.open` 打开窗口。
- 地址不依赖原 App 页面的生命周期，可独立刷新；哈希由文档内容决定，不承诺跨版本不变的固定地址。
- GitHub Pages 对原样部署的 `.md` 返回 `text/markdown; charset=utf-8`，现代浏览器可直接显示原文；不需要更改 Pages 配置，不增加 Jekyll 或 Markdown 渲染器。
- Vite 自带静态服务对 `.md` 未声明 charset，真实导航实测会使中文被错误解码；在 App 的 Vite 配置中为开发 / preview 的 MD 响应补上 `text/markdown; charset=utf-8`。共享中间件仅匹配 MD 请求，构建文档字节不变。
- 在现有 `packages/app/scripts/verify-dist.mjs` 检查独立 MD 资源存在、正文与 SDK 导出的文档一致，且 App JavaScript 引用了该资源，避免只验证开发环境。

### 固定入口与编辑框结构

- 在 `.editorPane` 内为代码编辑框增加独立外壳。外壳承接原输入框的边框、圆角、背景和伸缩尺寸；原状态信息与警告仍保持外壳的后续兄弟元素。
- 外壳作为定位基准，帮助链接固定在外壳右上角，采用 `40 × 40px` 点击区域、约 `18px` 图标、距上边和右边各约 `8px` 的间距。hover 仅改变图标颜色，保持背景透明；不额外为滚动条增加避让，不新增测量状态或观察器。
- `textarea` 填满外壳，不为帮助入口预留额外顶部空间；帮助链接绝对定位并以明确的层级叠加在文本上，允许遮挡代码，文本滚动时链接保持固定。
- 外壳和内部伸缩项保留必要的 `min-width: 0`、`min-height: 0`，避免新增层级撑开弹窗，特别是手机上存在多条诊断时。
- 链接提供“Shader API 帮助（在新标签页打开）”的无障碍名称与 `title`，图标对辅助技术隐藏；提供可见的键盘焦点样式，不保留 `aria-controls` 或 `aria-expanded`。
- 为文本输入保留明确的焦点反馈和禁用反馈，并保证它与帮助链接自身的焦点反馈可区分。帮助链接在应用进行中仍可使用。

## Phases

### Phase 1: 替换帮助入口并调整编辑框布局

Status: done

Result:
- 已移除头部帮助按钮、内嵌面板和切换状态；帮助地址已按最新要求改为独立 MD 文件，移除 Blob 生命周期管理。
- 已增加编辑框外壳和固定问号链接；根据用户反馈移除顶部留白，入口直接叠加在文本框上。

Purpose:
- 一次完成帮助打开语义和入口位置的变更，避免保留两个不同的帮助机制。

Changes:
- 修改 `packages/app/src/shader-editor/shader-editor-window.tsx`：复用 SDK 导出的 MD 资源 URL，新增编辑框外壳及图标链接，移除头部帮助按钮、`showHelp` 状态、帮助 `aside`、切换属性和动态帮助布局类。
- 修改 `packages/app/src/shader-editor/shader-editor-window.module.css`：实现编辑框外壳及右上角叠加的固定图标入口，不额外预留空间，迁移输入框视觉样式及焦点样式，删除仅用于帮助面板和手机帮助切换的规则。
- 保留全屏弹窗断点，以及与本任务无关的顶部关闭、底部模板操作、应用状态和诊断行为。头部按钮分组是否简化交由执行时局部判断。

Gate:
- 头部不再出现帮助文案；编辑框右上角有且只有一个帮助入口。
- 文档 URL 的响应为 Markdown 原文，内容与 SDK 文档逐字一致。
- 代码始终保留在原标签页，帮助不再占用编辑器内部空间。
- 编辑框滚动时帮助入口不移动，直接叠加在文本框上且能被点击；允许遮挡代码。

### Phase 2: 更新回归验证并完成验收

Status: awaiting-human

Result:
- 已改为 `n1paper/shader-api.md?url&no-inline`，移除 Blob 创建；生产输出 `assets/shader-api-DCZtbCoF.md`，文档仍只维护 SDK 中的一份来源。
- 现有产物验证脚本已检查独立 MD 的存在、内容一致性及 App 引用。`npm run build --workspace=n1paper-app`、`npm run typecheck --workspace=n1paper-app`、`git diff --check` 均通过；构建仍有既有 bundle 大小提示。
- Vite 开发 / preview 对 MD 响应补充 UTF-8 charset，修复真实导航中的中文乱码，不改变文档内容。环境已有 Chromium 在 1280 × 900 和 360 × 800 下实际点击帮助，确认 HTTP MD 原文中文正确、草稿选区与非零滚动保留，关闭 App 标签页后帮助仍可独立刷新；生产 preview 的 MD 文件直接导航和刷新也通过。验证脚本仅在 `/tmp`，无依赖变更。
- 完整根目录 `npm test` 完成：65 个文件通过、6 个失败，1374 项通过、31 项失败，另有 1 个未处理的 `WebGPU device has been lost` 错误。失败涉及 App 的背景 GPU 渲染、模板预览 GPU 测试和一项弹窗焦点测试，以及 SDK 的 BVH、截图、渲染 pipeline GPU 测试；这些实现未在本轮修改，不据此宣称全套测试通过。
- 完整根测试结束后，根目录定向执行 `npm test -- --project=app-browser packages/app/src/shader-editor/shader-editor-window.test.tsx`，21 项全部通过，未与根测试并行。
- 独立 Review 未发现阻塞问题。浏览器自动导航额外覆盖 charset 显示；Vitest 的 `fetch` 正文比对本身不能证明导航时的中文编码正确。
- 按钮继续直接叠加、距上边和右边约 8px、hover 无底色且仅图标变色，未重新引入滚动条避让。

Remaining:
- 待用户确认独立 MD 新标签页的实际使用体验；尚未代替用户标记验收通过。
- 完整根测试失败未扩大修复；日志为 `/tmp/n1paper-shader-help-md-test.log`，后续如单独调查可复用。

Purpose:
- 用现有 browser 测试覆盖新的外部帮助语义和实际布局，并验证浏览器新标签页体验。

Changes:
- 更新 `packages/app/src/shader-editor/shader-editor-window.test.tsx`，替换旧面板切换断言：链接无可见文案、存在无障碍名称、具有新标签页属性、没有下载属性，编辑器内不再存在帮助面板。
- 通过读取链接 URL 验证协议为 HTTP(S)、路径为 `.md`、响应成功且 MIME 为 `text/markdown`，正文与 SDK 文档完全一致；验证生产构建输出及引用独立资源。
- 更新模板库关闭后的回归断言，验证编辑框及帮助链接仍可正常使用，移除对旧 `aria-expanded` 和帮助面板的依赖。
- 调整已有 `360px` 布局测试，适配外壳新增的一层结构和帮助入口新位置；保留原有弹窗、诊断与底部操作的有效覆盖。
- 将旧移动端帮助面板测试替换为固定入口测试：使用足够长的草稿产生真实文本滚动，记录滚动前后链接的几何位置，断言位置不变、入口能被命中、点击区域与间距合理，且输入框没有额外顶部留白、入口直接叠加在文本框内部。桌面也验证相同布局关系。
- 验证关闭、重开编辑器不会使文档地址失效；不新增实现镜像型测试或无关基础设施。

Gate:
- 在根目录运行 `npm test`，按根 `vitest.config.mjs` 统一执行各项目，不与单独 App / SDK 测试并行。
- 运行 `npm run build --workspace=n1paper-app`，确认独立 MD 导入、文件输出及引用在生产构建中成立；先复用根测试前置步骤产生的 SDK 构建产物。
- 人工或现有浏览器能力验收桌面和手机：点击图标打开新标签页，浏览器原生展示中文和 WGSL 等原始文本；切回原页草稿、文本选择和滚动位置保留；关闭编辑器不影响已打开文本的阅读。
- 验证新标签页实际导航时不要仅依赖 DOM 属性测试。当前测试 provider 为 browser preview，若无法自动检查新标签页，用明确的人工验收记录补齐，不安装额外测试依赖。
- 测试或构建失败时先判断是否与本任务有关，不为了全绿扩大修改范围；记录实际限制。

## Deferred / Out of Scope

- 不渲染 Markdown，不增加文档导航、搜索、主题或自定义帮助页面。
- 不修改 Shader API 文档正文或 SDK 导出，不增加另一份手工维护的文档，不新增路由或依赖；Vite 插件仅处理开发 / preview 响应编码，不转换文档内容。
- 不扩展修复顶部长 Paper / Layer 标识、底部操作区等独立布局问题；如验证中发现，说明是否阻塞本次入口变更。
- 不调整草稿会话、应用逻辑、模板库、持久化或其他弹窗。
- 不承诺跨版本不变的固定帮助 URL；采用 Vite 按内容生成哈希的资源地址。

## Execution Notes

- 本文件是当前任务的 Implementation Plan：`docs/progress/shader-editor-text-help.md`。用户已通过 GO 授权实施。
- 执行 Agent 必须在完成任何阶段性任务后主动调用 `progress`，将实际结果与下一步原地登记到本 Implementation Plan；进入人工验收前登记 `awaiting-human`，人工验收结束后依据用户反馈再次调用 `progress` 更新状态。每次返回用户前，若有尚未登记的阶段性进展，必须先调用 `progress` 同步。用户也可以手动调用 `/progress`。无实质状态变化时不重复写入。不要求为进度登记中断连续执行或另开 Agent。
- 所有修改只保留在 Git Working Tree，不暂存、不提交；遵守项目 SPDX 文件头要求。
- 点击区域等尺寸可依据真实几何和手机体验局部微调；不得为入口单独预留一行或顶部空间，须保持右上角直接叠加、随文本滚动位置不变及原生纯文本新标签页语义。
- 计划生成阶段不调用 `progress`，不运行测试，不把未执行的验证标为通过。
