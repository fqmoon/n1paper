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

- 全量构建：`npm run build`
- 开发服务器: `npm run dev` (使用本地 Vite 开发服务器，支持跨域隔离响应头以满足高性能计算模块与 WebGPU 的运行安全上下文)
- WASM 需要 Emscripten 工具链 (`emcmake cmake`)，配置在 `src/wasm/CMakeLists.txt`
- WASM 完整构建：`npm run build:wasm`

# 测试

- `npm test`：Vitest 浏览器模式（Chromium + Playwright）；测试覆盖 `src/js/**/*.test.mjs`，其中渲染和 `Layer` 测试需要真实 WebGPU 适配器。
- `npm run test:wasm`：自行构建 WASM 后运行 `src/wasm/tests/wasm-smoke.mjs`，用于验证 C/WASM stroke codec，不依赖浏览器或 GPU。
- 浏览器测试需要可监听 Vitest browser runner 端口（当前为 `0.0.0.0:9000`）及本地 GPU；`listen EPERM` 属于环境端口失败，不能视为测试通过或断言失败。

# 架构要点

- HTML 入口: 项目根目录下的 `index.html`
- JS 入口: `src/js/main.js`
- WASM C 代码：`src/wasm/src/`
- C 通过 `ccall`/`cwrap` 暴露函数给 JS，导出列表见 `CMakeLists.txt`
- 着色器: `src/js/stroke.wgsl`, `src/js/texture.wgsl`
- WASM 使用 ES6 module 导出 (`-sMODULARIZE=1 -sEXPORT_ES6=1`)，加载时需传入 `locateFile` 映射到 `/wasm/wasm_core.wasm`
- 文稿文件协议位于 `src/js/paper-file/`：固定头 `-1paper\\0` 容器之上定义 LAYER 与固定双图层 PAPER；导入时应先完成解析、WASM/GPU candidate 构建，再原子替换现有图层。

# 注意事项

- `package.json` 包含了前端打包和本地服务依赖配置
- 运行时版本号硬编码在 `src/wasm/src/sd.c` 的 `SD_APP_VERSION`，并通过 `sd_get_version()` 供 JS 读取。发布时须同步更新该常量、`package.json` 与 `package-lock.json` 根包的 `version`。
- 没有 lint/typecheck 脚本，提交前需自行确认代码质量
- 项目仍在中期开发，功能和接口可能频繁变动
