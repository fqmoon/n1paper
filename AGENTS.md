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

# 构建与开发

见根目录、SDK与DEMO各自的 npm 脚本

# 测试

见根目录、SDK与DEMO各自的 npm 脚本

# 架构要点

sdk 使用 js + wasm + webgpu

demo 使用 sdk 构建一个电子草稿、电子笔记项目

# 注意事项

- 没有 lint/typecheck 脚本，提交前需自行确认代码质量
