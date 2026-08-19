[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# CHECKPOINT

## Issues

- [ISSUE][P1] `N1Paper.importPaperFile()` 当前导入后只发送 `contentchange`；旧实现会在 Viewer 状态发生变化时同时发送 `viewchange`，当前 SDK 事件语义存在退化。

## Decisions

- SDK 仅接收归一化 stroke sample 和 view/edit 命令，不接收或处理 `PointerEvent`。

- Pointer 管理、输入状态机、Space 拖动、cursor 与 pointer capture 属于 Demo。

- Demo 中迁移原输入状态机时，应只通过 `N1Paper` 公共接口驱动 SDK，不重新依赖 `Layer`、`Viewer` 或 Renderer 内部实现。

- SDK 将 WASM 作为 `n1paper.wasm` 独立 package asset 交付，不提供默认 URL；宿主必须显式传入 `wasmUrl`。
- JavaScript SDK 与 WASM 共用 `packages/sdk/package.json.version`，初始化时严格校验实际 WASM 版本。

## Constraints

- SDK 对外公开入口保持最小化，目前仅暴露 `N1Paper`、`Brush` 及必要辅助 API。

- SDK 与 Demo 分层期间不继续拆分 Layer / Renderer / WASM 内部结构，优先完成外围链路闭环。

- PAPER 导入必须继续保持原子替换语义：完整解析并成功构造 candidate 后才能替换当前文稿。

## Risks

- [RISK] 删除的 `src/js/app-events.test.mjs` 与 `src/js/main.test.mjs` 共 9 组回归尚未按新边界等价迁移；当前仍缺少完整的 SDK 事件与 PAPER 原子导入测试。

## Next Actions

1. 按 SDK Contract / Demo Interaction 两层补齐回归测试。
2. 恢复 `importPaperFile()` 的 `viewchange` 事件语义。
3. 完成上述闭环后重新 Review SDK / Demo 分层。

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
