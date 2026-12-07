[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 项目信息

项目正式名称为 -1paper，工程标识使用 n1paper。
- 项目说明：`README.md`

# 项目约定

- 尽量以中文交流，专用术语用英文。
- 谨慎增加状态变量，尽量维持单一数据来源。
- 所有新建或编辑的源文件（`.js`, `.mjs`, `.c`, `.h`, `.wgsl`, `.md`）必须添加 SPDX 协议头：
  - JS/C/H/WGSL 用 `//` 注释：`// SPDX-License-Identifier: MIT` + `// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)`
  - Markdown 用 `[//]: # (...)` 注释：`[//]: # (SPDX-License-Identifier: MIT)` + `[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon)`

# 文档约定

- `packages/sdk/docs/shader-api.md` 是面向用户编写 Shader 的指南，不是 SDK 内部设计或变更记录。
- SDK 包内对外文档英文为默认版本（`README.md`、`shader-api.md`），中文是同目录下的 `.zh.md` 译文，冲突以英文为准；App 侧的文档相反，中文为默认、英文加 `.en`。两种方向都不要混用后缀。
- 内容仅围绕 Shader 编写：WGSL 入口、可用类型与函数、参数声明与读取、默认值、渲染语义与编译诊断。
- 代码只放说明用的短片段，不放可整段粘贴运行的完整 Shader；完整示例保存在仓库外的临时目录，不进文档。
- 不加入无关的 App 初始化或预览实现、SDK JavaScript 接口、内部状态与资源布局、持久化格式、迁移策略或历史实现说明。
- 需要说明行为时，使用 Shader 作者可观察和使用的语义，不展开内部实现。

# ADR

- 过期的 ADR 直接改动或删除，不标脏、不追加补丁。仓里不存在“部分被取代”的中间状态：任何时刻读到的 ADR 都是当前有效的决定，同一条输入或接口的决定只写在一篇里。
- 被废掉的方案不在正文里留墓碑。新的 ADR 用一两句写清原来怎么定、为什么不要了、换成了什么，原文用 Git 追溯：写提交号与路径，取回方式一并给出（`git show <rev>:<path>`）。
- 状态段只写当前状态（拟采用 / 已采用 / 已实现于哪个版本），不写多篇之间的取代与分配关系。

# App UI 开发

新增、修改或修复 App 界面前，必须阅读并遵守 [UI 组件接入规则](.agents/rules/ui-components.md) 和 [UI Foundation 组件约定](packages/app/src/components/README.md)。实现与验证都必须覆盖相关公共组件及其业务消费者，不能只在业务样式中绕过公共组件契约。

# 构建与开发

见根目录、SDK与App各自的 npm 脚本

# 测试

运行测试前必须阅读并遵守 [测试规则](.agents/rules/testing.md)。

# 架构要点

sdk 使用 js + wasm + webgpu

app 使用 sdk 构建一个电子草稿、电子笔记项目

# 注意事项

- 没有 lint 脚本；App 与 SDK 各有 `typecheck` 脚本，提交前可分别运行 `npm run typecheck --workspace=n1paper-app` 与 `npm run typecheck --workspace=n1paper`，并自行确认其他代码质量要求
