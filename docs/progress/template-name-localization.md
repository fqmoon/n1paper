[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Implementation Plan：内置模板名的 App 侧多语言

## Goal

让模板库里的**内置模板**（系统/实验模板）显示名随界面语言切换，使用 App 侧界面字典、按稳定 UUID 查询内置模板显示名；用户模板名保持用户输入的单个字符串，不翻译、不改变模板 schema、不改另存为/重命名流程，也不从 Shader 源码 `title` 取名。

关联记录：[模板名与 Shader 名称的独立现状与合并待定](../hardening/app-template-name-localization.md)。

## Progress

- Current: done
- Next: 无

## Relevant Intent / Gate / Constraints

- 只处理内置模板名：系统模板 7 条和实验模板 1 条属于 App 提供的只读内容，允许 App 侧本地化显示名；用户模板名是用户内容，任何界面语言下都按原值显示。
- 模板名与 Shader 名称仍是两份独立数据（[ADR 0008](../adr/0008-shader-name.md)、[术语表](../terminology/app.md)）：显示名只查 App 字典与 UUID 映射，不读取源码 `title`、不因源码名字变化而改变、不做匹配。
- 模板库卡片上的模板名与卡片菜单头的 Shader 名可以不同：菜单头继续展示按界面语言选出的源码 `title`，本方案不把它改成模板名。
- 字典查询不能按模板名字符串进行；否则用户模板若恰好叫「水性笔」会被误翻。查询入口按内置模板 UUID，且用户模板（`source === 'user'`）显式绕过。
- 同一模板的卡片可见名、`title` 提示、卡片菜单/操作的可访问名必须使用同一个解析后的显示名。
- 不改用户模板持久化格式、复制/重命名/删除/应用逻辑，不改 `ShaderTemplate` 记录结构；现有系统模板目录常量作为缺失/未知键的回落保留。
- 语言切换按现有机制重载页面，不需要新增响应式语言状态或订阅。
- 文档中的模板名称定义、ADR 0025 可观察后果与 ADR 0026 遗留的“从源码取”说法需要与本决定对齐；与 Shader 名称合并等更大方向仍留 hardening，不在本计划实现。

## Current State

- `packages/app/src/templates/shader-template.ts` 定义 `ShaderTemplate`：UUID 为身份，`name` 是单个非空字符串展示名。用户模板记录在模板目录持久化；系统/实验模板是只读常量。
- `packages/app/src/templates/system-shader-templates.ts` 的 `SYSTEM_SHADER_TEMPLATES` 7 条名称写死中文（`水性笔`、`网格纸`、`HUD`、`落叶特效`、`彩虹`、`重影笔`、`描边笔`），`EXPERIMENTAL_SHADER_TEMPLATES` 的 `Cornell Box Path Tracer` 为英文专名。
- `packages/app/src/template-library/template-library.tsx` 在卡片文本、`title`、卡片菜单/操作可访问名处直接使用 `template.name`；卡片菜单头的 `TemplateMenuHeader` 另外扫描 Shader 源码并按当前语言显示 Shader 名称。重命名/删除弹窗只对用户模板使用 `template.name`。
- `packages/app/src/templates/shader-template-manager.ts` 与 `user-shader-template-store.ts` 只做记录归属、校验与合并，不感知界面语言；非测试代码里展示模板名的消费者集中在 `template-library.tsx`。
- `packages/app/src/i18n/messages.ts` 是中文源表，`messages.en.ts` 按 `Messages` 类型补齐英文；`i18n.ts` 的 `t(key)` 按页面语言取值，`messages.test.ts` 校验两表键集合与英文表不含 CJK。
- `packages/app/src/templates/system-shader-templates.test.ts` 锁定系统模板目录 `name`（中文）与源码 `zh-Hans` 名称一致；目录常量保持不变时这些用例不需改写。

## Technical Direction

采用 **App 侧字典 + UUID 映射**：

1. 在 `template.*` 键族下为 7 个系统模板各加一个显示名键；中文值与当前目录名为准，英文值与对应 Shader 英文名称用词一致（`Ink Pen`、`Grid Paper`、`HUD`、`Falling Leaves`、`Rainbow`、`Ghost Pen`、`Outline Pen`）。这些是模板侧独立文案，不从源码元数据读取或生成。
2. 在模板库展示层建立 UUID → 消息键的映射，并以一个统一的显示名解析函数解析：
   - 用户模板直接返回记录 `name`；
   - 非用户模板按 UUID 查对应消息键，命中返回 `t(key)`；
   - 未命中（例如测试夹具的自定义 system 模板、未来新增未登记的内置模板）回落记录 `name`。
   实验模板 `Cornell Box Path Tracer` 的字典键中文为「康奈尔盒路径追踪」、英文为 `Cornell Box Path Tracer`；源码 `title` 同步声明了 `name[zh-Hans]`。
3. 映射与解析留在模板库展示层（或只服务模板库的小模块），不放进 `ShaderTemplateManager` / 用户模板存储，保持领域层与语言无关。
4. 系统模板目录常量的 `name` 保留为回落值，不改成英文、不删除；中文显示名与目录名的对应由用例守卫。

## Phases

### Phase 1: 字典键与内置模板映射

Status: done

Result:
- `messages.ts` / `messages.en.ts` 新增 8 条 `template.builtinName.*` 中英文显示名（含实验模板「康奈尔盒路径追踪」）；模板库用模板 UUID 常量映射到消息键，用户模板显式绕过，未知 UUID 回落记录 `name`。

Purpose:
- 提供 7 个系统模板的中英文显示名，以及按 UUID 查询的稳定入口。

Changes:
- `packages/app/src/i18n/messages.ts`：增加 7 条内置模板显示名键，中文值保持当前模板目录名称不变。
- `packages/app/src/i18n/messages.en.ts`：补齐对应英文键，值与既有英文 Shader 名称用词一致，不引入中文。
- 模板库展示层（`packages/app/src/template-library/template-library.tsx` 或同目录小模块）：用系统模板 UUID 常量建立到消息键的映射；实现显示名解析函数，明确用户模板绕过、未知 UUID 回落记录 `name`。

Gate:
- 中英文键集合与函数参数类型由现有 `Messages` 类型和 `messages.test.ts` 守卫。
- 不新增持久化字段、不修改系统模板目录 `name`、不读取 Shader 源码元数据决定模板名。

Notes:
- 系统模板 UUID 常量从 `packages/app/src/templates/shader-template.ts` 导入，避免以字符串字面量重复定义。
- 具体消息键命名沿用现有 `template.*` 语义键风格；测试可依赖解析函数而不是散落字符串。

### Phase 2: 模板库所有显示点接入解析名

Status: done

Result:
- 卡片文本、`title`、卡片菜单触发与菜单内容的可访问名统一使用解析后的显示名；用户模板重命名与删除流程仍使用用户记录 `name`。
- 菜单头继续独立显示按界面语言选择的 Shader 源码名称。

Purpose:
- 让模板库展示的每个模板名都来自同一解析结果，避免卡片、提示和可访问名不一致。

Changes:
- `packages/app/src/template-library/template-library.tsx`：卡片可见文本、`title` 提示、卡片菜单触发按钮可访问名、菜单内容可访问名、卡片操作可访问名统一改用解析后的显示名。
- 用户模板重命名初始值、删除确认标题继续使用用户记录 `name`；可通过解析函数（对用户恒等）或直接保留原引用，但不要改变用户模板语义。
- 检查同文件或组件内是否还有其他展示模板名的位置，统一处理。

Gate:
- 中文界面既有系统模板卡片名保持不变；英文界面显示对应英文名。
- 用户模板在英文界面保持原输入名（包括恰好与某个内置中文名相同的情况）。
- 卡片上的模板名与菜单头的 Shader 名称各自按自己的数据来源展示，不互相替代。

Notes:
- 模板预览、分组标题、按钮等界面文案沿用现有字典，不在本阶段额外改造。
- 若模板对象经过复制/合并（`ShaderTemplateDirectoryItem`），UUID 与 `source` 仍可用于解析；卡片节点 key 继续用 UUID。

### Phase 3: 测试覆盖与内容守卫

Status: done

Result:
- 新增模板库用例覆盖 7 个系统模板与实验模板的中英文名、卡片/`title`/可访问名一致性、用户模板同名不翻译、未知系统模板与实验模板回落。
- `npm run typecheck --workspace=n1paper-app` 通过。
- 定向 App browser 测试共 70 条：63 passed、7 failed。7 条失败分别为 5 条模板库真实 GPU 预览/读回用例、`webgpu-capability.test.mjs`（device lost / OperationError）和既有 `messages.test.ts` 的 `settings.language.zh: 简体中文` 检查；新增用例与 `system-shader-templates.test.ts` 均通过，未发现新回归。

Purpose:
- 锁定按 UUID 翻译的边界、用户模板不翻译、回落和两种语言下的展示。

Changes:
- `packages/app/src/template-library/template-library.test.tsx`：新增用例，使用真实系统模板 UUID 覆盖中文/英文显示名，在卡片文本、`title`、可访问名处断言一致；覆盖用户模板名称不被翻译（含与内置名同名）、未知/实验模板回落记录名。
- `packages/app/src/templates/system-shader-templates.test.ts`：保留既有目录名与源码 `zh-Hans` 名称一致性守卫；必要时补一条守卫，确认 7 个系统模板的中文字典值与目录 `name` 一致（作为模板侧内容一致性，不建立与源码的运行时关系）。
- `packages/app/src/i18n/messages.test.ts`：确认新增键满足现有键集合与英文无 CJK 检查；如需要，补一条语言切换下键值的断言。

Gate:
- 英文界面下 7 个系统模板名全部为英文；中文界面与改动前一致。
- 用户模板无论界面语言如何都显示记录 `name`；未知 UUID 回落记录 `name`。
- 不破坏现有模板库交互、预览与菜单用例；测试按项目测试规则运行，不以跳过或放宽断言换取通过。

Notes:
- 模板库测试使用 `initLocale` 切换语言时记得在 `finally` 恢复 `zh-CN`，避免影响同文件后续用例。
- 本机 WebGPU 限制可能使模板库真实预览用例既有失败，按项目测试边界区分环境失败与新回归，不修改无关预览逻辑。

### Phase 4: 文档口径同步

Status: done

Result:
- 已更新 `docs/terminology/app.md`、ADR 0025/0026、`docs/guide.md` 与 `docs/hardening/app-template-name-localization.md`，说明内置模板名按 UUID 走 App 字典、用户模板名保持用户内容、模板名与 Shader 名称独立；实验模板补齐中文显示名「康奈尔盒路径追踪」。
- 用户人工验收通过。

Purpose:
- 把已经选择的 App 侧内置模板名本地化写进现行文档，并保留更大问题的 hardening 记录。

Changes:
- `docs/terminology/app.md`：更新「模板名称」定义，写明用户模板名是用户内容不翻译，内置模板的展示名可由 App 侧按 UUID 提供本地化显示（仍与 Shader 名称无派生/回填/同步/匹配关系）。
- `docs/adr/0025-app-localization.md`：更新「可观察后果」中模板库名称仍取目录 `name` 的旧表述，改为内置模板显示名随界面语言由 App 侧选择、用户模板名保持原样。
- `docs/adr/0026-shader-metadata-localization.md`：清理「要不要改成从源码取」的未决表述，明确模板名与 Shader 名称独立、模板名本地化由模板/App 侧负责；如仍有「合并到 Shader title」等未定方向，只引用 hardening，不写成现行决定。
- `docs/hardening/app-template-name-localization.md`：补充本轮已采用 App 侧 UUID 字典翻译的当前方向；保留用户模板名无法多语言、模板名称与 Shader `title` 是否合并等未决问题的记录。
- 不改写历史 progress 文档（如 Phase 4c），它们是当时的执行记录。

Gate:
- 文档表述与实现一致：内置模板按 UUID 查 App 字典，用户模板保持用户内容，模板名与 Shader 名称独立。
- 不再留下需要从源码取名才能解释当前行为的现行表述。

Notes:
- ADR 更新遵守仓库 ADR 约定：过期表述直接改，不追加补丁段落；历史取舍不写墓碑，必要时用提交号与路径追溯。

## Cross-cutting Changes

- 新增的模板显示名键位于现有 i18n 字典体系内，不引入第二套语言机制；不改 SDK 或 Shader 元数据选择规则。
- 模板记录与用户目录持久化格式不变；已经保存的用户模板中文名、英文名均保持原样。
- 模板目录常量 `name` 继续承担回落与既有内容守卫用途，中文界面字典值与其保持一致。

## Deferred / Out of Scope

- 用户模板名的自动翻译或多语言存储：用户内容不支持，不做。
- 模板名称与 Shader `title` 合并：包括取消另存为名称输入、重命名直接改写 Shader 源码、调整模板身份与数据归属，继续记在 hardening，待明确产品 UX 后再评估。
- 模板预览、模板描述和参数名的其它本地化问题：参数名截断已由 ADR 0025 的英文布局处置覆盖，原 `docs/hardening/app-shader-parameter-label-overflow.md` 已删除。
- 不修改 Shader 源码、不新增 Shader 元数据字段、不改变模板应用与参数值行为。

## Execution Notes

执行 Agent 必须在完成任何阶段性任务后主动调用 `progress`，将实际结果与下一步原地登记到本 Implementation Plan（`docs/progress/template-name-localization.md`）；进入人工验收前登记 `awaiting-human`，人工验收结束后依据用户反馈再次调用 `progress` 更新状态。每次返回用户前，若有尚未登记的阶段性进展，必须先调用 `progress` 同步。用户也可以手动调用 `/progress`。无实质状态变化时不重复写入。不要求为进度登记中断连续执行或另开 Agent。

- 执行前先读取项目测试规则与 App 组件相关约定；本计划只涉及模板库展示层和 i18n，不需要改业务持久化或 SDK。
- 验证优先跑 `packages/app` 的模板库、i18n、模板目录相关用例及 `npm run typecheck --workspace=n1paper-app`；若运行浏览器测试，区分本机 WebGPU 已有限制造成的既有失败与新引入回归。
- 若实现时发现系统模板名在其他非测试展示点被直接读取，把解析入口一并接入，但不要把 UUID/语言映射下沉到领域层或持久化层。
