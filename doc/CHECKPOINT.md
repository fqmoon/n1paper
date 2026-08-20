[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# CHECKPOINT

## Issues

- [ISSUE][P1] `N1Paper.importPaperFile()` 当前导入后只发送 `contentchange`；旧实现会在 Viewer 状态发生变化时同时发送 `viewchange`，当前 SDK 事件语义存在退化。

- [ISSUE][P2] `packages/sdk/vite.config.js` 的 `bundledWasmUrl` 正则精确匹配 Emscripten 生成的 `new URL('wasm_core.wasm', import.meta.url).toString()` 形式；Emscripten 升级改变该表达式（如去掉 `.toString()`）时，SDK 构建会直接报错。

- [ISSUE][P2] `packages/demo/vite.config.js` 将 `@n1paper/wasm-core` 固定别名到 `wasm/build/debug/wasm_core.js`；未先执行 SDK `build:debug` 而单独启动 demo dev 时该文件缺失，vite 报错。

- [ISSUE][P3] SDK `vite build --mode debug` 未关闭 `build.minify`，debug 构建的 JS glue 仍被 esbuild 压缩，调试符号仅存在于 wasm 侧。

## Decisions

- SDK 仅接收归一化 stroke sample 和 view/edit 命令，不接收或处理 `PointerEvent`。

- Pointer 管理、输入状态机、Space 拖动、cursor 与 pointer capture 属于 Demo。

- Demo 中迁移原输入状态机时，应只通过 `N1Paper` 公共接口驱动 SDK，不重新依赖 `Layer`、`Viewer` 或 Renderer 内部实现。

- SDK 将 WASM 作为 `n1paper.wasm` 独立 package asset 交付，不提供默认 URL；宿主必须显式传入 `wasmUrl`。
- JavaScript SDK 与 WASM 共用 `packages/sdk/package.json.version`，初始化时严格校验实际 WASM 版本。

- SDK 的 WASM 构建按 debug/release 两种模式拆分，产物分别输出到 `wasm/build/debug/` 与 `wasm/build/release/`；`build.sh`、`copy-wasm.mjs`、`verify-dist.mjs`、`wasm-smoke.mjs` 均需显式传入 `<debug|release>` 参数。

- SDK 源码改用 `@n1paper/wasm-core` 别名引用 Emscripten glue，替代原相对路径 `../wasm/wasm_core.js`；`build.sh` 不再向 `wasm/` 顶层复制 `wasm_core.js`。

- 通过 vite 自定义插件把 Emscripten glue 内的 `new URL('wasm_core.wasm', import.meta.url).toString()` 改写为裸字符串 `'wasm_core.wasm'`，保持 wasm 作为外部独立文件交付。

- 根 `npm run dev` 先执行 SDK `build:debug` 再启动 demo dev；根 `npm run build` 走 SDK `build:release`。

## Constraints

- SDK 对外公开入口保持最小化，目前仅暴露 `N1Paper`、`Brush` 及必要辅助 API。

- SDK 与 Demo 分层期间不继续拆分 Layer / Renderer / WASM 内部结构，优先完成外围链路闭环。

- PAPER 导入必须继续保持原子替换语义：完整解析并成功构造 candidate 后才能替换当前文稿。

## Risks

- [RISK] 删除的 `src/js/app-events.test.mjs` 与 `src/js/main.test.mjs` 共 9 组回归尚未按新边界等价迁移；当前仍缺少完整的 SDK 事件与 PAPER 原子导入测试。

- [RISK] `@n1paper/wasm-core` 为裸导入且无包映射，依赖 SDK vite、demo vite、vitest 三处各自配置 alias；新增直接 import SDK 源码的消费方时可能解析失败。

## Next Actions

1. 按 SDK Contract / Demo Interaction 两层补齐回归测试。
2. 恢复 `importPaperFile()` 的 `viewchange` 事件语义。
3. 完成上述闭环后重新 Review SDK / Demo 分层。
4. 评估 review 指出的两处脆弱点是否加固：`bundledWasmUrl` 正则与 Emscripten 输出的耦合、demo dev 对 `wasm/build/debug/wasm_core.js` 的隐式依赖。

## Facts

- DEV 当前最新分层提交为 `dcdd205`。
- 工程已采用 npm workspaces。
- `packages/sdk` 为可发布的 `n1paper` SDK。
- `packages/demo` 为私有 `n1paper-demo` 参考宿主。
- SDK 当前已经不直接处理 `PointerEvent`。
- SDK 构建产物为 `dist/n1paper.js` 与 `dist/n1paper.wasm`，JavaScript 不内联 WASM payload。
- Demo 通过公开 package asset 子路径部署 WASM，并向 `N1Paper.create()` 显式传入构建后的 URL。
- Demo 的 Vite alias 仅在开发服务器启用：`npm run dev` 直接解析 SDK source，Demo build 仍通过 package export 消费 SDK `dist`。
- Demo 的输入模块独立位于 `packages/demo/src/input/`；`CanvasInput` 通过 `N1Paper` 公共 API 完成单 Pointer 绘制、Space 拖动、双指平移/缩放、双指转单指拖动及 Pointer 状态转换。
- Demo 当前可以完成文件导入导出、IndexedDB 与 autosave。
- debug/release WASM 构建拆分涉及 13 个文件的改动，当前处于 staged 未提交状态。
- 运行时 `n1paper.js` 总是向 `createWasmModule` 传入 `locateFile`（将 `.wasm` 名称映射到 `wasmUrl`），glue 的 `new URL('wasm_core.wasm', import.meta.url)` else 分支为死代码，`wasm_core.wasm` 与打包名 `n1paper.wasm` 的差异由 `locateFile` 处理。
- `wasm-smoke.mjs` 改经 Emscripten glue（`createWasmModule({ wasmBinary })`）加载 `wasm/build/<mode>/` 产物；debug 构建含 `typeof window == 'object'` 环境门禁，测试前置 `globalThis.window ??= {}`。
- `verify-dist.mjs` 要求 `dist/` 恰好包含 `n1paper.js` 与 `n1paper.wasm`，且 `n1paper.js` 不包含 `data:application/wasm`。
- vitest 将 `@n1paper/wasm-core` 别名到 `src/test-support/wasm-core.js`（调用即抛错）；仅 `n1paper.test.mjs` 引用该模块并已 `vi.mock`。
