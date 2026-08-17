[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# CHECKPOINT

## Issues

- [ISSUE][P0] Demo 开发模式当前通过 `n1paper` package export 依赖 `packages/sdk/dist/n1paper.js`；`npm run dev` 不会先构建 SDK，可能导致 `dist` 不存在或运行过期 SDK。开发环境应直接解析 SDK source，发布时再消费 `dist`。

- [ISSUE][P0] 原 `TouchManager` 与 Pointer 状态机尚未迁移到 Demo。当前 `packages/demo/src/app.js` 仅保留单 Pointer 绘制逻辑；第二个 Pointer 只会取消当前 stroke，单指平移、双指平移/缩放、Space 拖动及相关状态转换均暂时缺失。

- [ISSUE][P1] `packages/sdk/src/n1paper.js` 的默认 WASM 在 SDK 构建后成为 `data:` URL，未按约定使用相对包资源，并可能与 `dist/wasm/wasm_core.wasm` 重复交付。

- [ISSUE][P1] `N1Paper.importPaperFile()` 当前导入后只发送 `contentchange`；旧实现会在 Viewer 状态发生变化时同时发送 `viewchange`，当前 SDK 事件语义存在退化。

## Decisions

- SDK 仅接收归一化 stroke sample 和 view/edit 命令，不接收或处理 `PointerEvent`。

- Pointer 管理、输入状态机、Space 拖动、cursor 与 pointer capture 属于 Demo。

- Demo 中迁移原输入状态机时，应只通过 `N1Paper` 公共接口驱动 SDK，不重新依赖 `Layer`、`Viewer` 或 Renderer 内部实现。

- SDK 默认将 WASM 作为独立 package asset 交付，并基于包模块相对位置加载；`wasmUrl` 继续作为宿主覆盖入口。

## Constraints

- SDK 对外公开入口保持最小化，目前仅暴露 `N1Paper`、`Brush` 及必要辅助 API。

- SDK 与 Demo 分层期间不继续拆分 Layer / Renderer / WASM 内部结构，优先完成外围链路闭环。

- PAPER 导入必须继续保持原子替换语义：完整解析并成功构造 candidate 后才能替换当前文稿。

## Risks

- [RISK] 删除的 `src/js/app-events.test.mjs` 与 `src/js/main.test.mjs` 共 9 组回归尚未按新边界等价迁移；当前尤其缺少事件、PAPER 原子导入和 Demo Pointer 状态测试。

- [RISK] 如果 Demo 开发环境继续依赖 SDK `dist`，源码修改与实际运行版本可能不一致，造成隐蔽调试问题。

- [RISK] Pointer 状态机迁移如果改为重新实现简化版本，容易遗漏旧有单指拖动、双指切换、Space 拖动、pointer cancel/capture 等交互语义。

## Questions

- Demo 开发环境采用 Vite alias 直接引用 SDK source，还是使用 package `exports` 的 development condition？

- Pointer 状态机迁移后目录是否独立为 `packages/demo/src/input/`？

## Next Actions

1. 修复 Demo 开发链，使 `npm run dev` 直接使用 SDK source。
2. 将原 Pointer / Touch 状态机迁移到 Demo，并改为调用 `N1Paper` 公共 API。
3. 修复 WASM package asset 输出与默认相对 URL。
4. 按 SDK Contract / Demo Interaction 两层补齐回归测试。
5. 恢复 `importPaperFile()` 的 `viewchange` 事件语义。
6. 完成上述闭环后重新 Review SDK / Demo 分层。

## Facts

- DEV 当前最新分层提交为 `dcdd205`。
- 工程已采用 npm workspaces。
- `packages/sdk` 为可发布的 `n1paper` SDK。
- `packages/demo` 为私有 `n1paper-demo` 参考宿主。
- SDK 当前已经不直接处理 `PointerEvent`。
- Demo 当前可以完成基础单 Pointer 绘制、文件导入导出、IndexedDB 与 autosave。
