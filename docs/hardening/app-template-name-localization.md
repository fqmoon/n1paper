[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 模板名与 Shader 名称的独立现状与合并待定

## 状态与范围

内置模板（7 个系统模板与 1 个实验模板）的显示名由 App 侧界面字典按稳定 UUID 本地化，未登记的 UUID 回落模板记录自身的 `name`；用户模板名称属于用户内容，不随界面语言变化。该方向已采用并实现，实施方案与证据见 [内置模板名的 App 侧多语言](../progress/template-name-localization.md)。

模板名称与 Shader 源码声明的 `title name` 仍是两份独立数据，没有派生、回填、同步或匹配关系（见 [ADR 0008](../adr/0008-shader-name.md) 与 [`docs/terminology/app.md`](../terminology/app.md) 的「模板名称」）。模板库卡片显示模板显示名，卡片菜单头另外扫描源码 `title` 按界面语言显示 Shader 名称；两者允许不同。

尚未定案并暂缓考虑的是更大的模型问题：模板名是否应一直作为用户记录数据，还是改成直接使用 Shader 源码 `title` 元数据。当前先保留现状，不改变模板记录、保存/重命名流程或持久化格式。

## 当前实现与锚

- 模板记录以 UUID 为身份，`name` 是单个非空字符串展示名。用户模板的名称来自另存为弹窗的用户输入或后续重命名，随用户模板目录持久化；未命名的初始名称来自语言中立的紧凑时间戳，不取自 Shader 名称（[shader-template.ts](../../packages/app/src/templates/shader-template.ts)、[user-shader-template-store.ts](../../packages/app/src/templates/user-shader-template-store.ts)、[local-name.ts](../../packages/app/src/paper-workspace/local-name.ts)）。
- 系统与实验模板是 App 随包提供的只读常量，`name` 保留作未登记或缺失字典键时的回落名称（[system-shader-templates.ts](../../packages/app/src/templates/system-shader-templates.ts)）。模板库展示时按稳定 UUID 查 App 界面字典选择内置模板显示名，`source === 'user'` 显式绕过，未知 UUID 回落记录 `name`（[template-library.tsx](../../packages/app/src/template-library/template-library.tsx)）。
- 模板库卡片显示解析后的模板名，卡片菜单头独立扫描源码 `title` 并按界面语言显示 Shader 名称（[template-library.tsx](../../packages/app/src/template-library/template-library.tsx)）。
- [ADR 0025](../adr/0025-app-localization.md) 记录内置模板显示名按稳定 UUID 查 App 字典、用户模板名不译；[ADR 0026](../adr/0026-shader-metadata-localization.md) 记录 Shader 元数据的默认文本与 `[zh-Hans]` 变体，并明确与模板名没有派生关系。
- 用例 `system-shader-templates.test.ts` 与 `template-library.test.tsx` 守卫内置模板的字典显示名、源码元数据、用户模板不译与未知模板回落。

## 当前约束

- 用户模板名是用户内容，不能在切语言时自动改写、翻译或从源码重建。
- 内置模板名只按稳定 UUID 查 App 字典；不能按名称字符串查表，也不能在没有新决定的情况下从源码 `title` 派生、回填或按语言匹配。
- 同一模板在卡片可见文本、`title` 提示、卡片菜单与操作可访问名中使用同一个解析后的显示名，且不能误伤恰好同名的用户模板。
- 不改变用户模板的持久化 schema、另存为/重命名流程与模板应用行为。

## 待定方向：合并到 Shader `title`

若以后决定把模板名合并到 Shader 源码 `title`，会取消或改写另存为/重命名的名称输入流程，并让重命名直接修改 Shader 源码；这会触及 ADR 0008、术语表、模板记录持久化、模板应用与参数值行为及既有用例，需要单独 ADR 裁决。在该决定出现前，保持两份独立数据的现状，不把合并作为默认实现。
