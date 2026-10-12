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

- `packages/sdk/src/shader-api.md` 是面向用户编写 Shader 的指南，不是 SDK 内部设计或变更记录。
- 内容仅围绕 Shader 编写：WGSL 入口、可用类型与函数、参数声明与读取、默认值、渲染语义、编译诊断及可直接使用的示例。
- 不加入无关的 App 初始化或预览实现、SDK JavaScript 接口、内部状态与资源布局、持久化格式、迁移策略或历史实现说明。
- 需要说明行为时，使用 Shader 作者可观察和使用的语义，不展开内部实现。

# 构建与开发

见根目录、SDK与App各自的 npm 脚本

# 测试

- 常规测试必须在根目录运行 `npm test`，由 `vitest.config.mjs` 中的 `test.projects` 统一调度 App browser、SDK browser 与 SDK node 测试。
- 仅在调试特定项目时单独运行 App 或 SDK 测试；不得与根目录测试或同一项目的另一测试进程同时运行，以避免 browser API 端口冲突。
- 其他脚本见根目录、SDK 与 App 各自的 npm 脚本。

# 架构要点

sdk 使用 js + wasm + webgpu

app 使用 sdk 构建一个电子草稿、电子笔记项目

# 注意事项

- 没有 lint/typecheck 脚本，提交前需自行确认代码质量
