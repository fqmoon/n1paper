[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Implementation Plan：Shader 自身的名称与说明

## Goal

让 Shader 源码可以用一行元数据声明自己的显示名称和说明文本，由 SDK 解析后随 `ShaderMetadata` 公开；App 在 Layer Sidebar 的图层标题行和“渲染效果”区域显示该名称，说明文本挂在问号帮助里。

名称是纯展示元数据：不生成 WGSL 读取函数、不占参数槽、不进参数值、不新增持久化字段、不改变 Shader API 版本与渲染语义。没有声明名称时，界面完全维持现状。

## Progress

- Current: 未开始
- Next: Phase 1（SDK 声明解析与公开）

## Relevant Intent / Gate / Constraints

1. 位置：沿用唯一的 `/* @n1paper params` 块，新增一行元数据行，不新开第二个块。
2. 语法：`shader name="..." description="..."`，两个属性都可省略、顺序不限、同一块内最多一行；除这行外不新增字符串语法。
3. 语义：只描述效果本身。不参与调度、笔画判定、描绘、参数校验或模板识别。
4. 校验：`name` 与 `description` 使用同一套单行文本规则（去首尾空白、不支持转义、不能含双引号、`/*`、`*/`）；空串视为未声明；**不**沿用参数 `label` 的字母/汉字字符集限制。
5. 回落：块内出现任何诊断时整份 metadata 回落到默认值，名称与说明一起消失；可恢复的 WGSL 编译失败保留已声明 metadata（与 `n1_layer_accept_strokes` 一致）。
6. 缺省表现：没有声明名称时，Layer Sidebar 第一行只有「图层 N（已禁用）」，效果区仍显示「渲染效果」，不出现问号。
7. 展示：两处——图层标题行 `图层 N · 名称`，效果区标题替换为名称；都单行、放不下省略号，说明以公共 `HelpPopover` 呈现。
8. 与模板无关：模板名只是模板库内部身份，不做源码匹配、不回填、不派生（对照与边界见 [Shader 名称 ADR](../adr/0008-shader-name.md)）。
9. 版本与格式：Shader API 保持 v15、兼容窗口 13–15 不变；Material 版本、LAYER/PAPER/STRK 格式、模板记录都不变，旧 SDK 读到该行报声明格式错误并回落。
10. 所有改动只留在 Git Working Tree，不暂存、不提交；不安装依赖，不改环境与锁文件；新增/编辑源文件按约定加 SPDX 头。

## Current State

- `packages/sdk/src/shader-abi.ts` 的 `scanShaderParameters()` 用 `tokenizeParameterDeclaration()` 逐行解析参数块，属性分裸属性（`control/min/max`）与引号属性（`QUOTED_ATTRIBUTES = label/description`）。行内名称先做标识符与重复校验，再按内建参数 / `n1_param_*` 分流。
- `ShaderMetadata` 目前只有 `acceptStrokes`，由 `n1_layer_accept_strokes` 设置；`DEFAULT_SHADER_METADATA` 为冻结的 `{ acceptStrokes: true }`。诊断存在时整体回落，`definitions` 为空但 metadata 保留默认值。
- `packages/sdk/src/brush-material.ts` 的 `_commitShaderSource()` 每次提交都重新扫描，metadata 取自 `scanned.metadata`；可恢复编译失败时 metadata 保留声明值，只清空公开定义与参数值。
- `N1Paper` 公共类型已导出 `ShaderMetadata`；App 侧 `toolbar/contracts.ts` 自己声明结构化的 `LayerShaderMetadata { acceptStrokes }`，与 SDK 类型解耦。
- `paper-editor/layer-sidebar.tsx` 的 `useLayerMaterial()` 快照读取 `acceptStrokes`，只在 material / definitions / values / acceptStrokes 变化时换新快照；`LayerSection` 用 `label = 图层 N（已禁用）` 生成可见文本、group 名、折叠按钮可访问名与各操作按钮的 aria-label。
- 展开区标题是 `style.css` 中的 `.layer-section-shader-header`：`display:flex; flex-wrap:wrap` + `> span { flex:none }`，右侧是「模板」「编辑」两个按钮。
- 公共 `HelpPopover`（HEAD 新增）已提供问号触发器 + Popover 说明，参数面板用它呈现 `description`。

### Change surface 判断

变化是局部的：源码扫描 → Material metadata → App 快照 → 侧栏渲染。不触及持久化、ABI 布局、Uniform、调度、输入拦截与模板目录，因此本轮不调用 `impact`，按最小调查直接具体化。

## Technical Direction

- **SDK 侧只加一个声明者**：在 `scanShaderParameters()` 内新增 `shader` 元数据行分支，输出到 `ShaderMetadata` 的可选字段。字段在未声明时**省略**（不是 `undefined`），保证既有 `toEqual({ acceptStrokes: true })` 断言与 App 侧结构化类型继续成立。
- **不扩展 tokenizer 之外的语法**：`shader name="..." description="..."` 的 token 形状与现有引号属性一致，复用同一套“单个双引号、行内、无转义”的读取逻辑；把两个键归入同一份文本属性集合，避免出现第二套字符串规则。
- **App 侧只多读两个字符串**：不改数据流，不做模板查找，不加缓存或新状态；仅让 `useLayerMaterial` 快照带上名称与说明，并参与快照身份比较。
- **展示拆两段文本**：首行把「图层 N（已禁用）」与名称分成两个 span，禁用样式（次要色 + 删除线）只作用于图层标识部分，名称保持次要色，不继承删除线。
- **效果区不换行**：该行改为 `nowrap`，名称容器 `min-width: 0` + 省略号，右侧按钮 `flex: none`，让长名称让位而不是把按钮挤到下一行。

## Phases

### Phase 1：SDK 声明解析与公开

Status: pending

Purpose：让 `shader name="..." description="..."` 可被解析、校验并随 metadata 公开，且不改变任何既有声明语义。

Changes：

- `packages/sdk/src/shader-abi.ts`
  - `ShaderMetadata` 增加可选 `name`、`description`（文档注释说明是展示文本、缺省省略）；`DEFAULT_SHADER_METADATA` 保持 `{ acceptStrokes: true }`。
  - 抽出共用的单行文本校验（去首尾空白、空串视为未声明）与属性 token 读取，供参数 `label/description` 与新元数据行复用；引号属性集合扩为 `name`（行级）与参数级 `label/description`，两者错误文案区分清楚。
  - `parseLine()` 中先识别以 `shader` 开头的行：剩余 token 必须是 `name="..."` / `description="..."`，允许只写一个属性，拒绝重复属性、非引号 token、无属性空行；把 `shader` 记入既有的 `seen` 集合，重复行按“重复声明”报错并带行号。
  - 解析结果并入返回的 metadata；块内任何诊断时继续整体回落默认值。
- `packages/sdk/src/shader-abi.test.mjs`：覆盖合法声明（含属性顺序颠倒、只写 name、只写 description、空串视为未声明）、非法输入（未加引号、未闭合、属性重复、未知属性、多余 token、空行、重复行、跨行）、块内其他诊断导致整体回落，以及该行不产生 definitions / parameters / 读取函数。
- `packages/sdk/src/brush-material.test.mjs`：补一条“可恢复编译失败仍保留声明的名称与说明”，与 `acceptStrokes` 的既有断言同型；确认既有 metadata 断言无需修改。

Gate：Shader API 仍为 15、兼容 13–15；`scanShaderParameters()` 的返回结构除 metadata 可选字段外不变；未声明时 metadata 与现在等价。

Notes：错误文案属于面向 Shader 作者的诊断，需指明是 `shader` 元数据行的问题并带行号，避免与参数属性错误混淆。`composeShaderModule()` 不需要改动（该行位于块注释内）。

### Phase 2：SDK 作者文档

Status: pending

Purpose：让 Shader 作者知道这行怎么写、边界在哪里。

Changes：

- `packages/sdk/src/shader-api.md`：在参数块语法之后新增一节“声明效果名称与说明”，给出写法、两个属性各自的可选性、单行文本规则、空串等同未声明、缺省时界面保持原样、与参数 `label/description` 的区别（前者描述整个效果、后者描述单个控件）、诊断时整体回落。
- 同一文档中“除 `label` 和 `description` 的双引号字符串外，不支持其他字符串”一句要区分参数属性与效果元数据行，避免读者以为参数行可以写 `name=`。

Gate：文档只描述 Shader 作者可观察和可使用的语义，不写 SDK 内部实现、App 组件结构或持久化细节。

Notes：`description` 在参数行与效果行语义不同，同一篇文档里要明确两处不要混用。

### Phase 3：App 契约与侧栏展示

Status: pending

Purpose：把名称与说明显示在 Layer Sidebar 的两个位置，缺省时保持现状。

Changes：

- `packages/app/src/toolbar/contracts.ts`：`LayerShaderMetadata` 增加可选 `name`、`description`；保持该接口为 App 侧独立声明。
- `packages/app/src/paper-editor/layer-sidebar.tsx`
  - `useLayerMaterial()` 快照增加规范化后的名称与说明（`typeof === 'string'` 校验 + 去首尾空白，缺失为空串），并纳入快照身份比较，避免无变化重渲染。
  - 首行：可见文本改为「图层 N（已禁用）」+ 分隔符 `·` + 名称（名称存在时），图层标识与名称分成两个 span；Section 的 group 名与折叠按钮可访问名使用同一份含名称的文本。
  - 展开区标题：`渲染效果` 文本替换为名称（缺失时仍显示「渲染效果」），同容器内追加 `HelpPopover`（仅当说明非空，标签沿用 `${显示名}说明`）。
  - 各操作按钮的 aria-label 与清空/删除确认对话框标题继续只用「图层 N」。
- `packages/app/src/style.css`
  - `.layer-section-shader-header` 改为 `flex-wrap: nowrap`；新增名称容器（`display:flex; min-width:0`）、名称文本（`overflow:hidden; text-overflow:ellipsis; white-space:nowrap`），`layer-section-shader-actions` 设 `flex: none`。
  - 禁用态规则从整行标签改到图层标识部分，名称不继承删除线，保持 `var(--text-secondary)`。
- 测试：`packages/app/src/paper-editor/layer-sidebar-parameters.test.tsx` 增加“声明名称与说明时两处显示名称、问号可打开、说明文本可读”与“未声明时显示「渲染效果」且无问号、首行无分隔符”两组；按需更新 `layer-dock.test.tsx` / `app-ui.test.tsx` 中 material mock 的 metadata 形状（可选字段，通常无需改动）。

Gate：不改变图层编号、排序、激活、参数面板与 Shader Editor 的任何行为；未声明名称时界面与现在一致；长名称不得换行或撑破行宽。

Notes：实现前按项目约定阅读 `.agents/rules/ui-components.md` 与 `packages/app/src/components/README.md`，问号与文本样式必须走公共组件契约，不在业务样式里另造。

### Phase 4：ADR 记录与整体验证

Status: pending

Purpose：把声明语义与模板名边界记入长期资产，并完成本轮验证。

Changes：

- `docs/adr/shader-configurable-parameter-naming.md`：只补一句指向 [Shader 名称 ADR](../adr/0008-shader-name.md) 的交叉链接，声明细节与模板对照不再重复写一份。
- 实现完成后核对 [Shader 名称 ADR](../adr/0008-shader-name.md) 与实际行为一致：声明位置、可选性与空值语义、诊断回落、展示位置与缺省表现、版本不变；不一致时改实现或更新 ADR，不让文档停留在计划态。
- 验证：`npm run typecheck --workspace=n1paper`、`npm run typecheck --workspace=n1paper-app`；按 [测试规则](../../.agents/rules/testing.md) 在根目录 `npm test`（先检查 `tmp/testing-local.md`）。App 的类型检查依赖 SDK 已构建的类型产物，必要时先 `npm run build:debug --workspace=n1paper`。

Gate：文档与实现一致；测试覆盖声明解析、回落、两处展示与缺省表现。

Notes：ADR 只记录决定与可观察后果，不写成实现步骤清单。

## Cross-cutting Changes

- `ShaderMetadata` 形状变化会同时影响 SDK 测试断言与 App 的结构化契约与 mock；实现时保持“未声明即省略字段”，避免大面积改断言。
- 侧栏可访问名（group、折叠按钮）与可见首行文本必须同源生成，避免两处文案分叉。
- 诊断回落路径统一：块内任何错误 → 默认 metadata；编译失败 → 保留声明 metadata 但清空定义与参数值。两条路径都要有测试。

## Deferred / Out of Scope

- 不改动三个系统模板源码，所以「默认笔刷」「网格纸」「HUD」图层仍显示现状文案；需要显示名称时是另外的内容改动。
- 不做模板名与 Shader 名称的任何匹配、回填、缓存或优先级（见 [Shader 名称 ADR](../adr/0008-shader-name.md)）。
- 不修改 Shader Editor 标题、另存为模板的默认名、模板库卡片标题。
- 不新增参数 caption 翻译、多行说明、富文本或 Markdown 支持。
- 不升 Shader API 版本，不修改 Material / LAYER / PAPER / STRK 格式与模板记录。

## Execution Notes

执行 Agent 必须在完成任何阶段性任务后主动调用 `progress`，将实际结果与下一步原地登记到本 Implementation Plan；进入人工验收前登记 `awaiting-human`，人工验收结束后依据用户反馈再次调用 `progress` 更新状态。每次返回用户前，若有尚未登记的阶段性进展，必须先调用 `progress` 同步。用户也可以手动调用 `/progress`。无实质状态变化时不重复写入。不要求为进度登记中断连续执行或另开 Agent。

- 目标文件：本文件（`docs/progress/shader-name-and-description.md`）。
- Phase 顺序固定：SDK 解析先于 App 展示；文档与 ADR 不阻塞代码阶段，但必须在验收前完成。
- 每阶段结束时跑该阶段相关测试；统一验证放在 Phase 4，不在中途扩大范围。
- 若实现中发现需要改 Shader API 版本、持久化字段或模板机制，先停下确认，不自行扩大方案。
