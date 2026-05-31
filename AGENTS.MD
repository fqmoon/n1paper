# 项目信息

- README.MD

# 项目约定

- 尽量以中文交流，专用术语用英文。
- 代码中不要写注释，已有的注释不变动。
- 谨慎增加状态变量，尽量维持单一数据来源。

# 构建与开发

- 全量构建: `./tools/build-all.sh` (先 JS 拷贝再 Emscripten 编译 WASM，输出到 `./dist/`)
- 开发服务器: `./tools/serve.py --ssl ~/cert.pem` (WebGPU 要求 HTTPS/localhost)
- WASM 需要 Emscripten 工具链 (`emcmake cmake`)，配置在 `src/wasm/CMakeLists.txt`
- WASM 构建: `cd src/wasm && emcmake cmake -B build && cmake --build build`
- JS 部分只是直接拷贝到 `dist/js/`，无打包器

# 测试

- `npm test` → vitest (浏览器模式，Chromium + Playwright)
- 测试文件: `src/js/layer.test.mjs` (需要真实 WebGPU 适配器)
- 测试需要本地环境有 GPU 支持，CI 里可能跑不了

# 架构要点

- 双图层设计: 正文层 (bottom, 固定画布) + 草稿层 (top, 无限画布)
- JS 入口: `src/js/main.js`
- WASM C 代码: `src/wasm/src/` (stroke_context, stroke, stroke_point, sd)
- C 通过 `ccall`/`cwrap` 暴露函数给 JS，导出列表见 `CMakeLists.txt`
- 着色器: `src/js/stroke.wgsl`, `src/js/texture.wgsl`
- WASM 使用 ES6 module 导出 (`-sMODULARIZE=1 -sEXPORT_ES6=1`)

# 注意事项

- `src/js/package.json` 设置了 `"type": "module"`，JS 文件使用 ES module 语法
- 没有 lint/typecheck 脚本，提交前需自行确认代码质量
- 项目仍在中期开发，功能和接口可能频繁变动
