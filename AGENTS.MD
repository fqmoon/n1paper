# 项目信息

- README.MD

# 项目约定

- 尽量以中文交流，专用术语用英文。
- 谨慎增加状态变量，尽量维持单一数据来源。
- 所有新建或编辑的源文件（`.js`, `.mjs`, `.c`, `.h`, `.wgsl`, `.md`）必须添加 SPDX 协议头：
  - JS/C/H/WGSL 用 `//` 注释：`// SPDX-License-Identifier: MIT` + `// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)`
  - Markdown 用 `[//]: # (...)` 注释：`[//]: # (SPDX-License-Identifier: MIT)` + `[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon)`

# 构建与开发

- 全量构建: `./tools/build-all.sh` (先编译 WASM，然后自动运行 `vite build` 生产打包，输出到 `./dist/`)
- 开发服务器: `npm run dev` (使用本地 Vite 开发服务器，支持跨域隔离响应头以满足高性能计算模块与 WebGPU 的运行安全上下文)
- WASM 需要 Emscripten 工具链 (`emcmake cmake`)，配置在 `src/wasm/CMakeLists.txt`
- WASM 构建: `./tools/wasm-compile.sh` (执行 cmake 编译，并将 JS 胶水代码输出至 `src/wasm/wasm_core.js`，将 `.wasm` 二进制模块输出至 `public/wasm/wasm_core.wasm`)

# 测试

- `npm test` → vitest (浏览器模式，Chromium + Playwright)
- 测试文件: `src/js/layer.test.mjs` (需要真实 WebGPU 适配器)
- 测试需要本地环境有 GPU 支持，CI 里可能跑不了

# 架构要点

- 双图层设计: 正文层 (bottom, 固定画布) + 草稿层 (top, 无限画布)
- HTML 入口: 项目根目录下的 `index.html`
- JS 入口: `src/js/main.js`
- WASM C 代码: `src/wasm/src/` (stroke_context, stroke, stroke_point, sd)
- C 通过 `ccall`/`cwrap` 暴露函数给 JS，导出列表见 `CMakeLists.txt`
- 着色器: `src/js/stroke.wgsl`, `src/js/texture.wgsl`
- WASM 使用 ES6 module 导出 (`-sMODULARIZE=1 -sEXPORT_ES6=1`)，加载时需传入 `locateFile` 映射到 `/wasm/wasm_core.wasm`

# 注意事项

- `package.json` 包含了前端打包和本地服务依赖配置
- 运行时版本号硬编码在 `src/wasm/src/sd.c` 的 `SD_APP_VERSION`，并通过 `sd_get_version()` 供 JS 读取。发布时须同步更新该常量、`package.json` 的 `version` 和 `package-lock.json` 的根包版本。
- 没有 lint/typecheck 脚本，提交前需自行确认代码质量
- 项目仍在中期开发，功能和接口可能频繁变动
