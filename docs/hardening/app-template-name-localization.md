[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 模板名与 Shader 名称的多语言归属未定

## 状态与范围

模板库在英文界面下仍显示中文模板名（`水性笔`、`网格纸`、`落叶特效` 等），但源码里的 Shader 元数据已经支持默认文本与简体中文变体。问题不在漏翻界面文案，而是**模板名称和 Shader 名称是两份独立数据**，且模板名称只有一个字符串、没有语言维度。

当前已选定并实施 **App 侧按稳定 UUID 查界面字典翻译内置模板显示名**（系统模板与实验模板的中文名都在字典中，未知模板回落记录名；用户模板名仍是用户内容）。相关实施方案见 [内置模板名的 App 侧多语言](../progress/template-name-localization.md)。

尚未定案的是更大的模型问题：模板名是否应一直作为用户记录数据、还是改成直接使用 Shader 源码 `title` 元数据。后者会取消另存为/重命名的名称输入流程，并让重命名直接改写 Shader 源码，代价较高。本记录保留这一未决问题，不改业务流程。

## 当前实现与锚

- 模板记录以 UUID 为身份，`name` 是单个非空字符串展示名。用户模板的名称来自另存为弹窗的用户输入或后续重命名，随用户模板目录持久化；未命名模板的初始名称来自语言中立的本地时间格式，不取自 Shader 名称（[shader-template.ts](../../packages/app/src/templates/shader-template.ts)、[user-shader-template-store.ts](../../packages/app/src/templates/user-shader-template-store.ts)、[local-name.ts](../../packages/app/src/paper-workspace/local-name.ts)）。
- 系统与实验模板是 App 随包提供的只读常量，`name` 是回落名称（[system-shader-templates.ts](../../packages/app/src/templates/system-shader-templates.ts)）；模板库展示时按稳定 UUID 查 App 界面字典选择内置模板的显示名，用户模板仍用记录 `name`。
- 模板库卡片显示解析后的模板名，卡片菜单头则扫描模板源码的 `title` 元数据并按界面语言显示 Shader 名称（[template-library.tsx](../../packages/app/src/template-library/template-library.tsx)）。卡片上是模板名称，菜单头是 Shader 名称，两者允许不同。
- [ADR 0008](../adr/0008-shader-name.md) 明确两者没有派生、回填、同步或匹配关系，模板身份是 UUID；`docs/terminology/app.md` 对「模板名称」的定义相同，并写明系统预置模板名是随 App 提供的常量，即使与源码声明同名也只是人工保持一致。
- [ADR 0025](../adr/0025-app-localization.md) 把用户模板名称归入用户内容不翻译；当前口径是内置模板显示名按稳定 UUID 查 App 界面字典，用户模板保持记录 `name`。Phase 4c（2026-12-12）曾决定「系统模板名不译」，当时 Shader 元数据尚未本地化。
- [ADR 0026](../adr/0026-shader-metadata-localization.md) 于 2026-12-15 让 Shader 元数据带英文默认文本与 `[zh-Hans]` 变体；其后已清理与 ADR 0008 有张力的「从源码取」未决句，明确模板名与 Shader 名称独立。
- 现有用例 `system-shader-templates.test.ts` 的目录名一致性断言只把模板目录 `name` 与源码 `zh-Hans` 名称对齐，未覆盖英文或界面语言选择；它是内容守卫，不是运行时取名逻辑。

## 约束

- 用户模板名是用户内容，不能在切语言时自动改写、翻译或从源码重建。
- 系统模板名不能在没有决定的情况下从 Shader 源码 `title` 派生、回填或按语言匹配；若未来考虑合并两者，需要连同 ADR 0008 与保存/重命名流程一起重新决定。
- 同一模板在卡片、标题提示、可访问名、菜单/确认文案（若有）中应保持同一个显示名，且不能因为 App 侧翻译误伤恰好同名的用户模板。
- 不改变用户模板的持久化 schema 与另存为/重命名 UX，除非明确选择合并方案。

## 候选方向

1. **App 侧翻译系统模板名（已采用）**：只对只读系统/实验模板按稳定 UUID 查界面字典，用户模板仍用记录 `name`。复用现有 i18n、随页面语言切换自然生效，不改模板 schema 和 UX；未知模板回落记录 `name`，系统模板记录 `name` 保留作回落与内容守卫用途。
2. **模板侧本地化名称**：给内置模板常量增加自己的语言变体或独立名称表，在模板展示时选择；同样不影响用户模板与 Shader 源码，但 App 会多一套仅用于内置模板的展示文本机制。
3. **合并到 Shader `title`**：取消用户输入/重命名模板名，模板库显示源码 Shader 名称，重命名即编辑源码。能消除两份数据，但破坏模板名称与 Shader 名称相互独立的模型，改变保存与重命名 UX 及数据归属，需要单独 ADR。
4. **维持现状**：接受系统模板名作为中文内容不随界面翻译，并把 Phase 4c 决定固化；改动最小，但英文界面仍显示中文模板名。

## 后续处理与验收方向

- 先定上述方向；若选 App 侧翻译，明确系统/实验模板的 UUID 与字典键对应、字典缺失时的回落、系统模板记录 `name` 的定位，并同步术语表与 ADR 0025/0026（不把「从源码取」作为默认实现）。
- 验收覆盖英文与中文界面的卡片名、`title` 提示、卡片菜单/操作可访问名，系统、实验、用户三种模板混排；用户自己输入的中文名在英文界面保持原样，未知或缺失系统模板名有稳定回落。
- 不改变用户模板的保存、重命名、删除流程与持久化格式；若未来采用合并方案，另行覆盖取消名称输入、重命名修改 Shader 源码、参数值与模板应用行为。
